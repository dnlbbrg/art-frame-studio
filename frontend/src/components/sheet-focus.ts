import { deepFocusables } from "../styles/focus";

/** True when `node` sits inside `host`, across shadow roots and slots. */
export function within(host: Element, node: Node | null): boolean {
  for (let n: Node | null = node; n; n = (n as Element).assignedSlot ?? n.parentNode ?? (n as ShadowRoot).host ?? null) {
    if (n === host) return true;
  }
  return false;
}

/**
 * Where focus goes back when a sheet closes: the opener, or, when the opener is gone (a menu item, a
 * hover action), the first control that is still there in the opener's own component (the menu's
 * trigger, the tile). `path` holds the opener's ancestors as they were when the sheet opened.
 */
export function returnTarget(opener: HTMLElement | null, path: readonly ParentNode[]): HTMLElement | null {
  if (!opener || opener.isConnected) return opener;
  for (const node of path) {
    if (!(node as Node).isConnected) continue;
    const first = deepFocusables(node)[0];
    if (first) return first;
    // never search past the component that still holds the opener's place: a control elsewhere is no way back
    if (node instanceof ShadowRoot) break;
  }
  return null;
}

/** The ancestors of `el` across shadow roots, nearest first (the panel's own root ends the list). */
export function ancestors(el: Element | null): ParentNode[] {
  const out: ParentNode[] = [];
  for (let n: Node | null = el?.parentNode ?? null; n; n = n instanceof ShadowRoot ? n.host : n.parentNode) {
    out.push(n as ParentNode);
    if (n instanceof ShadowRoot && !(n.host.getRootNode() instanceof ShadowRoot)) break;
  }
  return out;
}

/**
 * Sends `name` to whoever listens above `from`. A removed element reaches nobody any more: then it goes out
 * from the nearest of its former ancestors (`path`, as they were) that is still in the document.
 */
export function report(from: Element, path: readonly ParentNode[], name: string, detail: number): void {
  const at = from.isConnected ? from : (path.find((n) => (n as Node).isConnected) ?? from);
  at.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
}

/**
 * Resolves once the newest animation of `el` runs on screen: its start waits for the compositor
 * (`ready`, later than the next frame on a busy device), then one more frame is drawn with it.
 */
export async function onScreen(el: Element): Promise<void> {
  const anim = typeof el.getAnimations === "function" ? el.getAnimations().at(-1) : undefined;
  await anim?.ready.catch(() => undefined);
  const frame = (ok: () => void): unknown => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(() => ok()) : setTimeout(ok, 16));
  await new Promise<void>((ok) => frame(() => frame(ok)));
}

/** The main pointer is a finger (phones and tablets): a focused text field would open the keyboard. */
export function touchFirst(): boolean {
  return typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
}

/** Focus on `el` opens the on-screen keyboard: a text input, a text area or editable text. */
export function raisesKeyboard(el: HTMLElement): boolean {
  if (el instanceof HTMLTextAreaElement || el.isContentEditable) return true;
  if (!(el instanceof HTMLInputElement)) return false;
  return !["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"].includes(el.type);
}
