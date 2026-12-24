import { css, html, nothing, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import "../../components/af-image";
import type { RecipeV2 } from "../../editor/recipe";
import { formatMinutes, t } from "../../i18n";
import { AfElement, baseStyles } from "../../styles/base";
import { cropBox, cropStyles } from "../library/lib-crop";
import { DAY_MIN, minutesOf, parseClock } from "./logic";
import { QUIET_FROM, QUIET_TO, SUGGEST_EVERY, tileCrop, tileScale, type SuggestedLane, type SuggestedSlot } from "./suggestion-logic";
import "./strings";

/** Below this own width (a BREAKPOINTS step) five tiles of the widest shape no longer fit between their hours: strips. */
const STRIP_BELOW = 900;

/**
 * Where a minute sits on the day line: the waking day spreads over the middle, each quiet stretch gets a short dotted
 * tail as wide as half the widest tile, so the line starts right after the names. `a` counts tails, `b` the middle.
 */
export function linePos(m: number): { a: number; b: number } {
  const wake = parseClock(QUIET_TO);
  const sleep = parseClock(QUIET_FROM);
  if (m <= wake) return { a: m / wake, b: 0 };
  if (m >= sleep) return { a: 1 + (m - sleep) / (DAY_MIN - sleep), b: 1 };
  return { a: 1, b: (m - wake) / (sleep - wake) };
}

const at = (m: number): string => {
  const p = linePos(m);
  return `--a:${p.a};--b:${p.b}`;
};

/**
 * The preview of the empty schedules page: one row per frame that answers, its picture now beside its name and five
 * library pictures a day at the suggested hours under the day line. Every tile has the shape of its frame as it hangs
 * (equal area to the 3 : 4 thumb, so rows weigh the same) and shows the part of the picture that frame would show.
 * Quiet time is the line turning dotted, said once under the rows. Narrow: a strip of five cells per frame.
 * Nothing here is stored; the heading says so.
 */
@customElement("af-schedule-suggestion")
export class AfScheduleSuggestion extends AfElement {
  static override styles = [
    baseStyles,
    cropStyles,
    css`
      :host {
        /* half the widest tile and a breath: the 7:00 and 19:00 tiles stay inside the line */
        --_tail: calc(var(--af-thumb-md) * var(--_wmax, 1) / 2 + var(--af-space-2));
        display: block;
        container-type: inline-size;
      }
      h3 {
        margin: 0;
        font: var(--af-type-subhead);
      }
      .head p {
        margin: var(--af-space-1) 0 0;
        font: var(--af-type-meta);
        color: var(--af-text-2);
      }
      .lanes {
        display: grid;
        grid-template-columns: auto var(--af-tl-name) minmax(0, 1fr);
        column-gap: var(--af-space-4);
        margin-top: var(--af-space-4);
      }
      .lane {
        display: grid;
        grid-column: 1 / -1;
        grid-template-columns: subgrid;
        align-items: start;
        padding-block: var(--af-space-4);
        border-top: var(--af-border);
      }
      /* the tile tops of a row share one edge: under the line on the track, beside it the now tile and the name */
      .lane > .now,
      .lane > .who {
        padding-top: var(--af-space-3);
      }
      .who {
        display: flex;
        flex-direction: column;
        gap: var(--af-space-0);
        min-width: 0;
      }
      b {
        font: var(--af-type-ui-strong);
        overflow-wrap: anywhere;
      }
      .who span,
      .nowt {
        font: var(--af-type-meta);
        color: var(--af-text-2);
      }
      .track {
        position: relative;
        display: grid;
        padding-top: var(--af-space-3);
      }
      .line {
        position: absolute;
        top: 0;
        height: 0;
        border-top: var(--af-line-w) solid var(--af-line-strong);
      }
      .line.quiet {
        border-top-style: dotted;
        opacity: var(--af-dim-stale);
      }
      .line.q1 {
        left: 0;
        width: var(--_tail);
      }
      .line.day {
        left: var(--_tail);
        right: var(--_tail);
      }
      .line.q2 {
        right: 0;
        width: var(--_tail);
      }
      /* the now line ends above the time labels, so it never strikes through "13:00" */
      .stem {
        position: absolute;
        top: 0;
        bottom: calc(1lh + var(--af-space-1));
        font: var(--af-type-caption);
        width: var(--af-line-w);
        background: var(--af-text);
      }
      .track .stem {
        left: calc(var(--_tail) * var(--a) + (100% - 2 * var(--_tail)) * var(--b));
      }
      /* every slot shares the one grid cell, so the track is as tall as its tallest tile with its time */
      .slot {
        grid-area: 1 / 1;
        justify-self: start;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--af-space-1);
        margin-inline-start: calc(var(--_tail) * var(--a) + (100% - 2 * var(--_tail)) * var(--b));
        transform: translateX(-50%);
        font: var(--af-type-caption);
        color: var(--af-text-2);
        transition: opacity var(--af-dur-base) var(--af-ease-std);
      }
      /* a past slot dims its picture only: the time stays in full ink, so the row never reads as half loaded */
      .slot.past .th {
        opacity: var(--af-dim-stale);
      }
      .th {
        width: calc(var(--af-thumb-md) * var(--_wf));
        aspect-ratio: var(--_a);
        overflow: hidden;
        border-radius: var(--af-radius-xs);
        box-shadow: inset 0 0 0 var(--af-line-w) var(--af-image-hairline);
      }
      .th af-image {
        width: 100%;
        height: 100%;
      }
      /* the ring stands inside the reading edge */
      .now {
        padding-inline-start: var(--af-space-1);
      }
      .now .th {
        box-shadow:
          0 0 0 var(--af-space-0) var(--af-surface-ground),
          0 0 0 var(--af-space-1) var(--af-text);
      }
      /* narrow: the frame on one row with its picture now, its five changes as a strip under it */
      .lanes.strips {
        display: block;
      }
      .strips .lane {
        display: block;
      }
      /* the names stand in one column down the rows, after the widest now tile */
      .strips .head-row {
        display: grid;
        grid-template-columns: calc(var(--af-thumb-md) * var(--_wmax) + var(--af-space-1)) minmax(0, 1fr);
        align-items: center;
        column-gap: var(--af-space-3);
      }
      .strips .now,
      .strips .who {
        padding-top: 0;
      }
      /* five cells over the width, never larger than the large thumb when the strips stand in a wider panel */
      .strip {
        --_cell: min((100cqw - var(--af-space-8)) / 5, var(--af-thumb-lg));
        position: relative;
        display: grid;
        grid-template-columns: repeat(5, var(--_cell));
        width: fit-content;
        align-items: start;
        gap: var(--af-space-2);
        margin-top: var(--af-space-3);
      }
      .cell {
        display: flex;
        flex-direction: column;
        gap: var(--af-space-1);
        align-items: center;
        font: var(--af-type-caption);
        color: var(--af-text-2);
      }
      .cell .th {
        width: 100%;
      }
      .cell.past .th {
        opacity: var(--af-dim-stale);
      }
      .strip .stem {
        top: calc(var(--af-space-1) * -1);
        bottom: auto;
        height: calc(var(--_cell) / var(--_a) + var(--af-space-2));
        left: calc(var(--p) * 1%);
      }
      .quiet-note {
        display: flex;
        align-items: center;
        gap: var(--af-space-3);
        margin: 0;
        padding-top: var(--af-space-4);
        border-top: var(--af-border);
        font: var(--af-type-meta);
        color: var(--af-text-2);
      }
      .quiet-note i {
        flex: none;
        width: var(--af-space-6);
        border-top: var(--af-line-w) dotted var(--af-line-strong);
      }
    `,
  ];

  @property({ attribute: false }) lanes: SuggestedLane[] = [];
  @property({ attribute: false }) names: Record<string, string> = {};
  /** Saved Bildstudio recipes by image id (null: never edited); a picture without an entry gets the send rule alone. */
  @property({ attribute: false }) recipes: Record<string, RecipeV2 | null> = {};
  @property({ attribute: false }) now = new Date();
  @property({ type: Boolean, reflect: true }) narrow = false;
  /** Own width below STRIP_BELOW: the strips of the narrow layout. */
  @state() private tight = false;

  private observer?: ResizeObserver;

  override connectedCallback(): void {
    super.connectedCallback();
    this.observer = new ResizeObserver(() => {
      const w = this.clientWidth;
      this.tight = w > 0 && w < STRIP_BELOW;
    });
    this.observer.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.observer?.disconnect();
  }

  protected override willUpdate(): void {
    // the tails of every row take the widest tile, so the hours stand in one column down the rows
    this.style.setProperty("--_wmax", String(Math.max(1, ...this.lanes.map((l) => tileScale(l.aspect).w))));
  }

  private slotImage(lane: SuggestedLane, s: SuggestedSlot): TemplateResult {
    const c = tileCrop(s.image, lane, this.recipes[s.image.id] ?? null);
    return cropBox(s.image, c.aspect, { focal: c.focal, zoom: c.zoom, fit: c.fit, label: s.image.title ?? "" });
  }

  /** The frame's picture now: the stored copy it reported, already in the frame's shape, shown whole to its window like on the Rahmen view. */
  private nowTile(lane: SuggestedLane): TemplateResult {
    return html`<div class="now">${lane.now ? html`<div class="th"><af-image src=${lane.now.url} avg-color=${lane.now.avgColor} alt=${lane.now.title ?? ""}></af-image></div>` : nothing}</div>`;
  }

  private who(lane: SuggestedLane, name: string, nowMin: number): TemplateResult {
    return html`<div class="who">
      <b>${name}</b>${lane.now?.title ? html`<span>${t("sched.sug.shows", { title: lane.now.title })}</span>` : nothing}<span class="nowt">${t("sched.sug.now", { time: formatMinutes(nowMin) })}</span>
    </div>`;
  }

  private track(lane: SuggestedLane, nowMin: number): TemplateResult {
    return html`<div class="track" role="img" aria-label=${t("sched.sug.laneLabel", { frame: this.names[lane.deviceId] ?? "", times: lane.slots.map((s) => formatMinutes(s.at)).join(", ") })}>
      <span class="line quiet q1"></span>
      <span class="line day"></span>
      <span class="line quiet q2"></span>
      ${lane.slots.map(
        (s) =>
          html`<div class="slot ${s.at < nowMin ? "past" : ""}" style=${at(s.at)}>
            <div class="th">${this.slotImage(lane, s)}</div>
            <span>${formatMinutes(s.at)}</span>
          </div>`,
      )}
      <i class="stem" style=${at(nowMin)}></i>
    </div>`;
  }

  private strip(lane: SuggestedLane, nowMin: number): TemplateResult {
    const first = lane.slots[0]!.at;
    const last = lane.slots[lane.slots.length - 1]!.at;
    // between two cells the line moves with the time, before the first and after the last it stays at the edge
    const k = Math.min(lane.slots.length - 2, Math.max(0, lane.slots.filter((s) => s.at <= nowMin).length - 1));
    const frac = Math.min(1, Math.max(0, (nowMin - lane.slots[k]!.at) / SUGGEST_EVERY));
    const p = nowMin <= first ? 0 : nowMin >= last ? 100 : ((k + 0.5 + frac) / lane.slots.length) * 100;
    return html`<div class="strip">
      ${lane.slots.map(
        (s) =>
          html`<div class="cell ${s.at < nowMin ? "past" : ""}">
            <div class="th">${this.slotImage(lane, s)}</div>
            <span>${formatMinutes(s.at)}</span>
          </div>`,
      )}
      <i class="stem" style=${`--p:${p}`}></i>
    </div>`;
  }

  override render(): TemplateResult {
    const nowMin = minutesOf(this.now);
    const strips = this.narrow || this.tight;
    const scales = this.lanes.map((l) => tileScale(l.aspect));
    return html`<div class="head">
        <h3>${t("sched.sug.title")}</h3>
        <p>${t("sched.sug.sub", { every: SUGGEST_EVERY / 60, from: formatMinutes(parseClock(QUIET_FROM)), to: formatMinutes(parseClock(QUIET_TO)) })}</p>
      </div>
      <div class="lanes ${strips ? "strips" : ""}">
        ${this.lanes.map((lane, i) => {
          const name = this.names[lane.deviceId] ?? "";
          const shape = `--_a:${lane.aspect};--_wf:${scales[i]!.w}`;
          return html`<div class="lane" role="group" aria-label=${name} style=${shape}>
            ${
              strips
                ? html`<div class="head-row">${this.nowTile(lane)}${this.who(lane, name, nowMin)}</div>
                    ${this.strip(lane, nowMin)}`
                : html`${this.nowTile(lane)}${this.who(lane, name, nowMin)}${this.track(lane, nowMin)}`
            }
          </div>`;
        })}
      </div>
      <p class="quiet-note"><i></i>${t("sched.sug.quietAll", { from: formatMinutes(parseClock(QUIET_FROM)), to: formatMinutes(parseClock(QUIET_TO)) })}</p>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-schedule-suggestion": AfScheduleSuggestion;
  }
}
