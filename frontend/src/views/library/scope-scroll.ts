/**
 * Scroll position for a scope that comes back: where it was, but never inside the page header
 * (a half cut title), which snaps to the top.
 */
export function clampScopeScroll(saved: number, headerEnd: number): number {
  const top = Math.max(0, Math.round(saved));
  return top > 0 && top < headerEnd ? 0 : top;
}

/** The element that scrolls the panel content: the nearest ancestor with vertical overflow, across shadow roots. */
export function findScroller(el: Element): HTMLElement | null {
  let node: Node | null = el;
  while (node) {
    const parent: Node | null = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
    const next: Node | null = parent instanceof ShadowRoot ? parent.host : parent;
    if (next instanceof HTMLElement) {
      const oy = getComputedStyle(next).overflowY;
      if (oy === "auto" || oy === "scroll") return next;
    }
    node = next;
  }
  return null;
}
