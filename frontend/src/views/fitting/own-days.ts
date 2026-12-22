import { css, html, nothing, type TemplateResult } from "lit";
import { state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { OwnDay } from "../../api/contract";
import { errorMessage, StoreController } from "../../data/store";
import { haToday } from "../../data/store-rules";
import { t } from "../../i18n";
import { AfElement } from "../../styles/base";
import { focusButton } from "../../styles/focus";
import { formStyles } from "../schedules/editor-form-styles";
import { comingUp, dateWords, dayFrom, type DayDraft, dayProblem, type DayProblem, draftOf, isToday, MAX_DAYS, monthName, NAME_MAX } from "./own-days-logic";
import "../../components/af-button";
import "../../components/af-fields";
import "../../components/af-filter-select";
import "../../components/af-icon-button";
import "../../components/af-list-item";

/** The id of the row that is being added. */
const NEW = "new";
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

/**
 * The household's days ("Hochzeitstag, 12. Mai 2014, Album Familie"): on such a day every fitting slideshow shows only
 * that album. A row opens its form in place; every change applies at once, a removal can be taken back.
 */
@customElement("af-own-days")
export class AfOwnDays extends AfElement {
  static override styles = [
    ...formStyles,
    css`
      .add {
        /* its words start where the list above starts, the state layer reaches out */
        margin-inline-start: calc(-1 * var(--af-space-4));
      }
      .rows {
        margin: 0 0 var(--af-space-2);
        padding: 0;
        list-style: none;
      }
      .rows > li {
        display: flex;
        align-items: center;
      }
      .rows > li + li {
        border-top: var(--af-border);
      }
      .rows af-list-item {
        flex: 1;
        min-width: 0;
      }
      .rows af-icon-button {
        flex: none;
        margin-inline-end: var(--af-space-1);
      }
      .form {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: var(--af-space-4);
        padding: var(--af-space-4) var(--af-row-inset);
      }
      /* one line where it fits; on a narrow phone the year goes below day and month */
      .date {
        display: flex;
        flex-wrap: wrap;
        align-items: end;
        gap: var(--af-space-3);
      }
      .date > * {
        flex: 1 1 var(--af-space-16);
        min-width: 0;
      }
      .date .month {
        flex: 3 1 var(--af-frame-mini);
      }
      .date .year {
        flex-basis: calc(var(--af-space-16) + var(--af-space-3));
      }
      .form .helper {
        margin: 0;
      }
      .intro {
        max-width: var(--af-measure);
        margin: 0 0 var(--af-space-2);
      }
      .today {
        color: var(--af-text);
        font-weight: var(--af-weight-strong);
      }
      .gone {
        color: var(--af-warning-text);
      }
    `,
  ];

  private readonly store = new StoreController(this);
  /** The id of the day whose form is open, `NEW` for a new one, "" for none. */
  @state() private editing = "";
  @state() private draft: DayDraft = { name: "", day: "", month: 1, year: "", album_id: "" };
  /** Problems show after the first try to save, never while somebody still types. */
  @state() private tried = false;
  @state() private busy = false;
  @state() private error = "";

  private today(): string {
    return haToday(this.store.value.state.timeZone, this.store.value.now());
  }

  private get days(): OwnDay[] {
    return this.store.value.state.insights.days;
  }

  private open(day: OwnDay | null): void {
    const today = this.today();
    this.editing = day?.id ?? NEW;
    this.draft = day
      ? draftOf(day)
      : { name: "", day: "", month: Number(today.slice(5, 7)), year: "", album_id: this.store.value.state.albums.length === 1 ? this.store.value.state.albums[0]!.id : "" };
    this.tried = false;
    this.error = "";
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>("af-field.name")?.focus());
  }

  /** Close the form and hand the focus back to the row it came from, or to the add button. */
  private async close(): Promise<void> {
    const id = this.editing;
    this.editing = "";
    await this.updateComplete;
    const row = this.renderRoot.querySelector(`af-list-item[data-id="${CSS.escape(id)}"]`);
    focusButton(row ?? this.renderRoot.querySelector("af-button.add"));
  }

  private async put(days: OwnDay[]): Promise<boolean> {
    this.busy = true;
    this.error = "";
    try {
      await this.store.value.actions.setOwnDays(days);
      return true;
    } catch (err) {
      this.error = errorMessage(err);
      return false;
    } finally {
      this.busy = false;
    }
  }

  private problem(): DayProblem | null {
    return dayProblem(
      this.draft,
      this.today(),
      this.store.value.state.albums.map((a) => a.id),
    );
  }

  private async save(): Promise<void> {
    this.tried = true;
    if (this.busy || this.problem()) return;
    const id = this.editing === NEW ? `day-${Date.now().toString(36)}` : this.editing;
    const day = dayFrom(this.draft, id);
    if (await this.put(this.editing === NEW ? [...this.days, day] : this.days.map((d) => (d.id === id ? day : d)))) {
      this.editing = id;
      await this.close();
    }
  }

  private async drop(day: OwnDay): Promise<void> {
    if (this.busy || !(await this.put(this.days.filter((d) => d.id !== day.id)))) return;
    const store = this.store.value;
    store.toast(t("days.removed", { name: t("shows.quote", { name: day.name }) }), {
      action: {
        label: t("days.undo"),
        // the list may have changed since: the day joins what is there now
        run: () => void store.actions.setOwnDays([...store.state.insights.days, day]).catch((err: unknown) => store.toast(t("read.failed", { reason: errorMessage(err) }), { tone: "red" })),
      },
    });
    await this.updateComplete;
    focusButton(this.renderRoot.querySelector("af-button.add"));
  }

  private set(change: Partial<DayDraft>): void {
    this.draft = { ...this.draft, ...change };
  }

  private onKey(e: KeyboardEvent): void {
    // Escape closes the form, never the sheet around it
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      void this.close();
    } else if (e.key === "Enter" && (e.composedPath()[0] as Element).localName === "input") {
      e.preventDefault();
      void this.save();
    }
  }

  private renderForm(): TemplateResult {
    const d = this.draft;
    const problem = this.tried ? this.problem() : null;
    const wrong = (p: DayProblem): string => (problem === p ? t(`days.need.${p}`) : "");
    const albums = this.store.value.state.albums;
    return html`<div class="form" role="group" aria-label=${t("days.legend")} @keydown=${(e: KeyboardEvent) => this.onKey(e)}>
      <af-field
        class="name"
        label=${t("days.name")}
        placeholder=${t("days.name.hint")}
        maxlength=${NAME_MAX}
        .value=${d.name}
        ?error=${problem === "name"}
        helper=${wrong("name")}
        @af-input=${(e: CustomEvent<string>) => this.set({ name: e.detail })}
      ></af-field>
      <div class="date">
        <af-field
          class="day"
          label=${t("days.day")}
          type="number"
          maxlength="2"
          .value=${d.day}
          ?error=${problem === "date"}
          @af-input=${(e: CustomEvent<string>) => this.set({ day: e.detail })}
        ></af-field>
        <af-filter-select
          class="month"
          label=${t("days.month")}
          .options=${MONTHS.map((m) => ({ id: String(m), label: monthName(m) }))}
          .value=${String(d.month)}
          @af-change=${(e: CustomEvent<string>) => this.set({ month: Number(e.detail) })}
        ></af-filter-select>
        <af-field
          class="year"
          label=${t("days.year")}
          type="number"
          maxlength="4"
          placeholder=${t("days.year.hint")}
          .value=${d.year}
          ?error=${problem === "year"}
          @af-input=${(e: CustomEvent<string>) => this.set({ year: e.detail })}
        ></af-field>
      </div>
      <p class="helper ${problem === "date" || problem === "year" ? "err" : ""}" role=${problem === "date" || problem === "year" ? "alert" : nothing}>
        ${wrong("date") || wrong("year") || t("days.year.help")}
      </p>
      <af-filter-select
        class="album"
        label=${t("days.album")}
        .options=${albums.map((a) => ({ id: a.id, label: a.name }))}
        .value=${d.album_id}
        @af-change=${(e: CustomEvent<string>) => this.set({ album_id: e.detail })}
      ></af-filter-select>
      ${problem === "album" ? html`<p class="helper err" role="alert">${t("days.need.album")}</p>` : nothing}
      <div class="actions">
        <af-button class="save" ?loading=${this.busy} @click=${() => void this.save()}>${t("action.save")}</af-button>
        <af-button class="cancel" variant="quiet" @click=${() => void this.close()}>${t("action.cancel")}</af-button>
      </div>
    </div>`;
  }

  private renderRow(d: OwnDay, today: string): TemplateResult {
    if (this.editing === d.id) return html`<li>${this.renderForm()}</li>`;
    const album = this.store.value.album(d.album_id);
    return html`<li>
      <af-list-item wrap data-id=${d.id} label=${t("days.edit", { name: d.name })} @af-activate=${() => this.open(d)}
        >${d.name}<span slot="meta"
          >${isToday(d, today) ? html`<span class="today">${t("days.today")}</span> · ` : nothing}${dateWords(d)} · ${album ? album.name : html`<span class="gone">${t("days.albumGone")}</span>`}</span
        ></af-list-item
      >
      <af-icon-button icon="trash" label=${t("days.remove", { name: d.name })} @click=${() => void this.drop(d)}></af-icon-button>
    </li>`;
  }

  override render(): TemplateResult {
    const today = this.today();
    const days = comingUp(this.days, today);
    const noAlbum = this.store.value.state.albums.length === 0;
    const full = days.length >= MAX_DAYS;
    return html`<fieldset>
      <legend>${t("days.legend")}</legend>
      <p class="helper intro">${t("days.help")}</p>
      ${
        days.length > 0 || this.editing === NEW
          ? html`<ul class="group rows">
              ${days.map((d) => this.renderRow(d, today))} ${this.editing === NEW ? html`<li>${this.renderForm()}</li>` : nothing}
            </ul>`
          : nothing
      }
      ${this.error ? html`<p class="helper err" role="alert">${t("read.failed", { reason: this.error })}</p>` : nothing}
      ${
        noAlbum || full
          ? html`<p class="helper">${noAlbum ? t("days.noAlbum") : t("days.full", { max: MAX_DAYS })}</p>`
          : this.editing === NEW
            ? nothing
            : html`<af-button class="add" variant="quiet" icon="plus" @click=${() => this.open(null)}>${t("days.add")}</af-button>`
      }
    </fieldset>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-own-days": AfOwnDays;
  }
}
