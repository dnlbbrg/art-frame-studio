// @vitest-environment happy-dom
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../../src/i18n";
import { studioMarkup } from "../../src/editor/engine";
import { Popups, type Env } from "../../src/editor/controls";
import { cssRule, readFlatCss } from "../support/css-text";

const css = readFlatCss(join(__dirname, "../../src/editor"), "studio.css");
const rule = (sel: string): string => cssRule(css, sel);

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

function mountEnv(): { app: HTMLElement; popups: Popups } {
  const host = document.createElement("div");
  document.body.append(host);
  const root = host.attachShadow({ mode: "open" });
  const app = document.createElement("div");
  app.id = "app";
  app.innerHTML = '<div id="toasts"></div>';
  root.append(app);
  const env = { app, root, reduced: () => true, tween: () => ({}), tick: () => {}, box: () => new DOMRect(0, 0, 800, 600) } as unknown as Env;
  return { app, popups: new Popups(env) };
}

describe("studio states keep the page gutter", () => {
  it("every af-empty in the studio (I1, I2, I3) pads its sides to the page edge (gutter or safe area)", () => {
    const body = rule("af-empty");
    expect(body).toMatch(/padding-inline:\s*var\(--af-edge\);/);
  });

  it("I3 offers the same primary action as I1 and I2", () => {
    setLanguage("de");
    document.body.innerHTML = studioMarkup();
    expect(document.getElementById("btnChoose")?.getAttribute("variant")).toBe("primary");
  });
});

describe("editor surfaces match the shared components", () => {
  it(".menu has af-menu's padding and hairline ring", () => {
    const body = rule(".menu");
    expect(body).toMatch(/padding: var\(--af-space-1\)/);
    expect(body).toMatch(/box-shadow: var\(--af-shadow-float\), 0 0 0 var\(--af-line-w\) var\(--af-line\)/);
  });

  it("the tooltip and page-ground meta text use the plain meta style, no medium override", () => {
    expect(rule(".tooltip")).not.toMatch(/font-weight/);
    for (const sel of [".meta", ".popover .meta", ".nf .ax", ".c-vl .msg", ".c-title .fmt, .c-title .src-size"]) {
      expect(rule(sel), sel).toMatch(/font: var\(--af-type-meta\)/);
      expect(rule(sel), sel).not.toMatch(/weight-medium/);
    }
  });

  it("Rahmen wählen: a group is named like a row title and every text hangs by the row inset", () => {
    expect(rule(".tpick .tp-gn")).toMatch(/font: var\(--af-type-ui-strong\)/);
    for (const sel of [".tpick .tp-h", ".tpick .tp-gl", ".tpick .tp-foot"]) expect(rule(sel), sel).toMatch(/var\(--af-row-inset\)/);
  });

  it("a long refusal toast stays up long enough to read, also with an action", () => {
    vi.useFakeTimers();
    const { app, popups } = mountEnv();
    popups.toast("Nicht gespeichert: ".concat("x".repeat(170)), { tone: "error", action: "Erneut versuchen" });
    vi.advanceTimersByTime(12_000);
    expect(app.querySelector(".toast")).not.toBeNull();
    vi.advanceTimersByTime(2_000);
    expect(app.querySelector(".toast")).toBeNull();
  });

  it("a toast's action is a quiet inverse button and an outcome shows its state square", () => {
    setLanguage("de");
    const { app, popups } = mountEnv();
    popups.toast("Nicht gesendet.", { tone: "error", action: "Erneut senden" });
    const el = app.querySelector(".toast")!;
    const act = el.querySelector("af-button")!;
    expect(act.getAttribute("variant")).toBe("quiet");
    expect(act.hasAttribute("inverse")).toBe(true);
    expect((el.querySelector(".sw") as HTMLElement).getAttribute("style")).toContain("--af-danger");
    popups.toast("Keine Schräglage gefunden.");
    expect(app.querySelectorAll(".toast")[1]!.querySelector(".sw")).toBeNull();
  });
});

describe("the proof's working cue", () => {
  it("has its own keyframes, separate from the loading shimmer, and stops under reduced motion", () => {
    expect(rule(".proof.computing")).toMatch(/animation: proof-pulse /);
    expect(css.match(/@keyframes shimmer\b/g)).toHaveLength(1);
    expect(css).toMatch(/@keyframes proof-pulse \{ 50% \{ filter: brightness/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.proof\.computing \{ animation: none; \} \}/);
  });
});

describe("I2 never stacks on another state", () => {
  it("switching to an image the library does not hold leaves no stale 'original is gone' statement", async () => {
    const { ContextProvider } = await import("@lit/context");
    const { sizeContext } = await import("../../src/data/layout");
    const { createMockTransport } = await import("../../src/data/mock");
    const { Store, storeContext } = await import("../../src/data/store");
    await import("../../src/editor/af-studio");
    setLanguage("de");
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0 }));
    await store.loadLibrary({ view: "all" });
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
    document.body.append(host);
    const el = document.createElement("af-studio") as HTMLElement & { image: unknown; updateComplete: Promise<boolean> };
    el.image = store.image(Object.values(store.state.libraries)[0]!.images[0]!.id);
    host.append(el);
    const tick = async (): Promise<void> => {
      for (let i = 0; i < 4; i += 1) await new Promise((ok) => setTimeout(ok, 0));
    };
    await tick();
    expect(el.shadowRoot!.querySelector("af-empty:not(.stage-err)")).toBeNull();
    // a picture handed in from outside the library (its file then fails as I3): not a picture that left it
    el.image = { id: "img-elsewhere", width: 400, height: 300 };
    await tick();
    await el.updateComplete;
    // the mock has no stored edit for it, so the load error stands there, never the "gone" statement
    const shown = el.shadowRoot!.querySelector("af-empty:not(.stage-err)") as HTMLElement | null;
    expect(shown?.getAttribute("headline")).not.toBe("Das Original fehlt");
  });
});

describe("the more menu keeps its inset", () => {
  it("is placed again once its rows have drawn their labels, so a wider menu still ends 8 px inside the panel", async () => {
    const { app, popups } = mountEnv();
    let w = 200;
    const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => w });
    try {
      const trigger = document.createElement("button");
      trigger.getBoundingClientRect = () => new DOMRect(760, 0, 40, 40);
      app.append(trigger);
      popups.menu(trigger, [{ label: "Zuschnitt zurücksetzen", run: () => undefined } as never]);
      const menu = app.querySelector(".menu") as HTMLElement;
      expect(menu.style.left).toBe("592px");
      w = 230; // the rows render their labels after the first measure
      for (let i = 0; i < 4; i += 1) await new Promise((ok) => setTimeout(ok, 0));
      expect(menu.style.left).toBe("562px");
      expect(css).toMatch(/\.menu \{[^}]*max-width: calc\(100% - 2 \* var\(--af-space-2\)\)/);
    } finally {
      if (desc) Object.defineProperty(HTMLElement.prototype, "offsetWidth", desc);
    }
  });
});
