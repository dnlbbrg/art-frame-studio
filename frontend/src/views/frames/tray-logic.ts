/**
 * Pure helpers of the library tray on the Rahmen page: the tiles' shape, the line under a tile, which frames show a
 * picture. No DOM in here. Re-exported by `frames-tray.ts`.
 */
import type { Album, FrameEntry, ImageEntry } from "../../api/contract";
import { dateFormat, dateLocale, homeDate, homeDay, t } from "../../i18n";
import { orientationOf } from "./frame-picker";
import "./strings";

/** The first option of the register: the whole library, newest first (the backend's order). */
export const RECENT = "recent";

/**
 * Tile shape: the frames' shared aspect, so a picture is judged in the shape it will hang in (3 : 4 when every
 * frame hangs upright, 4 : 3 when every frame lies), square when the household has both or no frame yet.
 */
export function trayRatio(frames: readonly FrameEntry[]): { css: string; value: number } {
  const kinds = new Set(frames.map(orientationOf));
  if (kinds.size !== 1) return { css: "1 / 1", value: 1 };
  return kinds.has("landscape") ? { css: "4 / 3", value: 4 / 3 } : { css: "3 / 4", value: 3 / 4 };
}

/** When a picture arrived, in words: today, yesterday, or the date (with the year when it is not this one). */
export function addedLine(createdAt: string, nowMs: number): string {
  const at = new Date(createdAt);
  const days = homeDay(nowMs) - homeDay(at);
  if (days <= 0) return t("frames.tray.addedToday");
  if (days === 1) return t("frames.tray.addedYesterday");
  const sameYear = homeDate(at).year === homeDate(nowMs).year;
  const date = dateFormat(dateLocale(), { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).format(at);
  return t("frames.tray.addedOn", { date });
}

/**
 * The one line under a tray tile (never a wall of "Bild ohne Titel"). A titled picture shows its
 * title (one line, cut with an ellipsis). An untitled one shows what helps to tell it apart: its album, else the
 * frame it was copied from, else the day it arrived.
 */
export function trayLine(image: ImageEntry, albums: readonly Album[], frameName: (deviceId: string) => string | null, nowMs: number): { text: string; titled: boolean } {
  if (image.title?.trim()) return { text: image.title.trim(), titled: true };
  const album = albums.find((a) => image.albums.includes(a.id));
  if (album) return { text: t("frames.tray.inAlbum", { album: album.name }), titled: false };
  for (const origin of image.origins ?? []) {
    const name = frameName(origin.device_id);
    if (name) return { text: t("frames.tray.fromFrame", { frame: name }), titled: false };
  }
  return { text: addedLine(image.created_at, nowMs), titled: false };
}

/** The frames that show a picture right now (by id, so an untitled copy matches too). */
export function framesShowing(image: ImageEntry, frames: readonly FrameEntry[]): FrameEntry[] {
  return frames.filter((f) => f.current_image_id === image.id);
}

export interface TraySend {
  image: ImageEntry;
  deviceId: string;
}

/** What the large preview says under a picture: its title or tray line, and where it comes from. */
export interface PreviewItem {
  image: ImageEntry;
  title: string;
  source: string;
}

/**
 * The preview's caption: the tray line as the title; the source is the frame the picture was copied from, else (for
 * a titled picture) the day it arrived. An untitled picture's line already names its album, frame or day.
 */
export function previewItem(image: ImageEntry, albums: readonly Album[], frameName: (deviceId: string) => string | null, nowMs: number): PreviewItem {
  const line = trayLine(image, albums, frameName, nowMs);
  let source = "";
  for (const origin of image.origins ?? []) {
    const name = frameName(origin.device_id);
    if (name) {
      source = t("frames.tray.fromFrame", { frame: name });
      break;
    }
  }
  if (!source && line.titled) source = addedLine(image.created_at, nowMs);
  return { image, title: line.text, source: source === line.text ? "" : source };
}
