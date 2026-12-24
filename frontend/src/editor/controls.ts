/**
 * Bildstudio controls: the steel rule dial, the segmented control, menus, tooltips,
 * toasts and dialogs. They are built imperatively because the console moves its parts between rows
 * (one part, three arrangements) and the dial draws on a canvas.
 */
import { toastMs } from "../data/store-helpers";
import { deepActiveElement } from "../styles/focus";
import { dialScale, figureEvery } from "./dial-scale";
import { clamp, lerp } from "./geometry";
export { dialScale } from "./dial-scale";
import { menuRowHtml, type MenuEntry } from "./menu-row";
export { menuRowHtml, type MenuEntry } from "./menu-row";
import { DUR, EASE } from "./easing";
import "../components/af-button";
import "../components/af-icon-button";
import "../components/af-list-item";
import "../components/af-segmented";
import type { AfSegmented } from "../components/af-segmented";
import "../components/af-sheet";
import type { AfDialog } from "../components/af-sheet";

export const MINUS = "−";
export { UNIT_GAP } from "../i18n";
export { DUR, EASE };

export interface Tween {
  t0: number;
  dur: number;
  ease: (t: number) => number;
  fn: (e: number) => void;
  done?: (() => void) | undefined;
}

/** What the controls need from the editor that hosts them. */
export interface Env {
  /** The editor root inside the shadow root; popups are placed in it. */
  app: HTMLElement;
  root: ShadowRoot;
  reduced(): boolean;
  tween(dur: number, ease: (t: number) => number, fn: (e: number) => void, done?: () => void): Tween;
  tick(): void;
  /** Client rect of the editor, popups convert client coordinates with it. */
  box(): DOMRect;
}

export const coarse = (): boolean => matchMedia("(pointer: coarse)").matches;

/**
 * Focus the native control inside a component host: `focus()` on `af-button` or `af-icon-button` does not reach it.
 * A host that has not rendered yet (a dialog opened before it is attached) is focused once it has.
 */
export const focusIn = (el: HTMLElement | null | undefined): void => {
  const go = (): void => (el?.shadowRoot?.querySelector<HTMLElement>("button, a") ?? el)?.focus({ preventScroll: true });
  const ready = (el as { updateComplete?: Promise<unknown> } | null | undefined)?.updateComplete;
  if (ready && !el?.shadowRoot?.querySelector("button, a")) void ready.then(go);
  else go();
};
/** Set the pressed state of a toggle component (`af-button` or `af-icon-button` with `toggle`). */
export const setPressed = (el: Element | null | undefined, on: boolean): void => {
  el?.toggleAttribute("pressed", on);
};
/** HTML escape for the few strings that come from the user (titles, frame names). */
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function parseNum(str: string | null | undefined): number {
  if (str == null) return NaN;
  const t = String(str).trim().replace(/[−–-]/g, "-").replace("°", "").replace("%", "").replace(",", ".").replace(/\s/g, "");
  return t === "" ? NaN : Number(t);
}

/* ------------------------------------------------------------------ dial */

export interface DialOptions {
  label: string;
  min: number;
  max: number;
  step: number;
  def?: number;
  detent?: boolean;
  detentZone?: number;
  fineMode?: boolean;
  bigStep?: number;
  pageStep?: number;
  ppu: () => number;
  ticks: { minor: number; mid: number; major: number };
  accent?: string;
  fig: (u: number) => string;
  get: () => number;
  set: (v: number, phase: string) => void;
  valuetext?: (v: number) => string;
  start?: () => void;
  end?: (changed: boolean, why?: string) => void;
  keyCommit?: () => void;
  onFine?: (fine: boolean) => void;
}

export class Dial {
  private readonly cv = document.createElement("canvas");
  private fine = false;
  private hold: { active: boolean; px: number; armed: boolean } | null = null;
  private lastTap = 0;
  private drag: { x: number; t: number; raw: number; moved: boolean; start: number } | null = null;
  private readonly ro = new ResizeObserver(() => this.draw());
  private readonly theme = new MutationObserver(() => this.draw()); // baked canvas colours: repainted on a `dark` switch above
  /** Pixels per unit of the last draw; a drag moves by the scale it sees. */
  private ppu = 0;

