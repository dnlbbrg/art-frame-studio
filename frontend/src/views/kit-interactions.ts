import { css, html, type TemplateResult } from "lit";
import { query, state } from "lit/decorators.js";
import { customElement } from "../define";
import { AfElement, baseStyles } from "../styles/base";
import "../components/af-button";
import "../components/af-choice-panel";
import "../components/af-confirm";
import "../components/af-fields";
import "../components/af-filter-register";
import "../components/af-hold-button";
import "../components/af-list-item";
import "../components/af-menu";
import "../components/af-skeleton";

const later = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));
const ROOMS = ["Wohnzimmer", "Esszimmer", "Büro", "Flur", "Dachboden", "Schlafzimmer", "Küche"];

/** The kit's section of what moves under the hand: hold, switch, gliding mark, handover, telling button, growing panel. */
@customElement("af-kit-interactions")
export class AfKitInteractions extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      section {
        margin-bottom: var(--af-space-10);
      }
      h2 {
        margin: 0 0 var(--af-space-4);
        font: var(--af-type-title);
      }
      p {
        margin: 0 0 var(--af-space-3);
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--af-space-3);
        margin-bottom: var(--af-space-4);
      }
      .narrow {
        max-width: var(--af-measure);
      }
      .lines {
        display: grid;
        gap: var(--af-space-2);
        font: var(--af-type-ui);
      }
      .lines af-skeleton {
        --af-skeleton-line: 1lh;
        margin: 0;
      }
      af-filter-register {
        margin-bottom: var(--af-space-4);
      }
    `,
  ];

  @state() private confirmOpen = false;
  @state() private on = false;
  @state() private room = ROOMS[0]!;
  @state() private panelOpen = false;
  @state() private loading = false;
  @state() private share: number | null = null;
  @state() private gone = "";
  @query("#field") private field!: HTMLElement;

  private async load(ms: number): Promise<void> {
    this.loading = true;
    await later(ms);
    this.loading = false;
  }

  private async upload(): Promise<boolean> {
    for (let i = 0; i <= 10; i++) {
      this.share = i / 10;
      await later(200);
    }
    this.share = null;
    return true;
  }

  private renderHold(): TemplateResult {
    const told = (what: string) => (): void => void (this.gone = `${what} gelöscht`);
    return html`<section id="hold">
      <h2>Halten statt Rückfrage</h2>
      <p role="status">${this.gone || "Ein kurzer Tipp löscht nichts."}</p>
      <div class="row">
        <af-hold-button variant="destructive" @af-hold=${told("Album")}>Album löschen</af-hold-button>
        <af-hold-button variant="destructive" irreversible @af-hold=${told("Foto")}>Endgültig löschen</af-hold-button>
        <af-hold-button variant="destructive-quiet" icon="trash" @af-hold=${told("Wand")}>Wand löschen</af-hold-button>
        <af-hold-button variant="destructive" disabled>Gesperrt</af-hold-button>
      </div>
      <div class="row">
        <af-menu
          label="Aktionen"
          .items=${[
            { id: "a", label: "Umbenennen", icon: "edit" },
            { id: "b", label: "Löschen", icon: "trash", destructive: true, hold: "short", hint: "Die Diashow dieser Wand geht mit." },
          ]}
          @af-select=${(e: CustomEvent<{ id: string }>) => (this.gone = e.detail.id === "b" ? "Über das Menü gelöscht" : "Umbenannt")}
        >
          <af-button slot="trigger">Menü</af-button>
        </af-menu>
        <af-button @click=${() => (this.confirmOpen = true)}>Mit Bild und Frage</af-button>
        <af-confirm
          ?open=${this.confirmOpen}
          heading="Wirklich löschen?"
          text="Das lässt sich nicht rückgängig machen."
          confirm-label="Endgültig löschen"
          irreversible
          @af-cancel=${() => (this.confirmOpen = false)}
          @af-confirm=${() => (this.confirmOpen = false)}
        ></af-confirm>
      </div>
    </section>`;
  }

  private renderWork(): TemplateResult {
    return html`<section id="work">
      <h2>Buttons, die ihre Arbeit melden</h2>
      <div class="row">
        <af-button variant="primary" loading-label="Speichert …" .action=${() => later(1500).then(() => true)}>Speichern</af-button>
        <af-button .action=${() => later(120).then(() => true)}>Sofort fertig</af-button>
        <af-button .action=${() => later(900).then(() => false)}>Geht schief</af-button>
        <af-button icon="upload" .progress=${this.share} .action=${() => this.upload()}>Hochladen</af-button>
      </div>
    </section>`;
  }

  private renderWait(): TemplateResult {
    return html`<section id="wait">
      <h2>Platzhalter mit Übergabe</h2>
      <div class="row">
        <af-button size="sm" @click=${() => void this.load(200)}>Kurz laden</af-button>
        <af-button size="sm" @click=${() => void this.load(1200)}>Lange laden</af-button>
      </div>
      <af-skeleton-gate class="narrow" ?loading=${this.loading}>
        <div slot="skeleton" class="lines"><af-skeleton line></af-skeleton><af-skeleton line></af-skeleton><af-skeleton line></af-skeleton></div>
        <div class="lines"><span>Wohnzimmer</span><span>Esszimmer</span><span>Büro</span></div>
      </af-skeleton-gate>
    </section>`;
  }

  private renderGlide(): TemplateResult {
    return html`<section id="glide">
      <h2>Schalter, Strich und Auswahl</h2>
      <div class="row">
        <af-switch label="Diashow aktiv" ?checked=${this.on} @af-change=${(e: CustomEvent<boolean>) => (this.on = e.detail)}></af-switch>
        <af-button size="sm" @click=${() => (this.on = !this.on)}>Von außen umlegen</af-button>
      </div>
      <af-filter-register
        class="narrow"
        label="Raum"
        .options=${ROOMS.map((id) => ({ id, label: id }))}
        .value=${this.room}
        @af-change=${(e: CustomEvent<string>) => (this.room = e.detail)}
      ></af-filter-register>
      <div class="row">
        <af-button id="field" trailing-icon="chevron-down" expanded=${this.panelOpen ? "true" : "false"} @click=${() => (this.panelOpen = !this.panelOpen)}>${this.room}</af-button>
        <af-choice-panel heading="Raum wählen" ?open=${this.panelOpen} .anchor=${this.field} @af-close=${() => (this.panelOpen = false)}>
          ${ROOMS.map((id) => html`<af-list-item radio ?selected=${id === this.room} @click=${() => ((this.room = id), (this.panelOpen = false))}>${id}</af-list-item>`)}
        </af-choice-panel>
      </div>
    </section>`;
  }

  override render(): TemplateResult {
    return html`${this.renderHold()} ${this.renderWork()} ${this.renderWait()} ${this.renderGlide()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-kit-interactions": AfKitInteractions;
  }
}
