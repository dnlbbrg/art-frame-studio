import type { Placement } from "@floating-ui/dom";
import { html, nothing, type TemplateResult } from "lit";
import { property, query, state } from "lit/decorators.js";
import { customElement } from "../define";
import { SizeController } from "../data/layout";
import { t } from "../i18n";
import { AfElement, baseStyles, emit } from "../styles/base";
import { deepFocusables } from "../styles/focus";
import { DUR } from "../styles/motion";
import { menuStyles } from "./af-menu-styles";
import { GrownPanel } from "./grown-panel";
import { hold } from "./hold";
import "./af-icon";
import "./af-sheet";

export interface MenuItem {
  id: string;
  label: string;
  icon?: string;
  shortcut?: string;
  /** A choice: `menuitemradio`, chosen when true (600, ink and a trailing check). */
  checked?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  /** The reason under the label, in the second grey; a disabled item keeps it readable (only its icon and label dim). */
  hint?: string;
  /** A final action: held instead of clicked, `long` when nothing brings the thing back. Its `hint` says what goes. */
  hold?: "short" | "long";
  /** What a held item is about (an id): a hold that began for something else ends. */
  about?: string;
  /** A non interactive group heading row ("Format", "Sortierung"); only `label` is used. */
  heading?: boolean;
}

/**
 * Menu: a popover anchored to the trigger in the `trigger` slot, items 36 px
 * (44 on narrow, where it opens as a bottom sheet). Arrows, Home/End, typeahead, Enter, Esc.
 * Destructive items sit at the bottom after a divider. Emits `af-select` with `{ id }`. Hover and press lay the
 * neutral state layer over an item; a choice rests in the second grey, the chosen one is
 * ink at 600 with a trailing check, an action is plain with its icon. An item with `hold` is held to confirm. A `heading` item is a group title.
 */
@customElement("af-menu")
export class AfMenu extends AfElement {
  static override styles = [baseStyles, menuStyles];

  @property({ attribute: false }) items: MenuItem[] = [];
  @property() label = "";
  /** Where the popover opens next to its trigger (floating-ui placement); it flips when there is no room. */
  @property() placement: Placement = "bottom-start";
  /** Anchor the popover to the closest ancestor matching this selector instead of the trigger. */
  @property() anchor = "";
  /** Gap in px between the anchor and the popover. */
  @property({ type: Number }) distance = 8;
  @state() private open = false;
  @query(".pop") private pop?: HTMLElement;
  /** Set while the menu is open at a point (a context menu): where it sits and where focus goes back to. */
  private point?: { x: number; y: number; back?: HTMLElement };
  private typed = "";
  private typedTimer = 0;
  private readonly size = new SizeController(this);
  /** The held item that was only tapped: its second line says how it works. */
  @state() private tapped: string | null = null;
  private readonly grown = new GrownPanel(this, {
    panel: () => this.pop,
    from: () => this.origin(),
    placement: () => (this.point ? "bottom-start" : this.placement),
    distance: () => (this.point ? 0 : this.distance),
  });

  private get trigger(): HTMLElement | null {
    return this.querySelector<HTMLElement>('[slot="trigger"]');
  }

  private toggle = (): void => {
    if (this.open) return this.close();
    // the point is kept while a context menu shrinks back into it; from here on the trigger is the origin
    this.point = undefined;
    void this.show();
  };

  /** Open as a context menu at a viewport point (no trigger); `back` gets focus again when it closes. */
  openAt(x: number, y: number, back?: HTMLElement): void {
    this.close(false);
    this.point = { x, y, back };
    void this.show();
  }

  /** What the menu grows out of: a point (its zero size box), the named ancestor or the trigger. */
  private origin(): Element | { getBoundingClientRect: () => DOMRect } | null {
    const at = this.point;
    if (at) return { getBoundingClientRect: () => new DOMRect(at.x, at.y, 0, 0) };
    return (this.anchor && this.closest<HTMLElement>(this.anchor)) || this.trigger;
  }

  private async show(): Promise<void> {
    this.tapped = null;
    this.open = true;
    this.trigger?.setAttribute("aria-expanded", "true");
    if (this.point) window.addEventListener("scroll", this.onScroll, true);
    window.addEventListener("pointerdown", this.outside, true);
    await this.updateComplete;
    this.focusItem(0);
  }

  close(returnFocus = true): void {
    if (!this.open) return;
    this.unlisten();
    this.open = false;
    this.trigger?.setAttribute("aria-expanded", "false");
    // the trigger is a component host (af-icon-button): focus the control inside it, else focus is lost
    // and a sheet opened from an item has nothing to return to
    const trigger = this.point ? this.point.back : this.trigger;
    if (returnFocus && trigger) (deepFocusables(trigger.shadowRoot ?? trigger)[0] ?? trigger).focus();
  }

  private unlisten(): void {
    window.removeEventListener("scroll", this.onScroll, true);
    window.removeEventListener("pointerdown", this.outside, true);
  }

  private onScroll = (e: Event): void => {
    // the menu's own list may scroll; the page or the wall moving under the pointer closes it
    if (!e.composedPath().includes(this)) this.close(false);
  };

