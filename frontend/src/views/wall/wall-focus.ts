/** Where the keyboard focus goes when the control that had it goes away with a change on the wall. */
import type { ReactiveElement } from "lit";
import { deepActiveElement, deepFocusables, showsFocusRing } from "../../styles/focus";

type Pick = () => Element | null | undefined | Promise<Element | null | undefined>;

const lost = (el: HTMLElement | null): boolean => !el || el === document.body || !el.isConnected || (el as HTMLButtonElement).disabled === true;

/**
 * Call before a change that takes the focused control away, call the result after it: once `host` has rendered,
 * focus goes to what `pick` finds, unless it still stands on a working control (`always` moves it all the same).
 * Only for a focus that drew its ring: a pointer needs no way back, and a field would raise the keyboard of a phone.
 */
export function keepFocus(host: ReactiveElement): (pick: Pick, always?: boolean) => Promise<void> {
  const ring = showsFocusRing(deepActiveElement());
  return async (pick, always = false) => {
    if (!ring) return;
    while (!(await host.updateComplete));
    const target = await pick();
    if (!target) return;
    await (target as Partial<ReactiveElement>).updateComplete;
    if (!always && !lost(deepActiveElement())) return;
    // a field focuses its input itself, its first control would be the stepper's minus
    const inner = target.localName === "af-field" ? undefined : deepFocusables(target.shadowRoot ?? target)[0];
    (inner ?? (target as HTMLElement)).focus({ preventScroll: true });
  };
}

/** The tab of the wall on stage. */
export async function shownTab(root: ParentNode): Promise<Element | null> {
  const tabs = root.querySelector<ReactiveElement>("af-wall-tabs");
  await tabs?.updateComplete;
  const nav = tabs?.shadowRoot?.querySelector<ReactiveElement>("af-segmented-nav");
  await nav?.updateComplete;
  return nav?.shadowRoot?.querySelector('[role="tab"][aria-selected="true"]') ?? null;
}

/**
 * A closing sheet or dialog hands the focus back once it has slid out: wait for that, so what follows has the last word.
 * shortcut: it polls for the panel and gives up after 2 s, when af-sheet says that it has closed
 */
export async function sheetGone(sheet: Element | null | undefined): Promise<void> {
  for (let i = 0; i < 125 && sheet?.shadowRoot?.querySelector(".panel"); i++) await new Promise((ok) => setTimeout(ok, 16));
}