  constructor(
    readonly el: HTMLElement,
    public o: DialOptions,
    private readonly env: Env,
  ) {
    el.appendChild(this.cv);
    el.tabIndex = 0;
    el.setAttribute("role", "slider");
    el.addEventListener("pointerdown", (e) => this.down(e));
    el.addEventListener("pointermove", (e) => this.move(e));
    el.addEventListener("pointerup", () => this.up());
    el.addEventListener("pointercancel", () => this.up());
    el.addEventListener("dblclick", () => this.reset());
    el.addEventListener("keydown", (e) => this.key(e));
    this.ro.observe(el);
    for (let n: Node | undefined = el; (n = (n.getRootNode() as Partial<ShadowRoot>).host);) this.theme.observe(n, { attributeFilter: ["dark"] });
    this.sync();
  }

  get v(): number {
    return this.o.get();
  }

  sync(): void {
    const o = this.o;
    const v = this.v;
    this.el.setAttribute("aria-label", o.label);
    this.el.setAttribute("aria-valuemin", String(o.min));
    this.el.setAttribute("aria-valuemax", String(o.max));
    this.el.setAttribute("aria-valuenow", String(Math.round(v * 10) / 10));
    this.el.setAttribute("aria-valuetext", o.valuetext ? o.valuetext(v) : String(v));
    this.draw();
  }

  draw(): void {
    const { o, cv, el } = this;
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (!W || !H) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const cs = getComputedStyle(el);
    const col = cs.color;
    const accent = (o.accent && cs.getPropertyValue(o.accent).trim()) || col;
    const v = this.v;
    const sc = dialScale(o, W, v);
    const { ppu, cx, from, to } = sc;
    this.ppu = ppu;
    const compact = H < 56;
    const base = compact ? 22 : 30;
    const t = o.ticks;
    /* a fixed scale: the ink track runs from its start to the needle */
    if (sc.fixed) {
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.95;
      ctx.fillRect(sc.inset, base - 2, Math.max(0, cx - sc.inset), 2);
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = `500 ${compact ? 10 : 11}px ${cs.fontFamily}`;
    const held = !!this.hold?.active;
    const every = figureEvery(Math.max(ctx.measureText(o.fig(o.min)).width, ctx.measureText(o.fig(o.max)).width), t.major * ppu, sc.inset);
    /* counted from the start of a fixed scale and from zero on a moving one, so figures do not jump while it slides */
    const first = sc.fixed ? Math.ceil(o.min / t.major) : 0;
    for (let u = from; u <= to + 1e-6; u += t.minor) {
      const uu = Math.round(u * 1000) / 1000;
      const x = cx + (uu - v) * ppu;
      const isMajor = Math.abs(uu % t.major) < 1e-6;
      const isMid = Math.abs(uu % t.mid) < 1e-6;
      const isZero = Math.abs(uu - (o.def || 0)) < 1e-6 && !!o.detent;
      let h = compact ? 6 : 8;
      let lw = 1;
      if (isMid) h = compact ? 9 : 12;
      if (isMajor) {
        h = compact ? 12 : 16;
        lw = 1.5;
      }
      if (isZero) {
        h = compact ? 15 : 20;
        lw = held ? 3 : 2;
      }
      ctx.fillStyle = isZero && held ? accent : col;
      ctx.globalAlpha = isMajor || isZero ? 0.95 : 0.6;
      ctx.fillRect(Math.round(x - lw / 2), base - h, lw, h);
      if (isMajor && (Math.round(uu / t.major) - first) % every === 0) {
        ctx.globalAlpha = 0.7;
        ctx.fillStyle = col;
        /* the end figures stay inside the dial */
        const fw = ctx.measureText(o.fig(uu)).width / 2;
        ctx.fillText(o.fig(uu), clamp(x, fw + 1, W - fw - 1), base + (compact ? 12 : 15));
      }
    }
    ctx.globalAlpha = 1;
    const nw = this.fine || held ? 3 : 2;
    ctx.fillStyle = this.fine || held ? accent : col;
    ctx.fillRect(Math.round(cx - nw / 2), 2, nw, base - 2);
    ctx.beginPath();
    ctx.moveTo(cx, H - (compact ? 6 : 10));
    ctx.lineTo(cx - 5, H - (compact ? 0 : 3));
    ctx.lineTo(cx + 5, H - (compact ? 0 : 3));
    ctx.closePath();
    if (!compact) ctx.fill();
    /* fade the ends (48 px mask) where the scale runs on; a fixed scale ends in sight */
    if (sc.fixed) return;
    ctx.globalCompositeOperation = "destination-in";
    const g = ctx.createLinearGradient(0, 0, W, 0);
    const f = Math.min(0.3, 48 / W);
    // only the alpha of the stops counts here: the opaque ink keeps, transparent clears
    g.addColorStop(0, "transparent");
    g.addColorStop(f, col);
    g.addColorStop(1 - f, col);
    g.addColorStop(1, "transparent");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = "source-over";
  }

  set(value: number, phase: string): void {
    const o = this.o;
    let v = clamp(Math.round(value / o.step) * o.step, o.min, o.max);
    v = Math.round(v * 1000) / 1000;
    o.set(v, phase);
    this.sync();
  }

  private down(e: PointerEvent): void {
    if (e.button > 0) return;
    const now = performance.now();
    if (e.pointerType === "touch" && now - this.lastTap < 300) {
      this.reset();
      this.lastTap = 0;
      return;
    }
    this.lastTap = now;
    this.el.setPointerCapture(e.pointerId);
    this.drag = { x: e.clientX, t: now, raw: this.v, moved: false, start: this.v };
    this.hold = { active: false, px: 0, armed: Math.abs(this.v - (this.o.def || 0)) > 0.3 * this.o.step * 3 };
    this.o.start?.();
  }

  private move(e: PointerEvent): void {
    const d = this.drag;
    const hold = this.hold;
    if (!d || !hold) return;
    const now = performance.now();
    const dx = e.clientX - d.x;
    const dt = Math.max(1, now - d.t);
    d.x = e.clientX;
    d.t = now;
    if (!dx) return;
    d.moved = true;
    const speed = Math.abs(dx) / dt;
    const o = this.o;
    this.fine = !!o.fineMode && speed < 0.05;
    o.onFine?.(this.fine);
    const gain = this.fine ? 0.5 : 1;
    const def = o.def || 0;
    const holdPx = coarse() ? 10 : 8;
    if (o.detent && hold.active) {
      hold.px += dx;
      if (Math.abs(hold.px) > holdPx) {
        const extra = (Math.abs(hold.px) - holdPx) * Math.sign(hold.px);
        d.raw = def - (extra / this.scalePpu()) * gain * this.dir;
        hold.active = false;
        hold.armed = false;
      } else {
        d.raw = def;
        this.set(def, "move");
        return;
      }
    } else {
      const prev = d.raw;
      d.raw -= (dx / this.scalePpu()) * gain * this.dir;
      if (o.detent) {
        const zone = o.detentZone || 0.3;
        if (!hold.armed && Math.abs(d.raw - def) > zone) hold.armed = true;
        const crossed = (prev - def) * (d.raw - def) < 0 || Math.abs(d.raw - def) <= zone;
        if (hold.armed && crossed && prev !== def) {
          hold.active = true;
          hold.px = 0;
          d.raw = def;
          this.env.tick();
        }
      }
    }
    this.set(d.raw, "move");
  }

  /** A moving scale follows the finger (drag right, values fall); on a fixed scale the needle follows it. */
  private get dir(): number {
    return this.o.min >= 0 ? -1 : 1;
  }
  private scalePpu(): number {
    return this.ppu || this.o.ppu();
  }

  private up(): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.fine = false;
    if (this.hold) this.hold.active = false;
    this.o.onFine?.(false);
    this.draw();
    this.o.end?.(d.moved && this.v !== d.start);
  }

