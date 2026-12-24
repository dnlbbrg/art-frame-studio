/**
 * Pure logic of the notices under the section row of "what a frame shows". No DOM in here.
 * Re-exported by `shows-logic.ts`.
 */
import type { Album, FrameEntry, FrameSleep, RotationStatus } from "../../api/contract";
import { t } from "../../i18n";
import { clockOrWhen } from "../schedules/describe";
import { brokenConditions } from "../schedules/row-when";
import { slideshowConflict } from "./logic";
import { albumIdsOf, effectiveRotation, missingAlbumIds, quote, sourcePool, type Shows } from "./shows-logic";
import "./nobody-home-strings";
import "../schedules/rules-strings";
import "./shows-strings";

type NoticeKind = "deletedAll" | "deletedSome" | "empty" | "broken" | "ended" | "never" | "budget" | "asleep" | "nobodyHome" | "off" | "offline" | "slideshow";

export interface ShowsNotice {
  kind: NoticeKind;
  tone: "warning" | "neutral";
  text: string;
  /** One small action at most: "resume", "change", "add" (pictures), "sleep" (the sleep times). */
  action: "resume" | "change" | "add" | "sleep" | null;
  /** Help topic shown next to the text, when there is one. */
  help?: "help.frame.gen1Rotation" | "help.frame.slideshow" | "help.schedules.when";
}

export interface NoticeInput {
  shows: Shows;
  albums: readonly Album[];
  entry: FrameEntry;
  frameName: string;
  sleep: FrameSleep | undefined;
  budgetExhausted: boolean;
  isAdmin: boolean;
  now: Date;
  libraryTotal: number | null;
  frameAlbumCount: number | null;
  /** Which conditions of the slideshow hold or are lost, as the store keeps it. */
  status?: RotationStatus | undefined;
}

const MOST = 2;

/** The notices under the section row, most urgent first and at most two. */
export function showsNotices(i: NoticeInput): ShowsNotice[] {
  const out: ShowsNotice[] = [];
  const r = effectiveRotation(i.shows);
  const runs = !!r && r.enabled && r.mode === "rotate";
  if (r && r.mode === "rotate" && r.source === "albums") {
    const ids = albumIdsOf(r);
    const missing = missingAlbumIds(r, i.albums);
    if (ids.length > 0 && missing.length === ids.length) out.push({ kind: "deletedAll", tone: "warning", text: t("shows.state.deletedAll"), action: i.isAdmin ? "change" : null });
    else if (missing.length > 0) out.push({ kind: "deletedSome", tone: "neutral", text: t("shows.state.deleted", { n: missing.length }), action: i.isAdmin ? "change" : null });
    if (missing.length < ids.length) {
      const pool = sourcePool(r, i.albums, [], null, null);
      if (pool.total === 0) {
        const live = ids.filter((id) => !missing.includes(id));
        const only = live.length === 1 ? i.albums.find((a) => a.id === live[0]) : undefined;
        out.push({ kind: "empty", tone: "warning", text: only ? t("shows.state.emptyAlbum", { name: quote(only.name) }) : t("shows.state.emptyAlbums"), action: i.isAdmin ? "add" : null });
      }
    }
  }
  if (r && r.mode === "rotate" && r.source === "library" && i.libraryTotal === 0) out.push({ kind: "empty", tone: "warning", text: t("shows.state.emptyLibrary"), action: i.isAdmin ? "add" : null });
  if (r && r.mode === "rotate" && r.source === "frame" && i.frameAlbumCount !== null && i.frameAlbumCount < 2)
    out.push({ kind: "empty", tone: "warning", text: t("shows.state.emptyFrame"), action: null });
  // the Diashows list says the same under its row: a lost entity, times that are all over
  const lost = runs ? brokenConditions(i.status, r)[0] : undefined;
  if (lost) out.push({ kind: "broken", tone: "warning", text: t("row.brokenNote", { entity: lost.entity_id ?? "" }), action: i.isAdmin ? "change" : null, help: "help.schedules.when" });
  else if (runs && r.ended) out.push({ kind: "ended", tone: "neutral", text: t("row.endedNote"), action: i.isAdmin ? "change" : null, help: "help.schedules.when" });
  if (runs && i.sleep?.dead_rotation_ids.includes(r.id)) out.push({ kind: "never", tone: "warning", text: t("shows.state.never"), action: i.isAdmin ? "sleep" : null });
  if (runs && i.budgetExhausted) out.push({ kind: "budget", tone: "warning", text: t("shows.state.budget", { exhausted: t("term.budgetExhausted") }), action: null });
  // nobody home has no end of its own, so it is told before the sleep time that would otherwise promise a wake
  if (runs && i.sleep?.reasons.includes("nobody_home")) out.push({ kind: "nobodyHome", tone: "neutral", text: t("nobody.state"), action: null });
  else if (runs && i.sleep?.asleep) {
    out.push({ kind: "asleep", tone: "neutral", text: i.sleep.until ? t("shows.state.asleep", { when: clockOrWhen(new Date(i.sleep.until), i.now) }) : t("shows.state.asleepOpen"), action: null });
  }
  // a manual pause is noticed by the frame page itself (schedule_paused), not repeated here
  if (r && r.mode === "rotate" && !r.enabled) out.push({ kind: "off", tone: "neutral", text: t("shows.state.paused"), action: i.isAdmin ? "resume" : null });
  // an offline frame is told once, by the frame page's own banner, not repeated here
  if (slideshowConflict(i.entry)) {
    out.push({ kind: "slideshow", tone: "warning", text: t("shows.state.ownSlideshow"), action: null, help: i.entry.info.generation === 1 ? "help.frame.gen1Rotation" : "help.frame.slideshow" });
  }
  return out.slice(0, MOST);
}
