import type { BackgroundEntry, CommandMap, CommandName, LiveEvent, UploadedEntry } from "../api/contract";

/** The translation a Home Assistant error names (HomeAssistantError with `translation_key`). */
export interface ErrorTranslation {
  key: string;
  domain?: string;
  placeholders?: Readonly<Record<string, string>>;
}

/**
 * Error from the backend or the transport, with the websocket error code when there is one.
 * `details` carries the numbers an upload answer names (`megapixels`, `format`, `limit_mb`);
 * `translation` the backend's exception key, so the panel can show its own sentence (see errorReason).
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string = "unknown",
    readonly details: Readonly<Record<string, unknown>> = {},
    readonly translation?: ErrorTranslation,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** An error the panel itself raises: its message is already a sentence in the panel's language. */
export class PanelError extends ApiError {}

export interface UploadOptions {
  albumId?: string | null;
  /** Called with 0..1 as bytes go out. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/**
 * How the store talks to the backend. `ws.ts` implements it against Home Assistant, `mock.ts`
 * against fixtures; both are typed by the same `CommandMap`.
 */
export interface Transport {
  call<K extends CommandName>(type: K, payload: CommandMap[K]["req"]): Promise<CommandMap[K]["res"]>;
  /** Subscribe to live updates; resolves to the unsubscribe function. */
  subscribe(handler: (event: LiveEvent) => void): Promise<() => void>;
  /** Upload one file into the library. Rejects with `ApiError` (code `aborted` on cancel). */
  upload(file: File, options?: UploadOptions): Promise<UploadedEntry>;
  /** Upload an own wall photo as a background named `name`, or as the new photo of the own background `replace`. Rejects with `ApiError` like `upload`. */
  uploadBackground(file: File, name: string, options?: UploadOptions & { replace?: string }): Promise<BackgroundEntry>;
}
