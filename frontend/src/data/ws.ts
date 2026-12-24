/** Transport against Home Assistant: websocket commands, one live subscription, XHR upload. */
import { BACKGROUND_UPLOAD_URL, SUBSCRIBE_COMMAND, UPLOAD_URL, type BackgroundEntry, type CommandMap, type CommandName, type HassLike, type LiveEvent, type UploadedEntry } from "../api/contract";
import { browserDeps, needsShrink, shrink, type Decoded, type ShrinkDeps } from "./shrink";
import { t } from "../i18n";
import { ApiError, PanelError, type ErrorTranslation, type Transport, type UploadOptions } from "./transport";

async function accessToken(hass: HassLike): Promise<string | undefined> {
  const auth = hass.auth as { data?: { access_token?: string }; accessToken?: string; expired?: boolean; refreshAccessToken?: () => Promise<void> } | undefined;
  if (auth?.expired && auth.refreshAccessToken) await auth.refreshAccessToken();
  return auth?.data?.access_token ?? auth?.accessToken;
}

/** A cancelled upload must not start another request: an abort that came before the listener was set never fires. */
function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new PanelError(t("transport.cancelled"), "aborted");
}

/** POST a multipart form by XHR (fetch has no upload progress); resolves with the body once `ok` holds. */
async function postForm<T>(hass: HassLike, url: string, form: FormData, options: UploadOptions, ok: (body: T) => boolean): Promise<T> {
  const token = await accessToken(hass);
  throwIfAborted(options.signal);
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (e): void => {
      if (e.lengthComputable) options.onProgress?.(e.loaded / e.total);
    };
    xhr.onerror = (): void => reject(new PanelError(t("transport.network"), "network"));
    xhr.onabort = (): void => reject(new PanelError(t("transport.cancelled"), "aborted"));
    xhr.onload = (): void => {
      try {
        const body = JSON.parse(xhr.responseText) as T & { message?: string; code?: string; errors?: Record<string, unknown>[] };
        // A 415 answer has no top-level code, only one error per rejected file.
        const first = body.errors?.[0];
        const code = body.code ?? (first?.error as string | undefined);
        if (xhr.status >= 200 && xhr.status < 300 && ok(body)) resolve(body);
        else if (body.message || code) reject(new ApiError(body.message ?? code!, code ?? String(xhr.status), body.code ? body : (first ?? {})));
        else reject(new PanelError(t("transport.uploadFailed", { status: xhr.status }), String(xhr.status)));
      } catch {
        reject(new PanelError(t("transport.uploadFailed", { status: xhr.status }), String(xhr.status)));
      }
    };
    options.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

/**
 * Send `file`, scaled first when the server would refuse it as it is, and once
 * more scaled when the server answers `too_many_pixels`. A scaled copy is never scaled again.
 */
async function sendFitting<R>(file: File, deps: ShrinkDeps<Decoded>, send: (file: File) => Promise<R>, signal?: AbortSignal): Promise<{ result: R; scaled?: [number, number] }> {
  let scaled: [number, number] | undefined;
  // a converted HEIC is a copy too, even when it kept its pixels
  const copied = needsShrink(file);
  throwIfAborted(signal);
  if (copied) {
    ({ file, size: scaled } = await shrink(file, deps));
    throwIfAborted(signal);
  }
  try {
    return { result: await send(file), scaled };
  } catch (err) {
    if (copied || !(err instanceof ApiError) || err.code !== "too_many_pixels") throw err;
    throwIfAborted(signal);
    ({ file, size: scaled } = await shrink(file, deps));
    return { result: await send(file), scaled };
  }
}

/** A websocket error as ApiError, with the translation Home Assistant sends along (2024.x and later). */
export function wsError(err: unknown): ApiError {
  const e = (err ?? {}) as {
    code?: string;
    message?: string;
    translation_key?: string;
    translation_domain?: string;
    translation_placeholders?: Record<string, string>;
  };
  const translation: ErrorTranslation | undefined = e.translation_key
    ? {
        key: e.translation_key,
        ...(e.translation_domain ? { domain: e.translation_domain } : {}),
        ...(e.translation_placeholders ? { placeholders: e.translation_placeholders } : {}),
      }
    : undefined;
  // without a message (a lost connection rejects so) there is nothing of the backend to translate
  if (!e.message) return new PanelError(t("transport.requestFailed"), e.code ?? "unknown", {}, translation);
  return new ApiError(e.message, e.code ?? "unknown", {}, translation);
}

export function createWsTransport(getHass: () => HassLike, shrinkDeps: ShrinkDeps<Decoded> = browserDeps as ShrinkDeps<Decoded>): Transport {
  return {
    async call<K extends CommandName>(type: K, payload: CommandMap[K]["req"]): Promise<CommandMap[K]["res"]> {
      const hass = getHass();
      if (!hass.callWS) throw new PanelError(t("transport.notReady"), "not_ready");
      try {
        return await hass.callWS<CommandMap[K]["res"]>({ type, ...payload });
      } catch (err) {
        throw wsError(err);
      }
    },

    async subscribe(handler: (event: LiveEvent) => void): Promise<() => void> {
      const hass = getHass();
      if (!hass.connection) throw new PanelError(t("transport.notReady"), "not_ready");
      const unsub = await hass.connection.subscribeMessage<LiveEvent>(handler, { type: SUBSCRIBE_COMMAND });
      // after a restart the server may no longer know this subscription: its refusal is not an error
      return () => void Promise.resolve(unsub()).catch(() => undefined);
    },

    async upload(file: File, options: UploadOptions = {}): Promise<UploadedEntry> {
      const { result, scaled } = await sendFitting(
        file,
        shrinkDeps,
        async (f) => {
          const form = new FormData();
          // The album field goes first: the server files each part as it streams in.
          if (options.albumId) form.append("album_id", options.albumId);
          form.append("file", f, f.name);
          const body = await postForm<{ images?: UploadedEntry[] }>(getHass(), UPLOAD_URL, form, options, (b) => !!b.images?.[0]);
          return body.images![0]!;
        },
        options.signal,
      );
      // The server names its own scaling (a JPEG above 80 MP); otherwise the browser's counts.
      return result.scaled || !scaled ? result : { ...result, scaled };
    },

    async uploadBackground(file: File, name: string, options: UploadOptions & { replace?: string } = {}): Promise<BackgroundEntry> {
      const { result } = await sendFitting(
        file,
        shrinkDeps,
        async (f) => {
          const form = new FormData();
          // The name (or the background to replace) goes first, like the album field above.
          if (options.replace) form.append("background_id", options.replace);
          else form.append("name", name);
          form.append("file", f, f.name);
          const body = await postForm<{ background?: BackgroundEntry }>(getHass(), BACKGROUND_UPLOAD_URL, form, options, (b) => !!b.background);
          return body.background!;
        },
        options.signal,
      );
      return result;
    },
  };
}
