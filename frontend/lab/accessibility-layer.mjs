/**
 * Runs in the page: does a layer (an open popover or dialog, a fixed or sticky bar) cover the control at `path` (its
 * selectors from the document inwards, one per shadow root) or the 24 px around it? Two controls of the page itself that
 * lie on each other are no layer and stay a finding.
 */
export function underLayer(path) {
  let root = document;
  let el = null;
  for (const selector of path) {
    el = root?.querySelector(selector) ?? null;
    root = el?.shadowRoot ?? null;
  }
  if (!el) return false;
  const up = (n) => n.assignedSlot ?? n.parentElement ?? n.getRootNode().host ?? null;
  const own = new Set();
  for (let n = el; n; n = up(n)) own.add(n);
  const isLayer = (n) => n.matches(":popover-open, :modal") || ["fixed", "sticky"].includes(getComputedStyle(n).position);
  const hitAt = (x, y) => {
    let hit = document.elementFromPoint(x, y);
    while (hit?.shadowRoot) {
      const inner = hit.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    return hit;
  };
  const r = el.getBoundingClientRect();
  const near = 12;
  const steps = [0, 0.25, 0.5, 0.75, 1];
  for (const fx of steps)
    for (const fy of steps) {
      const x = r.left - near + fx * (r.width + 2 * near);
      const y = r.top - near + fy * (r.height + 2 * near);
      // a layer the control itself stands in covers nothing of it
      for (let n = hitAt(x, y); n && !own.has(n); n = up(n)) if (isLayer(n)) return true;
    }
  return false;
}