  reset(): void {
    const o = this.o;
    const from = this.v;
    const to = o.def || 0;
    if (from === to) return;
    this.env.tween(
      DUR.base,
      EASE.out,
      (e) => {
        o.set(lerp(from, to, e), "move");
        this.sync();
      },
      () => {
        o.set(to, "move");
        this.sync();
        o.end?.(true, "reset");
      },
    );
  }

  private key(e: KeyboardEvent): void {
    const o = this.o;
    let v = this.v;
    const big = o.bigStep || o.step * 10;
    const page = o.pageStep || big * 5;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowDown":
        v -= e.shiftKey ? big : o.step;
        break;
      case "ArrowRight":
      case "ArrowUp":
        v += e.shiftKey ? big : o.step;
        break;
      case "PageUp":
        v += page;
        break;
      case "PageDown":
        v -= page;
        break;
      case "Home":
        v = o.min;
        break;
      case "End":
        v = o.max;
        break;
      case "Backspace":
      case "Delete":
      case "0":
        this.reset();
        e.preventDefault();
        e.stopPropagation();
        return;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.set(v, "key");
    o.keyCommit?.();
  }

  dispose(): void {
    this.ro.disconnect();
    this.theme.disconnect();
  }
}

/* ------------------------------------------------------------------ segmented */

