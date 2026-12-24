import { css, html, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { t } from "../i18n";
import { NAV_ORDER, SECTIONS } from "../nav";
import { AfElement, baseStyles } from "../styles/base";
import { caps, keycapStyles, keyOs, type KeyId, type KeyOs } from "./keycaps";
import "./af-sheet";

interface Row {
  label: string;
  keys: KeyId[];
}

/** The pages with a search that listens for `/`. */
const SEARCH_PAGES: readonly string[] = ["wall", "library", "activity"];

/**
 * Whether the page on screen has a search that `/` can reach now. The section alone does not say: an empty activity log
 * renders no field, a wall without frames or in editing has no usable tray.
 */
export function pageHasSearch(page: Element | null | undefined): boolean {
  const found = page?.shadowRoot?.querySelector("af-field.search, af-wall-picker.tray");
  return !!found && !found.closest("[hidden], [inert]");
}

/** The shortcuts of the shell, grouped by task (the same grammar as the Bildstudio's list). */
export function shortcutGroups(section = "wall", isAdmin = true, hasSearch = true, hasPlaces = true): { title: string; rows: Row[] }[] {
  // only what acts here and for this user: any other row would promise something that does nothing
  const pageRows: Row[] = hasSearch && SEARCH_PAGES.includes(section) ? [{ label: t("shortcuts.search"), keys: ["/"] }] : [];
  // editing and presenting both need a wall to act on
  if (section === "wall" && hasPlaces) {
    if (isAdmin) pageRows.push({ label: t("shortcuts.edit"), keys: ["E"] });
    pageRows.push({ label: t("shortcuts.present"), keys: ["F"] });
  }
  const general: Row[] = [
    { label: t("shortcuts.help"), keys: ["?"] },
    { label: t("shortcuts.close"), keys: ["esc"] },
  ];
  if (isAdmin) general.push({ label: t("shortcuts.upload"), keys: ["U"] });
  return [
    { title: t("shortcuts.groupGeneral"), rows: general },
    { title: t("shortcuts.groupSections"), rows: SECTIONS.map((s, i) => ({ label: t(s.labelKey), keys: [String(i + 1)] })) },
    { title: t("shortcuts.groupPage"), rows: pageRows },
  ].filter((g) => g.rows.length);
}

/** The page the panel shows, read from the address; the wall when the address names none. */
function currentSection(): string {
  return location.pathname.split("/").find((seg) => (NAV_ORDER as readonly string[]).includes(seg)) ?? "wall";
}

/** The `?` overlay listing the keyboard shortcuts (desktop only). */
@customElement("af-dialog-shortcuts")
export class AfDialogShortcuts extends AfElement {
  static override styles = [
    baseStyles,
    keycapStyles,
    css`
      /* groups flow into columns and never split; labels left, caps right, like menu shortcuts */
      /* the framed body has no inset of its own: the groups line up with the title */
      .groups {
        /* as many columns as groups: a page without keys of its own leaves no empty third */
        columns: var(--_groups, 3) var(--af-popover-min);
        column-gap: var(--af-space-8);
        padding: var(--af-space-2) var(--af-sheet-inset) 0;
      }
      section {
        break-inside: avoid;
        padding-bottom: var(--af-space-5);
      }
      h3 {
        margin: 0 0 var(--af-space-1);
        padding-bottom: var(--af-space-2);
        border-bottom: var(--af-border);
        font: var(--af-type-ui-strong);
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      /* caps sit on the first line of their label, so a wrapped label never leaves them floating */
      li {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--af-space-3);
        min-height: var(--af-control-h);
        padding: var(--af-space-1) var(--af-space-2);
        margin: 0 calc(-1 * var(--af-space-2));
        border-radius: var(--af-radius-sm);
        font: var(--af-type-body);
      }
      li:hover {
        background: var(--af-hover);
      }
      .kc-closehint {
        justify-content: flex-end;
      }
    `,
  ];

  @property({ type: Boolean }) open = false;
  /** The page the keys act on; read from the address when empty. */
  @property() section = "";
  /** Upload and wall editing are for admins only. */
  @property({ attribute: false }) isAdmin = true;
  /** What the page offers right now (see pageHasSearch), and whether there is a wall at all. */
  @property({ attribute: false }) hasSearch = true;
  @property({ attribute: false }) hasPlaces = true;
  /** Keycap grammar; the platform's by default. */
  @property({ attribute: false }) os: KeyOs = keyOs();

  private combo(ids: KeyId[]): TemplateResult {
    return html`<span class="kc-combo">${caps(ids, this.os).map((c) => html`<kbd class="kc ${c.word ? "kc-word" : ""}" aria-label=${c.aria || c.text}>${c.text}</kbd>`)}</span>`;
  }

  override render(): TemplateResult {
    const groups = shortcutGroups(this.section || currentSection(), this.isAdmin, this.hasSearch, this.hasPlaces);
    // the list is read, not operated: focus starts on the title (no ring), never on the close button
    return html`<af-dialog size="lg" focus-title heading=${t("shortcuts.title")} ?open=${this.open}>
      <div class="groups" style=${`--_groups:${groups.length}`}>
        ${groups.map(
          (g) =>
            html`<section aria-label=${g.title}>
              <h3>${g.title}</h3>
              <ul>
                ${g.rows.map((r) => html`<li><span>${r.label}</span>${this.combo(r.keys)}</li>`)}
              </ul>
            </section>`,
        )}
      </div>
      <p class="kc-closehint" slot="footer" aria-hidden="true">${t("shortcuts.closeHint")} ${this.combo(["esc"])} ${t("shortcuts.or")} ${this.combo(["?"])}</p>
    </af-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-dialog-shortcuts": AfDialogShortcuts;
  }
}
