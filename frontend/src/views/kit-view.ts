import { css, html, nothing, type TemplateResult } from "lit";
import { state } from "lit/decorators.js";
import { customElement } from "../define";
import type { ImageEntry } from "../api/contract";
import { StoreController } from "../data/store";
import { t } from "../i18n";
import { SECTIONS } from "../nav";
import { AfElement, baseStyles } from "../styles/base";
import "../components/af-banner";
import "../components/af-chip";
import "../components/af-disclosure";
import "../components/af-list-item";
import "../components/af-thumb";
import "../components/af-bottom-nav";
import "../components/af-button";
import "../components/af-tool-group";
import "../components/af-delivery-progress";
import "../components/af-empty";
import "../components/af-notice";
import "../components/af-progress-line";
import "../components/af-fields";
import "../components/af-filter-register";
import "../components/af-frame";
import { colorsFor, frameLook, SIZE_CLASSES, viewScale } from "../data/frame-specs";
import { sizeLabel } from "./frames/frame-physical";
import "../components/af-icon";
import "../components/af-image";
import "../components/af-icon-button";
import "../components/af-resize-handle";
import "../components/af-menu";
import "../components/af-page-header";
import "../components/af-segmented";
import "../components/af-send-button";
import type { SendTarget } from "../components/af-send-button";
import "../components/af-segmented-nav";
import "../components/af-skeleton";
import "../components/af-spinner";
import "../components/af-ticket";
import "./frames/frame-unit";
import { forced, FORCES, type Force } from "./kit-force";
import "./kit-interactions";
import { renderSwitches, switchStateRows, switchStyles } from "./kit-switches";
import "./wall/wall-tabs";

/** The picture a frame shows, as the library entry a tile takes (the gallery has no library). */
const pictureOf = (f: { current_url?: string | null; avg_color?: string | null }): ImageEntry =>
  ({ image_url: f.current_url, thumb_url: f.current_url, avg_color: f.avg_color, edge_light: false, focal: [0.5, 0.5] }) as unknown as ImageEntry;

/** Dev gallery (`#/kit`, mock mode only): every base component in every state, in one scroll. */
/** Every frame that exists (data/frame-specs), drawn at 0.24 px per mm so the sizes compare. */
const SEND_ONE: SendTarget[] = [{ id: "bl", name: "Büro links", orientation: "portrait" }];
const SEND_MIXED: SendTarget[] = [...SEND_ONE, { id: "sofa", name: "Sofa", orientation: "landscape" }];
const REAL_FRAMES = ([1, 2] as const).flatMap((gen) => SIZE_CLASSES[gen].flatMap((size) => colorsFor(gen).map((color) => [gen, size, color] as const)));
/** One scale for the row: the largest frame is 300 px wide, so it fits a phone and a 7.3 in still shows its picture. */
const REAL_SCALE = viewScale(
  300,
  REAL_FRAMES.map(([gen, size, color]) => ({ gen, size, color, orientation: "landscape" as const, sizeAssumed: false })),
);