export interface SegOption {
  v: string;
  label: string;
  tip?: string;
  /** An icon name of af-icon before the label. */
  icon?: string;
}
export type SegEl = HTMLElement & { sync?: () => void; focusOption?: (v: string) => void };

/**
 * Mode choice inside the console: the shared af-segmented in `el`.
 * `sync` pulls the value from `get`; `focusOption` focuses one option's button.
 */
export function modeSegmented(el: SegEl, opts: SegOption[], get: () => string, set: (v: string) => void, label: string): SegEl {
  const seg = document.createElement("af-segmented") as AfSegmented;
  seg.label = label;
  seg.options = opts.map((o) => ({ id: o.v, label: o.label, icon: o.icon, tip: o.tip }));
  seg.value = get();
  seg.addEventListener("af-change", (e) => {
    set((e as CustomEvent<string>).detail);
    seg.value = get();
  });
  el.replaceChildren(seg);
  el.sync = () => {
    seg.value = get();
  };
  el.focusOption = (v) => {
    const i = opts.findIndex((o) => o.v === v);
    void seg.updateComplete.then(() => seg.shadowRoot?.querySelectorAll<HTMLElement>("button")[i]?.focus({ preventScroll: true }));
  };
  return el;
}

/* ------------------------------------------------------------------ popups */

/** The element a pointer event is over that carries a tooltip, also inside a shared component's shadow root. */
/** The outcome a toast reports; its square uses the state colours of af-toast. */
export type ToastTone = "success" | "error" | "warning";
const TOAST_SWATCH: Record<ToastTone, string> = { success: "var(--af-success)", error: "var(--af-danger)", warning: "var(--af-warning)" };

const tipOf = (e: Event): HTMLElement | null => (e.composedPath().find((n) => n instanceof HTMLElement && n.dataset.tip !== undefined) as HTMLElement | undefined) ?? null;

/** Menus, tooltip, toasts and dialogs of one editor instance. */
export class Popups {
  private openMenu: { el: HTMLElement; trigger: HTMLElement; prev: HTMLElement | null } | null = null;
  private openDlg: { sc: HTMLElement; prev: HTMLElement | null; onClose?: (() => void) | undefined } | null = null;
  private tipT = 0;
  private tipLast = 0;
  private tipTarget: HTMLElement | null = null;
  private politeLast = 0;
  private politeQ: string | null = null;

  constructor(private readonly env: Env) {
    const root = env.root;
    root.addEventListener(
      "pointerdown",
      (e) => {
        const path = e.composedPath();
        const m = this.openMenu;
        if (m && !path.includes(m.el) && !path.includes(m.trigger)) this.closeMenu();
        this.hideTip();
      },
      true,
    );
    root.addEventListener("pointerover", (e) => {
      const pe = e as PointerEvent;
      if (pe.pointerType === "touch") return;
      const t = tipOf(pe);
      if (!t || t === this.tipTarget) return;
      this.hideTip();
      this.tipTarget = t;
      const delay = performance.now() - this.tipLast < 300 ? 0 : 500;
      this.tipT = window.setTimeout(() => this.showTip(t), delay);
    });
    root.addEventListener("pointerout", (e) => {
      const pe = e as PointerEvent;
      const t = tipOf(pe);
      if (t && !t.contains(pe.relatedTarget as Node | null)) {
        this.hideTip();
        this.tipTarget = null;
      }
    });
  }

  private get app(): HTMLElement {
    return this.env.app;
  }
  private $(sel: string): HTMLElement {
    return this.app.querySelector<HTMLElement>(sel)!;
  }

  /** Place an absolutely positioned popup at client coordinates. */
  at(el: HTMLElement, x: number, y: number): void {
    const b = this.env.box();
    el.style.left = `${x - b.left}px`;
    el.style.top = `${y - b.top}px`;
  }

  get menuOpen(): boolean {
    return !!this.openMenu;
  }
  get dialogOpen(): boolean {
    return !!this.openDlg;
  }

  closeMenu(): boolean {
    const m = this.openMenu;
    if (!m) return false;
    const held = m.el.contains(this.env.root.activeElement);
    m.el.remove();
    this.openMenu = null;
    m.trigger.setAttribute("aria-expanded", "false");
    // focus that was in the menu goes back to the button that opened it, not to the page
    if (held) focusIn(m.prev?.isConnected && m.prev !== document.body ? m.prev : m.trigger);
    return true;
  }

