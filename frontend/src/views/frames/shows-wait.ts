/**
 * The state lines of the frame page's Diashow section: why the slideshow waits and when it goes on, in the words of the
 * Diashows list (`rowWhen`), so a frame never says "nächster Wechsel" while the list says it waits. No DOM in here.
 */
import type { Album, FrameSleep, Rotation } from "../../api/contract";
import { t } from "../../i18n";
import { slideshowTitle } from "../schedules/editor-source";
import { rowWhen, type WhenContext, type WhenKind } from "../schedules/row-when";
import "../schedules/strings";
import { effectiveRotation, showsMeta, type Shows } from "./shows-logic";
import "./shows-strings";

/** What the line says in the list's words: a slideshow that is over, one that lost its entity, one that waits for a condition. */
const SAID_HERE: ReadonlySet<WhenKind> = new Set(["ended", "broken", "waits"]);
/** What a notice under the row tells in full (sleep time, budget, nobody home): the line stays quiet rather than promise a change. */
const TOLD_BELOW: ReadonlySet<WhenKind> = new Set(["never", "spent", "away", "hold", "nobody"]);

/** The slideshows that decide side by side (several of the frame, or several walls' ones), else null. */
export function sideBySide(shows: Shows): Rotation[] | null {
  if (shows.kind === "several" || (shows.kind === "wall" && shows.rotations.length > 1)) return shows.rotations;
  return null;
}

interface StateInput {
  shows: Shows;
  deviceId: string;
  ctx: WhenContext;
  albums: readonly Album[];
  sleep: FrameSleep | undefined;
  /** The backend's next change of the frame (ISO), null when none is planned. */
  nextAt: string | null;
}

/**
 * The lines under the sentence. One slideshow: how many pictures a day and the next change while it runs, else why it
 * waits ("Wartet, bis jemand heimkommt", "Bedingung fehlt", "Abgelaufen"), nothing at all while a notice says it. Several
 * side by side: one line per slideshow, "Kinderzimmer: Nächster Wechsel um 14:00".
 */
export function stateLines(i: StateInput): string[] {
  const { ctx } = i;
  const many = sideBySide(i.shows);
  if (many) return many.filter((r) => r.mode === "rotate").map((r) => t("shows.stateOf", { name: slideshowTitle(r, i.albums) || t("sched.row.noAlbum"), state: rowWhen(ctx, r, i.deviceId).text }));
  const r = effectiveRotation(i.shows);
  if (!r || !r.enabled || r.mode !== "rotate") return [];
  const when = rowWhen(ctx, r, i.deviceId);
  if (SAID_HERE.has(when.kind)) return [when.text];
  if (TOLD_BELOW.has(when.kind)) return [];
  const meta = showsMeta(i.sleep, i.nextAt, ctx.now);
  return meta ? [meta] : [];
}