@customElement("af-kit-view")
export class AfKitView extends AfElement {
  static override styles = [
    baseStyles,
    switchStyles,
    css`
      :host {
        display: block;
        padding-top: var(--af-space-4);
        scroll-padding-top: var(--af-space-12);
      }
      section {
        margin-bottom: var(--af-space-10);
      }
      h2 {
        margin: 0 0 var(--af-space-4);
        font: var(--af-type-title);
      }
      .rule {
        max-width: var(--af-measure);
        margin: 0 0 var(--af-space-4);
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--af-space-4);
        margin-bottom: var(--af-space-4);
      }
      /* a piece of the Frames wall: the frames hang as they do there (5.3.1), at a fixed unit */
      .wall {
        --u: calc(var(--af-space-1) + var(--af-space-0));
        display: flex;
        flex-wrap: wrap;
        gap: var(--af-space-8) calc(5 * var(--u));
        padding: var(--af-space-8) var(--af-space-6);
        background: var(--af-surface-wall);
      }
      .cap {
        margin: var(--af-space-4) 0 var(--af-space-2);
        color: var(--af-text-2);
        font: var(--af-type-meta);
      }
      .narrow {
        max-width: var(--af-popover-max);
      }
      .choices {
        display: grid;
        grid-template-columns: repeat(3, var(--af-thumb-lg));
        gap: var(--af-space-3);
      }
      .on-inverse {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--af-space-2);
        padding: var(--af-space-2) var(--af-space-3);
        background: var(--af-surface-inverse);
        color: var(--af-text-on-inverse);
      }
      .grab-box {
        position: relative;
        width: var(--af-thumb-lg);
        height: var(--af-thumb-lg);
        margin: var(--af-space-3);
        background: var(--af-surface-sunken);
      }
      .states {
        display: grid;
        gap: var(--af-space-6);
      }
      .states h3 {
        margin: 0 0 var(--af-space-2);
        font: var(--af-type-ui-strong);
      }
      .states .cells {
        display: flex;
        flex-wrap: wrap;
        gap: var(--af-space-4) var(--af-space-5);
      }
      .states figure {
        display: grid;
        align-content: start;
        justify-items: start;
        gap: var(--af-space-2);
        min-width: var(--af-thumb-lg);
        margin: 0;
      }
      .states figcaption {
        color: var(--af-text-3);
        font: var(--af-type-meta);
      }
      .states .none {
        color: var(--af-text-3);
        font: var(--af-type-meta);
      }
      .states .unit {
        --u: calc(var(--af-space-0) * 2.5);
        padding: var(--af-space-4);
        background: var(--af-surface-wall);
      }
      .states .nav {
        height: var(--af-space-10);
      }
      .states .tabs {
        width: var(--af-popover-min);
        height: var(--af-space-10);
      }
      /* a phone's width, inside the page padding on a phone */
      .states .bottom {
        width: min(var(--af-side-sheet), 100vw - var(--af-space-8));
      }
      .states .slider {
        width: var(--af-tile-min);
      }
      .real {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: var(--af-space-6);
        padding: var(--af-space-6);
        background: var(--af-surface-wall);
      }
      .real figure {
        margin: 0;
      }
      .thumb {
        width: var(--af-thumb-lg);
      }
      .states .framed {
        width: calc(var(--af-frame-mini) + var(--af-space-12));
        padding: var(--af-space-4);
        background: var(--af-surface-wall);
      }
    `,
  ];

  private readonly store = new StoreController(this);
  @state() private seg = "a";
  @state() private days: string[] = ["Mo"];
  @state() private tab = "a";
  @state() private choice = "b";
  @state() private place = "p2";
  @state() private why = false;
  @state() private slider = 40;
  @state() private reg = "all";
  @state() private on = true;
  @state() private level = 40;