  menu(trigger: HTMLElement, items: MenuEntry[], { align = "right", above = false }: { align?: "left" | "right"; above?: boolean } = {}): void {
    if (this.openMenu?.trigger === trigger) {
      this.closeMenu();
      return;
    }
    this.closeMenu();
    const prev = deepActiveElement();
    const el = document.createElement("div");
    el.className = "menu";
    el.setAttribute("role", "menu");
    for (const it of items) {
      if (it === "-") {
        el.appendChild(document.createElement("hr"));
        continue;
      }
      const b = document.createElement("af-list-item");
      b.setAttribute("density", "compact");
      b.setAttribute("role", "menuitem");
      b.innerHTML = menuRowHtml(it);
      b.addEventListener("af-activate", () => {
        this.closeMenu();
        it.run();
      });
      el.appendChild(b);
    }
    this.app.appendChild(el);
    const place = (): void => {
      // measured at the left edge so the width is the rows' own, not what is left of the panel right of an old spot
      el.style.left = "0px";
      el.style.top = "0px";
      const box = this.env.box();
      const r = trigger.getBoundingClientRect();
      const mw = el.offsetWidth;
      const mh = el.offsetHeight;
      let x = align === "right" ? r.right - mw : r.left;
      x = clamp(x, box.left + 8, box.right - mw - 8);
      let y = above ? r.top - mh - 6 : r.bottom + 6;
      if (y + mh > box.bottom - 8) y = r.top - mh - 6;
      this.at(el, x, Math.max(box.top + 8, y));
    };
    place();
    // the rows are Lit elements that draw their labels a microtask later: place again once they have their width
    const rows = [...el.querySelectorAll("af-list-item")] as Array<Element & { updateComplete?: Promise<unknown> }>;
    void Promise.all(rows.map((row) => row.updateComplete)).then(() => {
      if (this.openMenu?.el === el) place();
    });
    this.openMenu = { el, trigger, prev };
    trigger.setAttribute("aria-expanded", "true");
    focusIn(el.querySelector<HTMLElement>("af-list-item"));
    el.addEventListener("keydown", (e) => {
      const bs = [...el.querySelectorAll<HTMLElement>("af-list-item")];
      const i = bs.indexOf(this.env.root.activeElement as HTMLElement);
      if (e.key === "ArrowDown") {
        focusIn(bs[(i + 1) % bs.length]);
        e.preventDefault();
      }
      if (e.key === "ArrowUp") {
        focusIn(bs[(i - 1 + bs.length) % bs.length]);
        e.preventDefault();
      }
    });
  }

  showTip(t: HTMLElement, text?: string, ms?: number): void {
    const el = this.$("#tooltip");
    el.textContent = text || t.dataset.tip || "";
    el.classList.add("on");
    const box = this.env.box();
    const r = t.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    /* a tip never lies over its trigger, the control it explains or the labels around it: it
       takes the first side that covers none of them, above first like af-tooltip, then below, after and before */
    const cx = clamp(r.left + r.width / 2 - w / 2, box.left + 8, box.right - w - 8);
    const cy = r.top + r.height / 2 - h / 2;
    const sides: [number, number][] = [
      [cx, r.top - h - 8],
      [cx, r.bottom + 8],
      [r.right + 8, cy],
      [r.left - w - 8, cy],
    ];
    const fits = ([x, y]: [number, number]): boolean => y >= box.top + 8 && y + h <= box.bottom - 8 && x >= box.left + 8 && x + w <= box.right - 8;
    const busy = this.occupied(t);
    const cover = ([x, y]: [number, number]): number =>
      busy.reduce((sum, b) => sum + Math.max(0, Math.min(x + w, b.right) - Math.max(x, b.left)) * Math.max(0, Math.min(y + h, b.bottom) - Math.max(y, b.top)), 0);
    const open = sides.filter(fits);
    const [x, y] = open.find((p) => cover(p) === 0) ?? [...open].sort((p, q) => cover(p) - cover(q))[0] ?? sides[0]!;
    this.at(el, x, y);
    if (ms) {
      clearTimeout(this.tipT);
      this.tipT = window.setTimeout(() => this.hideTip(), ms);
    }
  }

