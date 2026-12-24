/**
 * The rules of the library tidy's notice, its sheets and the near duplicate pairs of an upload run. Nothing
 * here touches the DOM, so every rule is covered by Vitest.
 */
import type { ImageEntry, TidyGroup, TidyStatus, TidySummary, UploadedEntry } from "../../api/contract";
import { formatNumber, t } from "../../i18n";
import { formatBytes } from "../schedules/logic";
import type { Scope } from "./logic";
import type { UploadJob } from "./uploads";

export type NoticeAction = "preview" | "show" | "resume" | "dismiss";
export type NoticeTone = "neutral" | "ok" | "warning" | "danger";

export interface TidyNotice {
  tone: NoticeTone;
  text: string;
  detail: string;
  action: NoticeAction;
}

/** The tidy is offered on the page "Alle Bilder" only: no album, no source filter, not the trash, not "Von Rahmen". */
export function isTidyScope(scope: Scope): boolean {
  return scope.view === "all" && !scope.album && !scope.source;
}

export function progressCount(status: Pick<TidyStatus, "done" | "total">): string {
  return t("tidy.progress.count", { done: formatNumber(status.done), total: formatNumber(status.total) });
}

/** "Speichert Fotos kleiner: 32 von 128", the words over the progress line. */
export function progressWords(status: Pick<TidyStatus, "phase" | "done" | "total">): string {
  return t(`tidy.progress.${status.phase ?? "looking"}`, { done: formatNumber(status.done), total: formatNumber(status.total) });
}

/** How far a run is, 0 to 1. */
export function progressValue(status: Pick<TidyStatus, "done" | "total">): number {
  return status.total > 0 ? Math.min(1, Math.max(0, status.done / status.total)) : 0;
}

/** Changes whenever the phase changes and at every full quarter of a phase, never at every tick: the screen reader hears only these. */
export function announceKey(status: Pick<TidyStatus, "state" | "phase" | "done" | "total">): string {
  return `${status.state}:${status.phase ?? ""}:${Math.floor(progressValue(status) * 4)}`;
}

/** What the failed run says: the text of its machine reason; an unknown reason reads as the unexpected error. */
export function failedDetail(error: string | null): string {
  return t(error === "disk_full" ? "tidy.failed.disk_full" : "tidy.failed.internal");
}

/** The notice row of the state table: null where nothing is shown. `seen` is the `finished_at` this user dismissed. */
export function tidyNotice(status: TidyStatus | null, seen: string | null): TidyNotice | null {
  if (!status) return null;
  const count = progressCount(status);
  switch (status.state) {
    case "checking":
      return { tone: "neutral", text: t("tidy.notice.checking"), detail: count, action: "show" };
    case "checked":
      return { tone: "neutral", text: t("tidy.notice.checked"), detail: "", action: "show" };
    case "running":
      return { tone: "neutral", text: t("tidy.notice.running"), detail: count, action: "show" };
    case "paused":
      return { tone: "warning", text: t("tidy.notice.paused"), detail: count, action: "resume" };
    case "failed":
      return { tone: "danger", text: t("tidy.notice.failed"), detail: failedDetail(status.error), action: "show" };
    case "done": {
      const result = status.result;
      if (result && status.finished_at !== seen) return doneNotice(result);
      return idleNotice(status);
    }
    default:
      return idleNotice(status);
  }
}

/**
 * The "preview ready" row says nothing the open sheet does not show, so it steps aside while the sheet is open. It
 * stays in the page (hidden, not removed): its action is where the focus goes back when the sheet closes.
 */
export function noticeCovered(status: TidyStatus | null, sheetOpen: boolean): boolean {
  return sheetOpen && status?.state === "checked";
}

function idleNotice(status: TidyStatus): TidyNotice | null {
  if (status.pending <= 0) return null;
  return status.result === null
    ? { tone: "neutral", text: t("tidy.notice.offer"), detail: t("tidy.notice.offerDetail"), action: "preview" }
    : { tone: "neutral", text: t("tidy.notice.pending", { n: status.pending }), detail: "", action: "preview" };
}