  override render(): TemplateResult {
    const s = this.store.value;
    const frames = s.state.frames;
    // every frame of the scale row shows a picture, so a frame of unknown colour is its outline, not a white plate
    const sample = frames.find((f) => f.current_url);
    const tile = sample && pictureOf(sample);
    return html`<af-page-header heading="Kit" fact="Alle Bausteine in allen Zuständen"></af-page-header>
      <section>
        <h2>Buttons</h2>
        <p class="rule">
          Eine Höhe je Kontext: 36 px am Desktop, 44 px schmal, sm 28 px nur in Zeilen. Fünf Stufen, pro Fläche höchstens eine gefüllte (Primär oder Senden). Löschen als gefüllte Stufe gibt es nur in
          einer Bestätigung.
        </p>
        <div class="row">
          <af-send-button .targets=${SEND_ONE}></af-send-button>
          <af-send-button .targets=${SEND_MIXED}></af-send-button>
          <af-send-button .targets=${SEND_ONE} busy></af-send-button>
          <af-send-button .targets=${SEND_ONE} disabled disabled-reason="Erst ein Bild wählen"></af-send-button>
        </div>
        <div class="row">
          <af-button variant="primary">Bild wählen</af-button>
          <af-button variant="secondary">Hochladen</af-button>
          <af-button variant="quiet" icon="save">Speichern</af-button>
          <af-button variant="destructive">Endgültig löschen</af-button>
          <af-button variant="destructive-quiet" icon="trash">Papierkorb leeren</af-button>
        </div>
        <div class="row">
          <af-button variant="primary" loading loading-label="Speichert …">Speichern</af-button>
          <af-button disabled disabled-reason="Erst ein Bild wählen">Senden</af-button>
          <af-button size="sm">In der Zeile</af-button>
          <af-icon-button icon="settings" label="Einstellungen"></af-icon-button>
          <af-icon-button icon="edit" toggle pressed label="Bearbeiten"></af-icon-button>
          <af-spinner></af-spinner>
        </div>
        <div class="row">
          <af-tool-group label="Werkzeuge">
            <af-icon-button icon="edit" label="Bearbeiten"></af-icon-button>
            <af-icon-button icon="fullscreen" label="Vollbild"></af-icon-button>
            <af-icon-button icon="more" label="Mehr"></af-icon-button>
          </af-tool-group>
          <af-tool-group label="Verlauf">
            <af-icon-button icon="undo" label="Rückgängig"></af-icon-button>
            <af-icon-button icon="redo" label="Wiederholen"></af-icon-button>
          </af-tool-group>
          <af-tool-group label="Zeitraum">
            <af-icon-button icon="previous" label="Vorheriger Tag"></af-icon-button>
            <af-icon-button icon="next" label="Nächster Tag"></af-icon-button>
            <af-button variant="quiet">Heute</af-button>
          </af-tool-group>
        </div>
      </section>
      ${this.renderStates()}
      <section>
        <h2>Felder</h2>
        <div class="row narrow">
          <af-field label="Name" placeholder="Wohnzimmer"></af-field>
          <af-field label="Fehler" error helper="Pflichtfeld" value="x"></af-field>
          <af-field variant="search" label="Suchen" placeholder="Suchen"></af-field>
          <af-switch label="Aktiv" .checked=${this.on} @af-change=${(e: CustomEvent<boolean>) => (this.on = e.detail)}></af-switch>
          <af-slider label="Helligkeit" .value=${this.level} default-value="50" .format=${(v: number) => `${v} %`} @af-input=${(e: CustomEvent<number>) => (this.level = e.detail)}></af-slider>
        </div>
        <div class="row narrow">
          <af-segmented
            label="Modus"
            .options=${[
              { id: "a", label: "Kachel" },
              { id: "b", label: "Liste" },
            ]}
            .value=${this.seg}
            @af-change=${(e: CustomEvent<string>) => (this.seg = e.detail)}
          ></af-segmented>
        </div>
        <af-filter-register
          label="Zeigen"
          .options=${[
            { id: "all", label: "Alle", count: 24 },
            { id: "fav", label: "Favoriten", count: 3 },
            { id: "new", label: "Neu" },
          ]}
          .value=${this.reg}
          @af-change=${(e: CustomEvent<string>) => (this.reg = e.detail)}
        ></af-filter-register>
      </section>
      <af-kit-interactions></af-kit-interactions>
      <section>
        <h2>Zeilen, Marken, Bildkacheln</h2>
        <div class="narrow">
          <af-list-item selected>
            <af-icon slot="leading" name="frames"></af-icon>Wohnzimmer<span slot="meta">Gewählt: die rote Linie am Rand</span>
            <af-chip slot="trailing" tone="success" mark>Bereit</af-chip>
          </af-list-item>
          <af-list-item><af-icon slot="leading" name="library"></af-icon>Bibliothek<span slot="meta">Eine Zeile als Knopf</span></af-list-item>
          <af-list-item checkable checked>Ein Haken am Rand</af-list-item>
          <af-list-item expandable
            ><span slot="meta">Mit Detail</span>Aufklappbar
            <div slot="detail">Das Detail erscheint unter der Zeile.</div></af-list-item
          >
          <af-list-item static>Nur Information<span slot="trailing">42</span></af-list-item>
          <af-list-item disabled>Gesperrt</af-list-item>
        </div>
        <div class="row">
          <af-chip>Neutral</af-chip>
          <af-chip tone="success" mark>Bereit</af-chip>
          <af-chip tone="sending" mark>Sendet</af-chip>
          <af-chip tone="warning" mark>Akku niedrig</af-chip>
          <af-chip tone="danger" icon="alert">Fehler</af-chip>
          <af-chip icon="lock">Gesperrt</af-chip>
        </div>
        <div class="row">
          ${
            tile
              ? html`<af-thumb class="thumb" .image=${tile} label="Bild" ratio="3/4" selectable selecting>
                  <af-chip slot="overlay" on-image icon="lock">Gesperrt</af-chip>
                </af-thumb>`
              : nothing
          }
          <af-button variant="link">Mehr anzeigen</af-button>
          <af-banner variant="inline" tone="neutral" icon="info" open text="Ein Hinweis im Fluss der Seite."></af-banner>
        </div>
        <div class="row narrow">
          <af-segmented
            variant="cards"
            label="Ziel"
            .options=${[
              { id: "a", label: "Rahmen", icon: "frames", meta: "Direkt senden" },
              { id: "b", label: "Ort", icon: "library", meta: "Alle Rahmen dort" },
            ]}
            .value=${this.seg}
            @af-change=${(e: CustomEvent<string>) => (this.seg = e.detail)}
          ></af-segmented>
          <af-segmented
            multiple
            label="Tage"
            .options=${["Mo", "Di", "Mi", "Do", "Fr"].map((d) => ({ id: d, label: d }))}
            .values=${this.days}
            @af-change=${(e: CustomEvent<string[]>) => (this.days = e.detail)}
          ></af-segmented>
          <af-segmented-nav
            mode="tabs"
            label="Orte"
            .items=${[
              { id: "a", label: "Büro", href: "", count: 3 },
              { id: "b", label: "Flur", href: "", count: 2 },
            ]}
            .value=${this.tab}
            @af-change=${(e: CustomEvent<string>) => (this.tab = e.detail)}
          ></af-segmented-nav>
          <af-field variant="inline" value="Name direkt ändern" accessible-name="Name"></af-field>
          <af-field variant="value" chars="2" type="number" stepper min="0" max="60" step="5" unit="min" value="15" label="Pause"></af-field>
          <af-field variant="value" chars="3" type="decimal" unit="%" value="100" menu menu-label="Zoomstufen" label="Zoom"></af-field>
          <af-switch label="Mit Beschreibung" description="Eine zweite Zeile unter dem Namen"></af-switch>
          <af-disclosure variant="row" heading="Zeile mit Meta"><span slot="meta">3 Bilder</span>Inhalt</af-disclosure>
          <af-disclosure variant="inline" heading="Warum?">Weil es so ist.</af-disclosure>
        </div>
      </section>
      ${renderSwitches()}
      <section>
        <h2>Wahl, Orte, Griffe</h2>
        <p class="rule">
          Eine Kachel (af-thumb) für jede Wahl aus Bildern oder Rahmen: radio in einer Gruppe, gedrückt als Schalter, bare um fremden Inhalt. Die Pfeiltasten wählen, ein Tabstopp je Gruppe.
        </p>
        <div class="choices" role="radiogroup" aria-label="Wand">
          ${["a", "b", "c"].map(
            (id) =>
              html`<af-thumb radio ratio="3/4" label=${`Wand ${id}`} ?selected=${this.choice === id} @click=${() => (this.choice = id)}>
                ${tile ? html`<af-image slot="media" thumb=${tile.thumb_url} avg-color=${tile.avg_color ?? ""} alt=""></af-image>` : html`<af-icon slot="media" name="frames"></af-icon>`}
                <span slot="caption">Wand ${id}</span><span slot="meta">Bereit</span>
              </af-thumb>`,
          )}
        </div>
        <div class="row">
          <af-thumb pressed ?selected=${this.why} label="Gedrückt" ratio="1" @click=${() => (this.why = !this.why)}
            ><af-icon slot="media" name="frames"></af-icon><span slot="caption">Als Schalter</span></af-thumb
          >
          <af-thumb pressed bare label="Nur die Fläche" @click=${() => (this.why = !this.why)}><af-chip slot="media">Bare</af-chip></af-thumb>
          <af-thumb disabled ratio="1" label="Gesperrt"><af-icon slot="media" name="library"></af-icon><span slot="caption">Gesperrt</span></af-thumb>
        </div>
        <div class="narrow" role="radiogroup" aria-label="Ziel">
          <af-list-item radio ?selected=${this.choice === "a"} @af-activate=${() => (this.choice = "a")}>Büro<span slot="meta">2 Rahmen</span></af-list-item>
          <af-list-item radio ?selected=${this.choice === "b"} @af-activate=${() => (this.choice = "b")}>Flur<span slot="meta">1 Rahmen</span></af-list-item>
          <af-list-item radio ?selected=${this.choice === "c"} @af-activate=${() => (this.choice = "c")}>Wohnzimmer<span slot="meta">3 Rahmen</span></af-list-item>
        </div>
        <div class="narrow">
          <af-segmented-nav
            mode="tabs"
            label="Orte"
            .items=${["Büro", "Flur", "Wohnzimmer", "Schlafzimmer", "Küche", "Gästezimmer", "Keller"].map((label, i) => ({ id: `p${i}`, label, href: "", count: i + 1 }))}
            .value=${this.place}
            @af-change=${(e: CustomEvent<string>) => (this.place = e.detail)}
          >
            <af-button variant="quiet" size="sm" icon="plus">Ort</af-button>
          </af-segmented-nav>
        </div>
        <div>
          <af-segmented-nav
            mode="steps"
            label="Kapitel"
            done-label="erledigt"
            .items=${[
              { id: "a", label: "Rahmen", href: "", done: true },
              { id: "b", label: "Wand", href: "" },
              { id: "c", label: "Bild", href: "" },
              { id: "d", label: "Diashow", href: "" },
            ]}
            .value=${"b"}
          ></af-segmented-nav>
        </div>
        <div class="row">
          <div class="grab-box">
            <af-resize-handle corner="nw" pointer-only label="Ecke oben links"></af-resize-handle>
            <af-resize-handle corner="se" label="Ecke unten rechts"></af-resize-handle>
          </div>
          <af-resize-handle value=${this.slider} min="0" max="100" step="5" label="Breite" @af-change=${(e: CustomEvent<number>) => (this.slider = e.detail)}></af-resize-handle>
          <af-resize-handle expandable ?expanded=${this.why} label="Info" @click=${() => (this.why = !this.why)}></af-resize-handle>
        </div>
        <div class="row">
          <af-button variant="link" expanded=${String(this.why)} @click=${() => (this.why = !this.why)}>Warum?</af-button>
          <af-field variant="value" chars="4" type="decimal" stepper min="1" max="24" step="0.5" unit="Std." value="1.5" label="Takt"></af-field>
        </div>
        <div class="narrow">
          <af-bottom-nav
            mode="actions"
            label="Auswahl"
            .items=${[
              { id: "send", label: "Senden", href: "", icon: "send", tone: "send" as const },
              { id: "album", label: "Zum Album", href: "", icon: "album" },
              { id: "trash", label: "Papierkorb", href: "", icon: "trash", tone: "destructive" as const, disabled: true },
            ]}
          ></af-bottom-nav>
        </div>
        <div class="on-inverse">
          <af-button inverse variant="quiet">Abbrechen</af-button>
          <af-button inverse variant="destructive-quiet" icon="trash">Löschen</af-button>
          <af-button inverse variant="primary" icon="album">Zum Album</af-button>
        </div>
      </section>
      <section>
        <h2>Banner und leere Zustände</h2>
        <af-banner open tone="yellow" text="Beispielhinweis"></af-banner>
        <af-empty headline="Nichts da" text="Hier erscheint, was du anlegst."></af-empty>
        <af-empty headline="Noch keine Bilder" text="Lade Bilder hoch oder hole sie aus den Medien."><af-icon slot="art" name="library"></af-icon></af-empty>
        <p class="cap">Leerer Zustand: Seite mit Objekt, Ursachen und Folgeaktion</p>
        <af-empty
          headline="Kein Rahmen gefunden"
          lead="In deinem Konto ist noch kein Rahmen."
          text="Prüfe in der SwitchBot-App, ob der Rahmen eingerichtet ist."
          .causes=${["Der Rahmen ist nicht eingerichtet.", "Die Cloud ist ausgeschaltet."]}
          hint="Danach kannst du erneut suchen."
        >
          <af-frame slot="object" state="empty" .scale=${REAL_SCALE}></af-frame>
          <af-button variant="primary">Erneut suchen</af-button>
          <af-button slot="after" variant="quiet">Hilfe öffnen</af-button>
        </af-empty>
        <p class="cap">Leerer Zustand: Abschnitt</p>
        <af-empty tier="section" headline="Noch kein Verlauf"><af-button variant="quiet">Aktualisieren</af-button></af-empty>
        <p class="cap">Hinweis (notice) in vier Tönen und als Ablehnung</p>
        <af-notice tone="danger" rule text="Die Datei ist zu groß." detail="Höchstens 20 MB."><af-button variant="quiet">Andere wählen</af-button></af-notice>
        <af-notice tone="warning" text="Der Rahmen ist gerade offline."></af-notice>
        <af-notice tone="neutral" text="Es gibt nichts zu tun." detail="Alles ist aktuell."></af-notice>
        <af-notice tone="ok" text="Gespeichert."></af-notice>
        <p class="cap">Ladezustand mit Linie</p>
        <af-progress-line text="Rahmen werden geladen"></af-progress-line>
        <p class="cap">Platzhalter beim Laden</p>
        <af-skeleton style="--af-skeleton-w:var(--af-popover-min);--af-skeleton-h:var(--af-icon-size)"></af-skeleton>
      </section>
      <section>
        <h2>Rahmen</h2>
        <div class="wall">${frames.map((f) => html`<af-frame-unit device-id=${f.info.device_id}></af-frame-unit>`)}</div>
      </section>
      <section>
        <h2>Echte Rahmen, ein Maßstab</h2>
        <div class="real">
          ${REAL_FRAMES.map(
            ([gen, size, color]) =>
              html`<figure>
                <af-frame
                  gen=${gen}
                  size=${size}
                  color=${color}
                  orientation="landscape"
                  .scale=${REAL_SCALE}
                  src=${sample?.current_url ?? ""}
                  avg-color=${sample?.avg_color ?? ""}
                  alt=""
                  .sweep=${false}
                ></af-frame>
                <figcaption class="cap">Gen ${gen}, ${sizeLabel(size)}, ${t(`frames.color.${color}`)}</figcaption>
              </figure>`,
          )}
        </div>
      </section>
      <section>
        <h2>Lieferphasen</h2>
        ${s.state.deliveries.map((d) => html`<af-delivery-progress .delivery=${d} style="margin-bottom:var(--af-space-3)"></af-delivery-progress>`)}
      </section>`;
  }