  /** The boxes a tip of `t` must stay off: every control and label of the editor beside it, and `t` itself. */
  private occupied(t: HTMLElement): DOMRect[] {
    const sel = "af-tool-item, af-button, af-icon-button, af-send-button, af-field, af-segmented, af-segmented-nav, button, .dial, .c-hl, .c-note";
    const out = [t.getBoundingClientRect()];
    for (const n of this.app.querySelectorAll<HTMLElement>(sel)) {
      if (n === t || n.contains(t) || t.contains(n) || !n.getClientRects().length) continue;
      const b = n.getBoundingClientRect();
      if (b.width > 0 && b.height > 0) out.push(b);
    }
    return out;
  }

  hideTip(): void {
    clearTimeout(this.tipT);
    const el = this.app.querySelector("#tooltip");
    if (el?.classList.contains("on")) {
      el.classList.remove("on");
      this.tipLast = performance.now();
    }
  }

  toast(text: string, { action, onAction, ms, tone }: { action?: string; onAction?: () => void; ms?: number; tone?: ToastTone } = {}): void {
    const box = this.$("#toasts");
    const el = document.createElement("div");
    el.className = "toast";
    // the same anatomy as af-toast: a state square for an outcome, the sentence, a link button on the inverse ground
    const sw = tone ? `<span class="sw" aria-hidden="true" style="--swatch:${TOAST_SWATCH[tone]}"></span>` : "";
    el.innerHTML = `${sw}<span class="txt">${esc(text)}</span>${action ? `<af-button variant="quiet" inverse class="act">${esc(action)}</af-button>` : ""}`;
    box.appendChild(el);
    while (box.children.length > 3) box.firstChild?.remove();
    let t = window.setTimeout(() => el.remove(), ms || toastMs(text, !!action));
    el.addEventListener("pointerenter", () => clearTimeout(t));
    el.addEventListener("pointerleave", () => {
      t = window.setTimeout(() => el.remove(), 2500);
    });
    if (action)
      el.querySelector(".act")!.addEventListener("click", () => {
        el.remove();
        onAction?.();
      });
  }

  /**
   * A question or a list in the shared af-dialog: it owns the scrim, the focus trap, Escape,
   * the close button and the bottom sheet on a phone. `focusTitle`: start on the heading (a list to read, not a
   * question to answer). `size` is the dialog width step.
   */
  dialog({
    title,
    body,
    actions,
    html,
    onClose,
    cls,
    focusTitle,
    size,
  }: {
    title: string;
    body?: string;
    html?: string;
    actions: { label: string; kind: string; focus?: boolean; run?: () => void }[];
    onClose?: () => void;
    cls?: string;
    focusTitle?: boolean;
    size?: AfDialog["dialogSize"];
  }): AfDialog {
    this.closeDialog();
    const prev = this.env.root.activeElement as HTMLElement | null;
    const dlg = document.createElement("af-dialog") as AfDialog;
    dlg.className = cls ?? "";
    dlg.heading = title;
    dlg.focusTitle = !!focusTitle;
    dlg.dialogSize = size ?? "md";
    if (body) {
      const p = document.createElement("p");
      p.textContent = body;
      dlg.append(p);
    }
    if (html) dlg.insertAdjacentHTML("beforeend", html);
    for (const a of actions) {
      const b = document.createElement("af-button");
      b.slot = "footer";
      b.setAttribute("variant", a.kind);
      b.textContent = a.label;
      if (a.focus) b.setAttribute("autofocus", "");
      b.addEventListener("click", () => {
        this.closeDialog(true);
        a.run?.();
      });
      dlg.append(b);
    }
    dlg.addEventListener("af-close", () => this.closeDialog());
    this.app.appendChild(dlg);
    dlg.open = true;
    this.openDlg = { sc: dlg, prev, onClose };
    return dlg;
  }

  /** Close the open dialog; `chosen` skips `onClose` because an action answered it. */
  closeDialog(chosen = false): boolean {
    const d = this.openDlg;
    if (!d) return false;
    this.openDlg = null;
    d.sc.remove();
    focusIn(d.prev);
    if (!chosen) d.onClose?.();
    return true;
  }

  announce(text: string, assertive = false): void {
    if (assertive) {
      this.$("#liveAssert").textContent = text;
      return;
    }
    const now = performance.now();
    this.politeQ = text;
    const go = (): void => {
      this.$("#livePolite").textContent = this.politeQ ?? "";
      this.politeLast = performance.now();
      this.politeQ = null;
    };
    if (now - this.politeLast > 700) go();
    else window.setTimeout(() => this.politeQ && go(), 700 - (now - this.politeLast));
  }
}
