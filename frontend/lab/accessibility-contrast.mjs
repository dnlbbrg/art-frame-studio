/**
 * Text contrast of the open page, measured instead of guessed: axe cannot tell what lies behind text on a gradient, a
 * translucent surface or a picture, so it returns "incomplete" for most of it. Here the text colour comes from the computed
 * style and the pixels behind it from a screenshot taken with every glyph made transparent (-webkit-text-fill-color), so the
 * background is exactly what the person sees. Each line of text is compared with the 5th percentile of the worst pixels
 * behind it: 4.5:1, or 3:1 for large text (24px, or 18.66px and bold). Disabled controls are exempt, as in WCAG 1.4.3.
 *
 * Text below the fold is scrolled into view first. A line whose pixels do not change when its glyphs go (covered by the dock,
 * a toast or a sheet, or clipped) is not painted, so it is left out and listed as out of reach.
 */
import { decodePng } from "./png-decode.mjs";

/** In the page: collect the lines of text that are in view and not measured yet, and hide or show every glyph. */
export const CONTRAST_HELPERS = () => {
  const up = (n) => n.assignedSlot || n.parentNode || n.host || null;
  const allRoots = () => {
    const out = [document];
    const walk = (root) => {
      for (const el of root.querySelectorAll("*"))
        if (el.shadowRoot) {
          out.push(el.shadowRoot);
          walk(el.shadowRoot);
        }
    };
    walk(document);
    return out;
  };
  const rgba = (css) => {
    const m = css.match(/rgba?\(([^)]+)\)/);
    if (m) {
      const p = m[1]
        .split(/[ ,/]+/)
        .filter(Boolean)
        .map(Number);
      return [p[0], p[1], p[2], p[3] ?? 1];
    }
    return null;
  };
  /** Whether the element or anything around it is disabled (WCAG 1.4.3 exempts inactive controls). */
  const inactive = (el) => {
    for (let n = el; n; n = up(n)) if (n instanceof Element && (n.hasAttribute("disabled") || n.getAttribute("aria-disabled") === "true" || n.matches(":disabled"))) return true;
    return false;
  };
  const opacityOf = (el) => {
    let o = 1;
    for (let n = el; n; n = up(n)) if (n instanceof Element) o *= Number(getComputedStyle(n).opacity);
    return o;
  };
  const hidden = (el) => {
    for (let n = el; n; n = up(n))
      if (n instanceof Element) {
        const cs = getComputedStyle(n);
        if (cs.display === "none" || cs.visibility === "hidden" || n.hasAttribute("inert")) return true;
      }
    return false;
  };
  const path = (el) => {
    const parts = [];
    for (let n = el; n && parts.length < 4; n = n.parentNode instanceof ShadowRoot ? n.parentNode.host : n.parentNode) {
      if (!(n instanceof Element)) break;
      parts.unshift(n.localName + (typeof n.className === "string" && n.className ? `.${n.className.split(" ")[0]}` : ""));
    }
    return parts.join(" > ");
  };
  /** The part of the window the element can show in: the viewport cut by every ancestor that clips (overflow other than visible). */
  const shown = (el) => {
    let box = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    for (let n = up(el); n; n = up(n)) {
      if (!(n instanceof Element)) continue;
      const cs = getComputedStyle(n);
      if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
      const r = n.getBoundingClientRect();
      box = {
        left: cs.overflowX === "visible" ? box.left : Math.max(box.left, r.left),
        right: cs.overflowX === "visible" ? box.right : Math.min(box.right, r.right),
        top: cs.overflowY === "visible" ? box.top : Math.max(box.top, r.top),
        bottom: cs.overflowY === "visible" ? box.bottom : Math.min(box.bottom, r.bottom),
      };
    }
    return box;
  };
  /** The open modal sheets and dialogs: while one is open the page behind it is inert and dimmed by its scrim, so only its own text is measured. */
  const modals = () => {
    const out = [];
    for (const root of allRoots()) for (const el of root.querySelectorAll("af-sheet, af-dialog")) if (el.open && el.shadowRoot?.querySelector('[aria-modal="true"]')) out.push(el);
    return out;
  };
  const inside = (el, hosts) => {
    for (let n = el; n; n = up(n)) if (hosts.includes(n)) return true;
    return false;
  };
  /** The element painted on top at a point, through every shadow root. */
  const topAt = (x, y) => {
    let el = document.elementFromPoint(x, y);
    for (let inner = el?.shadowRoot?.elementFromPoint(x, y); inner && inner !== el; inner = el.shadowRoot?.elementFromPoint(x, y)) el = inner;
    return el;
  };
  /**
   * Whether the line lies behind a layer it is no part of: an open menu, its sheet on a phone, a scrim. Such a layer dims the
   * words and the ground together, so the colour of the style sheet is not the one on screen, and nobody reads there.
   */
  const behindLayer = (el, rects) => {
    const r = rects[0];
    const hit = topAt(r.left + r.width / 2, r.top + r.height / 2);
    for (let n = hit; n; n = up(n)) if (n instanceof Element && (n.matches(":popover-open") || n.classList.contains("scrim"))) return !inside(el, [n]);
    return false;
  };
  /**
   * Whether a bar that floats over the page (the dock, a toast, a selection bar) lies on any part of the line. The line scrolls
   * clear of it, and half a word beside the bar would be compared with the bar's own pixels.
   */
  const underBar = (el, rects) => {
    for (const r of rects)
      for (const fx of [0.02, 0.25, 0.5, 0.75, 0.98])
        for (const fy of [0, 1]) {
          for (let n = topAt(r.left + r.width * fx, r.top + r.height * fy); n; n = up(n)) {
            if (!(n instanceof Element) || Number(getComputedStyle(n).zIndex) < 10 || Number.isNaN(Number(getComputedStyle(n).zIndex))) continue;
            if (!inside(el, [n])) return true;
          }
        }
    return false;
  };
  /** Fades and moves jump to their end: a line measured half way through its entrance has a colour nobody reads. */
  const settle = () => {
    for (const root of allRoots())
      for (const a of root.getAnimations?.() ?? []) {
        if (a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish();
      }
  };
  /** Every text node and field of the page with its lines, colour and size. */
  const lines = () => {
    const out = [];
    const open = modals();
    for (const root of allRoots())
      for (const el of root.querySelectorAll("*")) {
        const tag = el.localName;
        if (tag === "style" || tag === "script" || tag === "svg" || tag === "title") continue;
        const field = tag === "textarea" || (tag === "input" && /^(text|search|email|number|password|tel|url)$/.test(el.type));
        const box = el.getBoundingClientRect();
        if (box.width < 2 || box.height < 2) continue; // a visually hidden text (1px box, clipped)
        const kinds = [];
        if (field && el.value) kinds.push({ pseudo: null, text: el.value });
        else if (field && el.placeholder) kinds.push({ pseudo: "::placeholder", text: el.placeholder });
        for (const node of el.childNodes) if (node.nodeType === 3 && node.textContent.trim()) kinds.push({ node, text: node.textContent.trim() });
        for (const k of kinds) {
          let rects;
          if (k.node) {
            const range = document.createRange();
            range.selectNodeContents(k.node);
            rects = [...range.getClientRects()];
          } else {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            const pad = (s) => parseFloat(cs[`padding${s}`]) + parseFloat(cs[`border${s}Width`]);
            rects = [new DOMRect(r.left + pad("Left"), r.top + pad("Top"), r.width - pad("Left") - pad("Right"), r.height - pad("Top") - pad("Bottom"))];
          }
          rects = rects.filter((r) => r.width >= 2 && r.height >= 4);
          if (!rects.length || hidden(el) || inactive(el) || (open.length && !inside(el, open))) continue;
          // a text node in a slot takes its colour from the slot in the component's shadow tree, not from the host it sits in
          const styled = k.node?.assignedSlot ?? el;
          const cs = getComputedStyle(styled, k.pseudo);
          const fill = rgba(cs.webkitTextFillColor) ?? rgba(cs.color);
          if (!fill || fill[3] < 0.05) continue;
          const px = parseFloat(cs.fontSize);
          // a line box is taller than the ink: measure the band the letters fill, not the padding of the line
          rects = rects.map((r) => {
            const h = Math.min(r.height, px * 0.7);
            return new DOMRect(r.left, r.top + (r.height - h) / 2, r.width, h);
          });
          const bold = Number(cs.fontWeight) >= 700;
          const alpha = fill[3] * opacityOf(styled);
          if (alpha < 0.05) continue; // faded out: nothing there to read
          out.push({
            el,
            node: k.node ?? el,
            text: k.text.replace(/\s+/g, " ").slice(0, 40),
            rects,
            fg: [fill[0], fill[1], fill[2]],
            alpha,
            large: px >= 24 || (px >= 18.66 && bold),
            path: path(el),
          });
        }
      }
    return out;
  };
  const plainOf = ({ el: _el, node: _node, ...l }) => ({ ...l, rects: l.rects.map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height })) });
  /** A measured line once more, in the middle of whatever scrolls it; null when it is gone. */
  const centred = (id) => {
    const node = window.__contrastNodes[id];
    (node instanceof Element ? node : node.parentElement)?.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    settle();
    const l = lines().find((x) => x.node === node);
    return l ? plainOf(l) : null;
  };
  /** Lines fully in view that are not measured yet: plain data for node. Lines still below the fold are scrolled to. */
  const next = () => {
    window.__contrastDone ??= new WeakSet();
    window.__contrastTries ??= new WeakMap();
    settle();
    const ready = [];
    let pending = null;
    for (const l of lines()) {
      if (window.__contrastDone.has(l.node)) continue;
      const box = shown(l.el);
      const inView = l.rects.every((r) => r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && r.left >= box.left - 1 && r.right <= box.right + 1);
      if (inView && underBar(l.el, l.rects) && (window.__contrastTries.get(l.node) ?? 0) < 3) {
        pending ??= l;
      } else if (inView) {
        window.__contrastDone.add(l.node);
        if (behindLayer(l.el, l.rects) || underBar(l.el, l.rects)) {
          (window.__contrastSkipped ??= []).push(`${l.path} "${l.text}"`);
          continue;
        }
        ready.push({ ...plainOf(l), id: (window.__contrastNodes ??= []).push(l.node) - 1 });
      } else {
        const tries = window.__contrastTries.get(l.node) ?? 0;
        if (tries >= 3) {
          window.__contrastDone.add(l.node);
          (window.__contrastSkipped ??= []).push(`${l.path} "${l.text}"`);
        } else if (!pending && l.rects[0]) pending = l;
      }
    }
    if (!ready.length && pending) {
      window.__contrastTries.set(pending.node, (window.__contrastTries.get(pending.node) ?? 0) + 1);
      pending.el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    }
    return { ready, more: !!pending, skipped: window.__contrastSkipped ?? [] };
  };
  /** Make every glyph transparent in the document and every shadow root; the pixels left are what lies behind the text. */
  const hideText = (on) => {
    window.__textSheet ??= (() => {
      const s = new CSSStyleSheet();
      s.replaceSync("*, *::before, *::after, *::placeholder { -webkit-text-fill-color: transparent !important; text-shadow: none !important; }");
      return s;
    })();
    for (const root of allRoots()) {
      const has = root.adoptedStyleSheets.includes(window.__textSheet);
      if (on && !has) root.adoptedStyleSheets = [...root.adoptedStyleSheets, window.__textSheet];
      if (!on && has) root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== window.__textSheet);
    }
  };
  window.__contrast = { next, centred, hideText };
};