  /** Every control in rest, hover, pressed, focus, selected, disabled and loading side by side. */
  private renderStates(): TemplateResult {
    const store = this.store.value.state;
    const frame = store.frames[0]?.info.device_id ?? "";
    const picture = store.frames.find((f) => f.current_url);
    const look = picture && frameLook(picture.info);
    /** A button cell: buttons have no selected state; loading shows the spinner and the progressive label. */
    const button =
      (variant: string, label: string, busy: string, icon = "") =>
      (f: Force) =>
        f === "selected"
          ? null
          : html`<af-button
              variant=${variant}
              icon=${icon}
              data-force=${forced(f)}
              data-force-target="button"
              ?disabled=${f === "disabled"}
              ?loading=${f === "loading"}
              loading-label=${busy}
              disabled-reason="Erst ein Bild wählen"
              >${label}</af-button
            >`;
    const rows: { name: string; loads?: boolean; cell: (f: Force) => TemplateResult | null }[] = [
      { name: "Primär", loads: true, cell: button("primary", "Bild wählen", "Wählt …") },
      { name: "Sekundär", loads: true, cell: button("secondary", "Hochladen", "Lädt hoch …") },
      { name: "Leise", loads: true, cell: button("quiet", "Speichern", "Speichert …", "save") },
      { name: "Löschen", loads: true, cell: button("destructive", "Endgültig löschen", "Löscht …") },
      { name: "Löschen leise", loads: true, cell: button("destructive-quiet", "Papierkorb leeren", "Leert …", "trash") },
      {
        name: "Senden",
        loads: true,
        cell: (f) =>
          f === "selected"
            ? null
            : html`<af-send-button
                .targets=${SEND_ONE}
                data-force=${forced(f)}
                data-force-target="button"
                ?disabled=${f === "disabled"}
                ?busy=${f === "loading"}
                disabled-reason="Erst ein Bild wählen"
              ></af-send-button>`,
      },
      {
        name: "Symbol",
        cell: (f) =>
          html`<af-icon-button icon="edit" label="Bearbeiten" toggle ?pressed=${f === "selected"} data-force=${forced(f)} data-force-target="button" ?disabled=${f === "disabled"}></af-icon-button>`,
      },
      {
        name: "Seite",
        cell: (f) =>
          f === "disabled" ? null : html`<af-icon-button icon="settings" label="Einstellungen" ?current=${f === "selected"} data-force=${forced(f)} data-force-target="button"></af-icon-button>`,
      },
      ...switchStateRows,
      {
        name: "Segmente",
        cell: (f) =>
          f === "disabled"
            ? null
            : html`<af-segmented
                label="Modus"
                .options=${[
                  { id: "a", label: "Kachel" },
                  { id: "b", label: "Liste" },
                ]}
                value=${f === "selected" ? "b" : "a"}
                data-force=${forced(f)}
                data-force-target="button:nth-of-type(2)"
              ></af-segmented>`,
      },
      {
        name: "Register",
        cell: (f) =>
          f === "disabled"
            ? null
            : html`<af-filter-register
                label="Zeigen"
                .options=${[
                  { id: "all", label: "Alle" },
                  { id: "fav", label: "Favoriten" },
                ]}
                value=${f === "selected" ? "fav" : "all"}
                data-force=${forced(f)}
                data-force-target="button:nth-of-type(2)"
              ></af-filter-register>`,
      },
      {
        name: "Navigation",
        cell: (f) =>
          f === "disabled"
            ? null
            : html`<af-segmented-nav
                class="nav"
                label="Bereiche"
                .items=${[
                  { id: "a", label: "Wand", href: "#a" },
                  { id: "b", label: "Rahmen", href: "#b" },
                ]}
                current=${f === "selected" ? "b" : "a"}
                data-force=${forced(f)}
                data-force-target="a:nth-of-type(2)"
              ></af-segmented-nav>`,
      },
      {
        name: "Orte",
        cell: (f) =>
          f === "disabled"
            ? null
            : html`<af-wall-tabs
                class="tabs"
                label="Orte"
                .tabs=${[
                  { id: "a", label: "Büro", count: 3 },
                  { id: "b", label: "Flur", count: 2 },
                ]}
                value=${f === "selected" ? "b" : "a"}
                data-force=${forced(f)}
                data-force-target=".tab:nth-of-type(2)"
              ></af-wall-tabs>`,
      },
      {
        name: "Leiste unten",
        cell: (f) =>
          f === "disabled"
            ? null
            : html`<af-bottom-nav
                class="bottom"
                label="Bereiche"
                .items=${SECTIONS.map((x) => ({ id: x.id, icon: x.icon, label: t(x.labelKey), href: `#${x.id}` }))}
                current=${f === "selected" ? "frames" : "wall"}
                data-force=${forced(f)}
                data-force-target="a:nth-of-type(2)"
              ></af-bottom-nav>`,
      },
      {
        name: "Regler",
        cell: (f) => (f === "selected" ? null : html`<af-slider class="slider" label="Rand" value="40" data-force=${forced(f)} data-force-target="input" ?disabled=${f === "disabled"}></af-slider>`),
      },
      {
        name: "Feld",
        cell: (f) =>
          f === "selected" || f === "pressed" ? null : html`<af-field label="Name" placeholder="Wohnzimmer" data-force=${forced(f)} data-force-target=".box" ?disabled=${f === "disabled"}></af-field>`,
      },
      {
        name: "Bild",
        cell: (f) =>
          f === "disabled" || !picture ? null : html`<af-thumb .image=${pictureOf(picture)} label="Bild" selectable ratio="3/4" ?selected=${f === "selected"} data-lab-force=${forced(f)}></af-thumb>`,
      },
      {
        name: "Rahmen allein",
        cell: (f) =>
          f === "hover" || f === "pressed" || f === "disabled" || !picture || !look
            ? null
            : html`<div class="framed">
                <af-frame
                  gen=${look.gen}
                  size=${look.size}
                  color=${look.color}
                  orientation=${look.orientation}
                  interactive
                  ?selected=${f === "selected"}
                  src=${picture.current_url ?? ""}
                  avg-color=${picture.avg_color ?? ""}
                  alt=""
                  data-force=${forced(f)}
                  data-force-target=".frame"
                ></af-frame>
              </div>`,
      },
      {
        name: "Rahmen",
        cell: (f) =>
          f === "selected" || f === "disabled" || !frame
            ? null
            : html`<div class="unit">
                <af-frame-unit device-id=${frame} data-force=${forced(f)} data-force-target=${f === "focus" ? ".hang" : ".unit"}></af-frame-unit>
              </div>`,
      },
    ];
    return html`<section id="states">
      <h2>Zustände</h2>
      <p class="rule">
        Ein System für alle Bedienelemente: nichts wird hinter ein Element gemalt. Hover und Gedrückt ändern Schrift, Rand oder Markierung, ein Ring zeigt den Fokus, Tinte oder Rot mit Fettschrift und
        gefülltem Symbol zeigt Gewählt. Am Bild bleiben Auswahl und Fokus neutral. Gesperrte Knöpfe sind grau und gedimmt, ladende behalten ihre Farbe und zeigen den Kreisel. Übergänge 120 ms, nur
        Deckkraft, Bewegung und Farbe, ohne Layoutsprung.
      </p>
      <div class="states">
        ${rows.map(
          (r) =>
            html`<div>
              <h3>${r.name}</h3>
              <div class="cells">
                ${FORCES.map((f) => {
                  const cell = f.id === "loading" && !r.loads ? null : r.cell(f.id);
                  return html`<figure>
                    <figcaption>${f.label}</figcaption>
                    ${cell ?? html`<span class="none">entfällt</span>`}
                  </figure>`;
                })}
              </div>
            </div>`,
        )}
      </div>
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-kit-view": AfKitView;
  }
}