function doneNotice(result: TidySummary): TidyNotice {
  const part = (key: "smaller" | "titled" | "merged"): string => t(`tidy.notice.${key}`, { n: result[key], count: formatNumber(result[key]) });
  const counts = { smaller: part("smaller"), titled: part("titled"), merged: part("merged") };
  return {
    tone: "ok",
    text: t("tidy.notice.done", { before: formatBytes(result.bytes_before), after: formatBytes(result.bytes_after) }),
    detail: t("tidy.notice.doneDetail", counts),
    action: "dismiss",
  };
}

/** The label of the notice's button. */
export function actionLabel(action: NoticeAction): string {
  return t(`tidy.notice.${action}`);
}

/** The group counts the preview shows: the plan's groups are filtered live (a group kept apart leaves), the stored summary is not. */
export function groupFigures(groups: readonly TidyGroup[]): { n: number; merged: number } {
  return { n: groups.length, merged: groups.reduce((sum, g) => sum + g.others.length, 0) };
}

/** A new picture of an upload run and the live picture it looks like. */
export interface NearPair {
  image: ImageEntry;
  near: ImageEntry;
}

/** The pairs of settled upload jobs whose new picture looks like a library picture, added to `known` (a picture is listed once). */
export function nearPairs(jobs: readonly Pick<UploadJob, "image">[], known: readonly NearPair[] = []): NearPair[] {
  const out = [...known];
  for (const job of jobs) {
    const image: UploadedEntry | null = job.image;
    if (image?.near && !out.some((p) => p.image.id === image.id)) out.push({ image, near: image.near });
  }
  return out;
}

/**
 * Edited: a recipe of adjustments or a moved focal point.
 * shortcut: the wire picture carries no edit recipe (the backend also counts `edit`), upgrade when it is sent.
 */
export function isEdited(image: Pick<ImageEntry, "adjustments" | "focal">): boolean {
  return Object.keys(image.adjustments).length > 0 || image.focal[0] !== 0.5 || image.focal[1] !== 0.5;
}

/** The version a merge keeps: not a frame copy, edited, more pixels, older, smaller id (the order of the backend's `keeper_order`). */
export function keeperFirst(a: ImageEntry, b: ImageEntry): [keeper: ImageEntry, other: ImageEntry] {
  const rank = (i: ImageEntry): (number | string)[] => [i.source === "frame_import" ? 1 : 0, isEdited(i) ? 0 : 1, -(i.width * i.height), i.created_at, i.id];
  const [ra, rb] = [rank(a), rank(b)];
  for (let n = 0; n < ra.length; n++) if (ra[n] !== rb[n]) return ra[n]! < rb[n]! ? [a, b] : [b, a];
  return [a, b];
}

/**
 * Opening the sheet starts a check when nothing is shown yet: from idle, and after a finished run that left pictures
 * held (the notice's "Vorschau ansehen" is for those, the next run). A run's own states open on what they show.
 */
export function opensWithCheck(status: TidyStatus | null): boolean {
  return !status || status.state === "idle" || (status.state === "done" && status.pending > 0);
}

/** What a screen reader hears when the phase or a quarter of it changes. */
export function announcement(status: TidyStatus): string {
  switch (status.state) {
    case "checking":
    case "running":
      return progressWords(status);
    case "checked":
      return t("tidy.notice.checked");
    case "paused":
      return t("tidy.notice.paused");
    case "done":
      return t("tidy.done.title");
    case "failed":
      return t("tidy.failed.title");
    default:
      return "";
  }
}

/** Nothing would change: the preview says so and offers no "Aufräumen". */
export function planIsEmpty(plan: NonNullable<TidyStatus["plan"]>): boolean {
  return plan.summary.smaller === 0 && plan.summary.titled === 0 && plan.groups.length === 0;
}
