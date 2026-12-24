import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { customElement } from "../../define";
import type { FrameEntry, Place, SleepEntityIds, SleepPlan } from "../../api/contract";
import "../../components/af-button";
import "../../components/af-disclosure";
import "../../components/af-help";
import "../../components/af-icon-button";
import "../../components/af-progress-line";
import "../../components/af-sheet";
import { t } from "../../i18n";
import { AfElement, baseStyles, emit } from "../../styles/base";
import { planName, type Names } from "./sleep-logic";
import "./strings";

const YAML = `triggers:
  - trigger: state
    entity_id: zone.home
    to: "0"
    for: "00:30:00"
    id: leer
  - trigger: state
    entity_id: zone.home
    from: "0"
    not_to: ["unknown", "unavailable"]
    id: da
actions:
  - action: "{{ 'switch.turn_on' if trigger.id == 'leer' else 'switch.turn_off' }}"
    target:
      entity_id: {home}`;

interface IdRow {
  id: string;
  meta: string;
}

/**
 * The automation sheet (ruhezeiten v2 4.3): the switches and the sensor Home Assistant gets, the two services and
 * one example. The entity ids come from Home Assistant's registry, never from a name. Ids break after a dot or an
 * underscore, anywhere only when one part is still too long.
 */
@customElement("af-sleep-automation")
export class AfSleepAutomation extends AfElement {
  static override styles = [
    baseStyles,
    css`
      .form {
        display: flex;
        flex-direction: column;
        gap: var(--af-space-5);
      }
      h3 {
        margin: 0 0 var(--af-space-2);
        font: var(--af-type-ui-strong);
      }
      p {
        margin: 0;
        font: var(--af-type-meta);
        color: var(--af-text-2);
      }
      ul {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--af-space-2);
        padding: var(--af-space-2) 0;
        border-bottom: var(--af-border);
      }
      code {
        font: var(--af-type-code);
        color: var(--af-text);
        overflow-wrap: anywhere;
      }
      .id {
        min-width: 0;
      }
      .example {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--af-space-2);
      }
      pre {
        margin: 0;
        padding: var(--af-space-3) 0;
        border-top: var(--af-border);
        border-bottom: var(--af-border);
        font: var(--af-type-code);
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
    `,
  ];

  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) frames: FrameEntry[] = [];
  @property({ attribute: false }) plans: SleepPlan[] = [];
  @property({ attribute: false }) places: Place[] = [];
  @property({ attribute: false }) names!: Names;
  @property({ attribute: false }) copy!: (text: string) => void;
  /** Reads the entity ids Home Assistant registered (they follow the server's language, not the panel's). */
  @property({ attribute: false }) load!: () => Promise<SleepEntityIds>;
  @state() private ids: SleepEntityIds | null = null;
  @state() private idsFailed = false;

  private asked = 0;

  /** Ask the registry once per opening: a plan made a moment ago has its switch by then. */
  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("open") || !this.open) return;
    this.ids = null;
    this.idsFailed = false;
    void this.fetchIds(++this.asked);
  }

  private async fetchIds(ask: number): Promise<void> {
    try {
      const ids = await this.load();
      if (ask === this.asked) this.ids = ids;
    } catch {
      if (ask === this.asked) this.idsFailed = true;
    }
  }

  private rows(ids: SleepEntityIds): IdRow[] {
    const first = this.frames[0]?.info.device_id;
    const frame = first ? ids.frames[first] : undefined;
    const rows: (IdRow | null)[] = [
      ids.home ? { id: ids.home, meta: t("sched.sleep.autoHome") } : null,
      ...this.plans.map((p) => (ids.plans[p.id] ? { id: ids.plans[p.id]!, meta: t("sched.sleep.autoPlan", { name: planName(p, this.names, this.places) }) } : null)),
      frame?.sleep ? { id: frame.sleep, meta: t("sched.sleep.autoFrame") } : null,
      frame?.asleep ? { id: frame.asleep, meta: t("sched.sleep.autoSensor") } : null,
    ];
    return rows.filter((r): r is IdRow => r !== null);
  }

  private renderRows(rows: IdRow[]): TemplateResult {
    return html`<ul>
      ${rows.map(
        (r) =>
          html`<li>
            <div class="id">
              <code>${r.id.split(/(?<=[._])/).map((part, i) => html`${i ? html`<wbr />` : nothing}${part}`)}</code>
              <p>${r.meta}</p>
            </div>
            <af-icon-button icon="copy" size="sm" label=${t("sched.sleep.copyId", { id: r.id })} @click=${() => this.copy(r.id)}></af-icon-button>
          </li>`,
      )}
    </ul>`;
  }

  override render(): TemplateResult {
    const entities = this.ids ? this.rows(this.ids) : [];
    const home = this.ids?.home ?? null;
    const services: IdRow[] = [
      { id: "artframe_studio.sleep", meta: t("sched.sleep.autoSleep") },
      { id: "artframe_studio.wake", meta: t("sched.sleep.autoWake") },
    ];
    return html`<af-sheet ?open=${this.open} heading=${t("sched.sleep.autoTitle")} @af-close=${() => emit(this, "af-close")}>
      <af-help slot="header-actions" topic="help.automation.sleep" about=${t("sched.sleep.autoTitle")}></af-help>
      <div class="form">
        <p>${t("sched.sleep.autoIntro")}</p>
        <section>
          <h3>${t("sched.sleep.entities")}</h3>
          ${
            entities.length
              ? this.renderRows(entities)
              : this.ids || this.idsFailed
                ? html`<p>${t("sched.sleep.idsMissing")}</p>`
                : html`<af-progress-line text=${t("sched.sleep.idsLoading")}></af-progress-line>`
          }
        </section>
        <section>
          <h3>${t("sched.sleep.services")}</h3>
          ${this.renderRows(services)}
        </section>
        ${
          home
            ? html`<section class="example">
                <h3>${t("sched.sleep.autoExample")}</h3>
                <af-button @click=${() => this.copy(YAML.replace("{home}", home))}>${t("sched.sleep.copyExample")}</af-button>
                <af-disclosure variant="inline" heading=${t("sched.sleep.yamlShow")}><pre>${YAML.replace("{home}", home)}</pre></af-disclosure>
              </section>`
            : nothing
        }
      </div>
    </af-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-sleep-automation": AfSleepAutomation;
  }
}