const channel = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
export const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hex = ([r, g, b]) => `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** Whether the glyphs of the line change any pixel: false when something covers or clips the line. */
function seesText(painted, hidden, line) {
  for (const r of line.rects)
    for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(hidden.height, Math.ceil(r.y + r.h)); y += 1)
      for (let x = Math.max(0, Math.floor(r.x)); x < Math.min(hidden.width, Math.ceil(r.x + r.w)); x += 1) {
        const [p, q] = [painted.at(x, y), hidden.at(x, y)];
        if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) > 30) return true;
      }
  return false;
}

/** One line of text against its pixels: the ratio at the 5th percentile of the worst pixels, and the pixel it ended on. */
export function lineRatio(shot, line) {
  const seen = new Map();
  for (const r of line.rects) {
    const x0 = Math.max(0, Math.floor(r.x));
    const y0 = Math.max(0, Math.floor(r.y));
    const x1 = Math.min(shot.width, Math.ceil(r.x + r.w));
    const y1 = Math.min(shot.height, Math.ceil(r.y + r.h));
    for (let y = y0; y < y1; y += 1)
      for (let x = x0; x < x1; x += 1) {
        const p = shot.at(x, y);
        const key = (p[0] << 16) | (p[1] << 8) | p[2];
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
  }
  const scored = [...seen].map(([key, count]) => {
    const bg = [key >> 16, (key >> 8) & 255, key & 255];
    const fg = line.fg.map((c, i) => c * line.alpha + bg[i] * (1 - line.alpha));
    return { ratio: ratio(fg, bg), bg, count, fg };
  });
  if (!scored.length) return null;
  scored.sort((a, b) => a.ratio - b.ratio);
  const total = scored.reduce((n, s) => n + s.count, 0);
  let acc = 0;
  for (const s of scored) {
    acc += s.count;
    if (acc >= total * 0.05) return s;
  }
  return scored.at(-1);
}

/**
 * Measure every line of text of the open page. One string per line that misses 4.5:1 (3:1 for large text), tagged with
 * `label`; `into` (optional Map) collects the same findings with the states that show them.
 */
export async function contrastFindings(page, label) {
  const found = [];
  await page.evaluate(CONTRAST_HELPERS);
  await page.evaluate(() => window.scrollTo(0, 0));
  let lines = 0;
  let skipped = [];
  const shots = async () => {
    const painted = decodePng(await page.screenshot({ animations: "disabled" }));
    await page.evaluate(() => window.__contrast.hideText(true));
    const shot = decodePng(await page.screenshot({ animations: "disabled" }));
    await page.evaluate(() => window.__contrast.hideText(false));
    return [painted, shot];
  };
  const suspects = [];
  for (let pass = 0; pass < 40; pass += 1) {
    const state = await page.evaluate(() => window.__contrast.next());
    const { ready, more } = state;
    skipped = [...new Set([...skipped, ...state.skipped])];
    if (ready.length) {
      const [painted, shot] = await shots();
      for (const line of ready) {
        // a line whose pixels do not change when its glyphs go is not painted at all (covered by the dock or a toast, clipped): nothing to read
        if (!seesText(painted, shot, line)) {
          skipped = [...new Set([...skipped, `${line.path} "${line.text}"`])];
          continue;
        }
        lines += 1;
        const worst = lineRatio(shot, line);
        const need = line.large ? 3 : 4.5;
        if (worst && worst.ratio < need) suspects.push({ line, worst, need });
      }
    } else if (!more) break;
    await page.waitForTimeout(60);
  }
  // the arrow of a scrolling tab row or the edge of the window can lie in a line's box: what fails is measured again where it scrolls clear
  for (const { line, worst, need } of suspects) {
    await page.evaluate((id) => window.__contrast.centred(id), line.id);
    await page.waitForTimeout(120);
    const again = await page.evaluate((id) => window.__contrast.centred(id), line.id);
    let last = worst;
    if (again) {
      const [painted, shot] = await shots();
      if (seesText(painted, shot, again)) last = lineRatio(shot, again) ?? worst;
    }
    if (last.ratio < need) found.push({ label, path: line.path, text: line.text, ratio: last.ratio, need, fg: hex(last.fg), bg: hex(last.bg), large: line.large });
  }
  return { found, lines, skipped };
}
