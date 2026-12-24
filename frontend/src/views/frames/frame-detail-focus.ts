/** Where the focus of the frame page goes when what held it is rebuilt or removed. */
import { deepActiveElement, focusQuietly, showsFocusRing } from "../../styles/focus";

/** The control a person focuses: the button or link inside an `af-button` or `af-icon-button`. */
const control = (el: Element): HTMLElement => el.shadowRoot?.querySelector<HTMLElement>("button, a") ?? (el as HTMLElement);

/** A sheet or dialog below `el` is still drawn, its way out included. */
const showing = (el: Element): boolean =>
  [...(el.shadowRoot?.querySelectorAll("*") ?? [])].some((c) => ((c.localName === "af-sheet" || c.localName === "af-dialog") && !!c.shadowRoot?.querySelector(".layer")) || showing(c));

/** About two seconds of frames: far longer than any exit of a sheet. */
const TRIES = 120;

/**
 * A docked sheet narrows the page into its other layout, so the button that opened it is rebuilt and the sheet's own
 * way back ends on the page's first link. Once the sheet is gone, the focus goes to the new copy of that button.
 */
export class SheetReturn {
  private find: (() => Element | null | undefined) | null = null;
  private ring = false;
  private run = 0;

  constructor(private readonly root: () => ParentNode) {}

  remember(find: () => Element | null | undefined): void {
    this.find = find;
    this.ring = showsFocusRing(deepActiveElement());
    this.run++;
  }

  async restore(sheetHost: Element): Promise<void> {
    const run = ++this.run;
    for (let i = 0; i < TRIES; i++) {
      await new Promise((ok) => requestAnimationFrame(() => setTimeout(ok)));
      if (run !== this.run || !sheetHost.isConnected) return;
      if (showing(sheetHost)) continue;
      const target = this.find?.();
      if (!target) continue;
      const active = deepActiveElement();
      // only a lost focus moves: the body, or the way back the sheet fell to
      const lost = !active || active === document.body || (active.getRootNode() === this.root() && !!active.closest(".nav-row"));
      if (!lost) return;
      if (this.ring) control(target).focus({ preventScroll: true });
      else focusQuietly(control(target));
      return;
    }
  }
}

type Ticket = Element & { delivery?: { id: string }; updateComplete?: Promise<unknown> };

/**
 * A notice that goes with its own button ("Jetzt fortsetzen"), or a job ticket that loses the focused one ("Abbrechen"),
 * hands the focus to the next notice, else to the control bar.
 */
export class NoticeFocus {
  private held: Ticket | null = null;
  private job: string | undefined;
  private ring = false;

  constructor(private readonly root: () => ParentNode) {}

  /** Before a render: which notice or ticket has the focus. */
  note(): void {
    this.held = (this.root() as Partial<ShadowRoot>).activeElement?.closest(".notices :is(af-notice, af-ticket)") ?? null;
    this.job = this.held?.delivery?.id;
    this.ring = !!this.held && showsFocusRing(deepActiveElement());
  }

  /** After the render: the focused control is gone, or its ticket now shows another job. */
  keep(): void {
    const { held, job } = this;
    if (!held) return;
    if (!held.isConnected) this.move();
    // a ticket renders after the page: only then is it known whether its button is still there
    else if (held.localName === "af-ticket") {
      void held.updateComplete?.then(() => {
        if (held.delivery?.id !== job || !held.shadowRoot?.activeElement) this.move();
      });
    }
  }

  private move(): void {
    this.held = null;
    const next = this.root().querySelector(".notices af-notice af-button") ?? this.root().querySelector(".control :is(af-button, af-icon-button):not([disabled])");
    if (!next) return;
    // a keyboard goes where the focus goes, so the page follows it: the next Enter must not press a button nobody sees
    if (this.ring) control(next).focus();
    else focusQuietly(control(next));
  }
}
