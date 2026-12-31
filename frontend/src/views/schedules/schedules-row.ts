/**
 * One row of the Diashows list and what it says: the slideshow's sentence (how often, when, only while), where it runs
 * and in what order, the right column with the next change or the reason it waits, and the notes under it for a missing
 * condition and for times that are over. The page builds one `RowContext` per render and keeps everything else.
 */
import { html, nothing, type ReactiveControllerHost, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import type { Album, Rotation } from "../../api/contract";
import "../../components/af-button";
import "../../components/af-help";
import "../../components/af-icon";
import "../../components/af-icon-button";
import "../../components/af-list-item";
import "../../components/af-menu";
import type { NoticeTone } from "../../components/af-notice";
import type { HelpKey } from "../../data/help";
import type { Store } from "../../data/store";
import { t } from "../../i18n";
import { showsFact, showsSentence } from "../frames/shows-logic";
import { loadNames, NO_NAMES, whenWords } from "../frames/shows-when";
import type { ConditionNames } from "./conditions-logic";
import { joinNames, placeLine } from "./describe";
import { chosenAlbums } from "../../data/rotation-albums";
import { slideshowTitle } from "./editor-source";
import { ownFrameIds, targetFrameIds } from "./logic";
import { brokenConditions, rowWhen, type WhenContext } from "./row-when";
import { rowLine } from "./slideshow-sentence";
import "./rules-strings";

/** What a row needs from the page: the store, the clock, the names behind the conditions and what a tap does. */
export interface RowContext extends WhenContext {
  selected: string;
  busy: (id: string) => boolean;
  /** "Change now" of this slideshow is on its way. */
  changing: (id: string) => boolean;
  failed: (id: string) => boolean;
  cover: (album: Album | undefined) => TemplateResult;
  /** The notices of the row that do not depend on its times: album, offline frames, a pause after a manual send. */
  notices: (r: Rotation) => TemplateResult[];
  notice: (tone: NoticeTone, text: string, action: ((block: boolean) => TemplateResult) | null, help?: HelpKey) => TemplateResult;
  go: (path: string) => void;
  select: (id: string) => void;
  toggle: (r: Rotation, enabled: boolean) => void;
  menu: (r: Rotation, id: string) => void;
}

/** What the conditions of the rows are called: asked of Home Assistant once per set of entities, the object ids until it answers (admins only). */
export class RowNames {
  value: ConditionNames = NO_NAMES;
  private key = "";

  constructor(private readonly host: ReactiveControllerHost) {}

  sync(store: Store, rotations: readonly Rotation[]): void {
    const conditions = rotations.flatMap((r) => r.conditions ?? []);
    const key = store.state.isAdmin ? JSON.stringify(conditions) : "";
    if (key === this.key) return;
    this.key = key;
    void loadNames(store, conditions)
      .then((names) => {
        if (this.key !== key) return;
        this.value = names;
        this.host.requestUpdate();
      })
      .catch(() => undefined);
  }
}

/** Line 1 of the row: the slideshow's own words without its source ("Wechselt stündlich, jeden Mittwoch von 14:00 bis 18:00"), a still picture as the frame page says it. */
function lineOne(ctx: RowContext, r: Rotation): string {
  const s = ctx.store.state;
  if (r.mode === "static") return showsSentence(r, s.albums);
  const words = whenWords(s.timeZone, ctx.now.getTime(), ctx.names, s.rotationStatus[r.id]);
  return rowLine({ ...r, rules: r.rules ?? [], outside: r.outside ?? "hold" }, { ...words, source: "", albumsOf: () => "" });
}

/** The frames the slideshow reaches and its order and source: "Kinderzimmer, zufällig aus „Kinderzimmer“". */
function lineTwo(ctx: RowContext, r: Rotation, targets: string[]): string {
  const where = placeLine(r, targets);
  const order = showsFact(r, ctx.store.state.albums);
  return order ? t("row.from", { targets: where, order }) : where;
}

/** The line in quiet ink: the frames of a wall that keep an own setting. */
function quietNotes(ctx: RowContext, r: Rotation): TemplateResult | typeof nothing {
  const s = ctx.store;
  // a wall's frames that have an own setting do not follow it
  const own = r.target_type === "place" ? ownFrameIds(s.state.rotations) : new Set<string>();
  const reached = new Set(targetFrameIds(r, s.state.places, s.state.rotations));
  const skipped =
    s.state.places
      .find((p) => p.id === r.target_id)
      ?.placements.map((x) => x.device_id)
      .filter((id) => own.has(id) && !reached.has(id)) ?? [];
  return skipped.length ? html`<span class="note">${t("shows.skips", { frames: joinNames(skipped.map((id) => s.frameName(id))) })}</span>` : nothing;
}

/** Under the row: sleep times that leave no time to change, a condition Home Assistant lost, or times that are all over, each with "Bearbeiten" for admins. */
function timeNotes(ctx: RowContext, r: Rotation): TemplateResult[] {
  if (!r.enabled) return [];
  // under the row, not inside it: its help button must not sit in the row's own button
  const frames = ctx.store.state.sleep.frames.filter((f) => f.dead_rotation_ids.includes(r.id)).map((f) => ctx.store.frameName(f.device_id));
  const never = frames.length ? [ctx.notice("neutral", t("sched.sleep.rotNever", { frames: joinNames(frames) }), null, "help.repair.rotationNeverRuns")] : [];
  const edit = ctx.store.state.isAdmin ? () => html`<af-button variant="link" @click=${() => ctx.go(`/schedules/${r.id}`)}>${t("row.edit")}</af-button>` : null;
  const broken = brokenConditions(ctx.store.state.rotationStatus[r.id], r)[0];
  if (broken) return [...never, ctx.notice("warning", t("row.brokenNote", { entity: broken.entity_id ?? "" }), edit, "help.schedules.when")];
  return r.ended ? [...never, ctx.notice("neutral", t("row.endedNote"), edit, "help.schedules.when")] : never;
}

/** The picture of the row: the album's cover, else the glyph of the source that has none. */
function lead(ctx: RowContext, r: Rotation): TemplateResult {
  if (r.source === "albums") return ctx.cover(chosenAlbums(r, ctx.store.state.albums)[0]);
  return html`<span class="cover bare" slot="leading"><af-icon name=${r.source === "frame" ? "frames" : "library"}></af-icon></span>`;
}

/** The row of one slideshow (one that is off has no switch: there is nothing to pause); the enabled switch keeps its busy and error marks (`SaveMarks`) exactly. */
export function renderRotationRow(ctx: RowContext, r: Rotation): TemplateResult {
  const s = ctx.store;
  const admin = s.state.isAdmin;
  const title = slideshowTitle(r, s.state.albums) || t("sched.row.noAlbum");
  const still = r.mode === "static";
  const { text: run, cls: runCls } = rowWhen(ctx, r);
  const targets = r.target_type === "frame" ? [s.frameName(r.target_id)] : [s.place(r.target_id)?.name ?? ""].filter(Boolean);
  // a slideshow that is off waits for nothing and has nothing to resume
  const notes = still ? [] : [...ctx.notices(r), ...timeNotes(ctx, r)];
  return html`<div class="row ${r.enabled ? "" : "off"}" data-id=${r.id} role="listitem">
    <af-list-item class="main" ?selected=${ctx.selected === r.id} @af-activate=${() => (admin ? ctx.go(`/schedules/${r.id}`) : ctx.select(r.id))}>
      ${lead(ctx, r)}
      <b>${title}</b>
      <span slot="meta" class="lines">
        <span class="sum">${lineOne(ctx, r)}</span>
        <span class="targets">${lineTwo(ctx, r, targets)}</span>
        <span class="run-inline ${runCls}">${run}</span>
        ${quietNotes(ctx, r)}
      </span>
    </af-list-item>
    <div class="run ${runCls}">${run}</div>
    ${
      admin
        ? html`${
              still
                ? html`<span></span>`
                : html`<af-switch .checked=${live(r.enabled)} ?busy=${ctx.busy(r.id)} ?error=${ctx.failed(r.id)} @af-change=${(e: CustomEvent<boolean>) => ctx.toggle(r, e.detail)}
                    ><span class="sr-only">${t("sched.row.enable", { name: title })}</span></af-switch
                  >`
            }
            <af-menu
              label=${t("action.more")}
              .items=${[
                { id: "edit", label: t("sched.menu.edit"), icon: "pencil" },
                ...(still ? [] : [{ id: "change", label: t("sched.menu.change"), icon: "play", disabled: !r.enabled || ctx.changing(r.id), hint: r.enabled ? undefined : t("sched.menu.changeOff") }]),
                { id: "duplicate", label: t("sched.menu.duplicate"), icon: "copy" },
                { id: "delete", label: t("sched.menu.delete"), icon: "trash", destructive: true },
              ]}
              @af-select=${(e: CustomEvent<{ id: string }>) => ctx.menu(r, e.detail.id)}
            >
              <af-icon-button slot="trigger" icon="more" label=${t("action.more")}></af-icon-button>
            </af-menu>`
        : html`<span></span><span></span>`
    }
    ${notes.length ? html`<div class="notes">${notes}</div>` : nothing}
  </div>`;
}