  private outside = (e: PointerEvent): void => {
    if (!e.composedPath().includes(this)) this.close(false);
  };

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("click", this.onTriggerClick);
    this.addEventListener("keydown", this.onTriggerKey);
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.close(false);
    this.removeEventListener("click", this.onTriggerClick);
    this.removeEventListener("keydown", this.onTriggerKey);
  }

  private onTriggerClick = (e: MouseEvent): void => {
    const trigger = this.trigger;
    if (trigger && e.composedPath().includes(trigger)) this.toggle();
  };

  private onTriggerKey = (e: KeyboardEvent): void => {
    const trigger = this.trigger;
    if (!trigger || !e.composedPath().includes(trigger) || this.open) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      this.point = undefined;
      void this.show();
    }
  };

  private itemEls(): HTMLButtonElement[] {
    return [...this.renderRoot.querySelectorAll<HTMLButtonElement>(".item:not([disabled])")];
  }

  private focusItem(index: number): void {
    const items = this.itemEls();
    if (!items.length) return;
    const i = (index + items.length) % items.length;
    items[i]?.focus();
  }

  private onMenuKey(e: KeyboardEvent): void {
    const items = this.itemEls();
    const current = items.indexOf(this.renderRoot.querySelector<HTMLButtonElement>(".item:focus") as HTMLButtonElement);
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        this.focusItem(current + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        this.focusItem(current - 1);
        break;
      case "Home":
        e.preventDefault();
        this.focusItem(0);
        break;
      case "End":
        e.preventDefault();
        this.focusItem(items.length - 1);
        break;
      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        this.close();
        break;
      case "Tab":
        // the popover is no modal and Tab leaves it; the sheet of a narrow menu keeps Tab inside itself
        if (this.size.value !== "narrow") this.close(false);
        break;
      default:
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
          window.clearTimeout(this.typedTimer);
          this.typed += e.key.toLowerCase();
          this.typedTimer = window.setTimeout(() => (this.typed = ""), 600);
          const hit = items.findIndex((el) => (el.textContent ?? "").trim().toLowerCase().startsWith(this.typed));
          if (hit >= 0) items[hit]?.focus();
        }
    }
  }

  private select(item: MenuItem): void {
    if (item.disabled || !this.open) return;
    this.close();
    emit(this, "af-select", { id: item.id });
  }

  /** `lead`: some item of the menu has an icon, so an item without one keeps the icon column empty and every label starts at one x. */
  private renderItem(item: MenuItem, lead: boolean): TemplateResult {
    if (item.heading) return html`<div class="heading" role="presentation">${item.label}</div>`;
    const cls = `item ${item.destructive ? "destructive" : ""} ${item.hint ? "hinted" : ""} ${item.hold ? "hold" : ""}`;
    const role = item.checked !== undefined ? "menuitemradio" : "menuitem";
    const how = item.hold && this.tapped === item.id;
    const hint = how ? t("hold.hint") : item.hint;
    // a held row has room for both of its second lines from the start, so a tap never moves it from under the pointer
    const room = item.hold && item.hint ? html`<span class="hint room" aria-hidden="true">${how ? item.hint : t("hold.hint")}</span>` : nothing;
    const content = html`${item.icon || lead ? html`<af-icon name=${item.icon ?? ""}></af-icon>` : nothing}
      <span class="label">${hint ? html`<span class="name">${item.label}</span><span class="says"><span class="hint">${hint}</span>${room}</span>` : item.label}</span>
      ${item.shortcut && this.size.value !== "narrow" ? html`<span class="shortcut">${item.shortcut}</span>` : nothing} ${item.checked ? html`<af-icon name="check"></af-icon>` : nothing}`;
    if (item.hold) return this.renderHeld(item, cls, content);
    return html`<button class=${cls} role=${role} aria-checked=${item.checked !== undefined ? String(item.checked) : nothing} ?disabled=${item.disabled} @click=${() => this.select(item)}>
      ${content}
    </button>`;
  }

  private renderHeld(item: MenuItem, cls: string, content: TemplateResult): TemplateResult {
    const press = hold({
      duration: item.hold === "long" ? DUR.holdLong : DUR.holdFill,
      fill: (el) => el.querySelector<HTMLElement>(".fill"),
      done: () => this.select(item),
      tap: () => (this.tapped = item.id),
      arm: (armed) => (this.tapped = armed ? item.id : null),
      off: item.disabled,
      about: item.about,
    });
    // Safari takes the focus away from a pressed button; let go early, the menu is still open and listens to its keys
    const stay = (e: Event): void => void (this.open && (e.currentTarget as HTMLElement).focus({ preventScroll: true }));
    return html`<button class=${cls} role="menuitem" aria-description=${t("hold.say")} ?disabled=${item.disabled} @pointerup=${stay} ${press}>
      <span class="fill" aria-hidden="true"></span>${content}
    </button>`;
  }

  private renderList(): TemplateResult {
    const normal = this.items.filter((i) => !i.destructive);
    const danger = this.items.filter((i) => i.destructive);
    const lead = this.items.some((i) => i.icon);
    return html`<div class="list" role="menu" aria-label=${this.label} @keydown=${this.onMenuKey}>
      ${normal.map((i) => this.renderItem(i, lead))}${danger.length ? html`<hr />` : nothing}${danger.map((i) => this.renderItem(i, lead))}
    </div>`;
  }

  protected override willUpdate(): void {
    this.grown.sync(this.open && this.size.value !== "narrow");
  }

  /** The host says it is open, so its owner can keep the trigger visible while the menu is. */
  protected override updated(): void {
    this.toggleAttribute("open", this.open);
  }

  override render(): TemplateResult {
    const narrow = this.size.value === "narrow";
    return html`<slot name="trigger" aria-haspopup="menu"></slot> ${this.grown.present ? html`<div class="pop" popover="manual" ?inert=${this.grown.leaving}>${this.renderList()}</div>` : nothing}
      ${
        narrow
          ? html`<af-sheet heading=${this.label} ?open=${this.open} @af-close=${() => this.close()}>
              <div class="sheet-list">${this.renderList()}</div>
            </af-sheet>`
          : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-menu": AfMenu;
  }
}
