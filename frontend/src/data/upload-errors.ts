/**
 * One sentence per upload problem, shared by the library grid
 * and the upload toasts of the shell and the frame picker.
 */
import { t } from "../i18n";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_PIXELS } from "./shrink";
import { errorReason } from "./store-helpers";

/** Codes the upload endpoints and the browser scaling step answer with. */
const UPLOAD_CODES = ["too_large", "no_file", "unknown_album", "invalid_image", "too_many_pixels", "unsupported_format", "disk_full", "unreadable", "size", "heic"] as const;
type UploadCode = (typeof UPLOAD_CODES)[number];

export interface UploadErrorProblem {
  code: UploadCode | "type" | "aborted" | "other";
  message?: string;
  /** Megapixels the server counted (too_many_pixels). */
  mp?: number;
  /** Format name the server found (unsupported_format). */
  format?: string;
}

export function problemOf(err: unknown): UploadErrorProblem {
  const e = err as { code?: string; message?: string; name?: string; details?: Record<string, unknown> };
  if (e?.code === "aborted" || e?.name === "AbortError") return { code: "aborted" };
  if (!UPLOAD_CODES.includes(e?.code as UploadCode)) return { code: "other", message: errorReason(err) };
  const mp = e.details?.megapixels;
  const format = e.details?.format;
  return {
    code: e.code as UploadCode,
    ...(typeof mp === "number" ? { mp } : {}),
    ...(typeof format === "string" ? { format } : {}),
  };
}

export function problemText(p: UploadErrorProblem | null): string {
  if (!p) return "";
  switch (p.code) {
    case "size":
      return t("lib.err.size");
    case "type":
      return t("lib.err.type");
    case "too_large":
      return t("lib.err.tooLarge");
    case "heic":
      return t("lib.err.heic");
    case "too_many_pixels":
      return p.mp ? t("lib.err.pixelsMp", { mp: p.mp }) : t("lib.err.pixels");
    case "unsupported_format":
      return t("lib.err.unsupported", { format: p.format ?? "?" });
    case "disk_full":
      return t("lib.err.diskFull");
    case "no_file":
      return t("lib.err.noFile");
    case "unknown_album":
      return t("lib.err.unknownAlbum");
    case "invalid_image":
      return t("lib.err.invalidImage");
    case "unreadable":
      return t("lib.err.unreadable");
    case "aborted":
      return t("lib.err.aborted");
    default:
      return p.message || t("lib.err.other");
  }
}

/** The sentence for an upload that failed with `err`, for toasts. */
export function uploadErrorText(err: unknown): string {
  return problemText(problemOf(err));
}

/** The server's limits, named in a rejected file's reason. */
const LIMIT_SIZE = `${MAX_UPLOAD_BYTES / 1_000_000}\u00a0MB`;
const LIMIT_MEGAPIXELS = MAX_UPLOAD_PIXELS / 1_000_000;

/** One short reason per rejected file for the notice above the grid ("Größer als 40 MB", "Kein Bild (PDF)"). */
export function rejectionReason(p: UploadErrorProblem | null, fileName: string): string {
  switch (p?.code) {
    case "too_large":
    case "size":
      return t("lib.upload.reason.size", { size: LIMIT_SIZE });
    case "type":
      return t("lib.upload.reason.type", { type: /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toUpperCase() ?? "?" });
    case "too_many_pixels":
      return t("lib.upload.reason.pixels", { mp: LIMIT_MEGAPIXELS });
    default:
      return problemText(p);
  }
}
