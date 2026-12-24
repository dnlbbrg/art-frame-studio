// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ContextProvider } from "@lit/context";
import { afterEach, describe, expect, it } from "vitest";
import { AfButton, type ButtonVariant } from "../src/components/af-button";
import { AfEmpty } from "../src/components/af-empty";
import { AfFrame } from "../src/components/af-frame";
import { AfIconButton } from "../src/components/af-icon-button";
import { AfToolbar } from "../src/components/af-toolbar";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { pictureFocus } from "../src/styles/focus";
import "../src/views/kit-view";
import "../src/components/af-icon";
import { cssRules, flatCss } from "./support/css-text";

const cssOf = (styles: unknown): string =>
  flatCss(
    [styles]
      .flat(Infinity)
      .map((s) => (s as { cssText?: string }).cssText ?? "")
      .join("\n"),
  );
const rule = cssRules;
const tokens = readFileSync(join(__dirname, "../src/styles/tokens.css"), "utf8") + readFileSync(join(__dirname, "../src/styles/tokens-features.css"), "utf8");

afterEach(() => {
  document.body.innerHTML = "";
});

describe("picture focus and selection (LOOK-PICTURE-TOKENS)", () => {
  it("declares the neutral picture tokens once for both themes, on the strong neutral", () => {
    expect(tokens).toMatch(/--af-picture-select: var\(--af-strong\);/);
    expect(tokens).toMatch(/--af-picture-focus: var\(--af-strong\);/);
    expect(tokens).toMatch(/--af-picture-focus-ring: 0 0 0 2px var\(--af-surface-raised\), 0 0 0 4px var\(--af-picture-focus\), 0 0 0 8px var\(--af-picture-focus-halo\);/);
    // the strong neutral flips in dark, so the picture tokens follow without a dark override
    expect(tokens).toMatch(/:host\(\[dark\]\) \{[\s\S]*--af-strong: #f2f2f2;/);
    expect(tokens.match(/--af-picture-select:/g)).toHaveLength(1);
  });

  it("pictureFocus gives a tile and a host tile the neutral ring, with an outline for forced colours", () => {
    expect(cssOf(pictureFocus(".tile"))).toBe(
      ".tile:focus-visible { outline: var(--af-rule-w) solid transparent; outline-offset: var(--af-focus-offset); box-shadow: var(--af-picture-focus-ring); }\n",
    );
    expect(cssOf(pictureFocus(":host"))).toMatch(/^:host\(:focus-visible\) \{ outline: var\(--af-rule-w\) solid transparent;/);
  });

  it("af-frame marks selection and focus in the strong neutral, never red", () => {
    const css = cssOf(AfFrame.styles);
    expect(rule(css, ":host([selected]) .frame")).toBe("outline: var(--af-rule-w) solid var(--af-picture-select); outline-offset: var(--af-space-1);");
    const focus = rule(css, ":host([interactive]) .frame:focus-visible, :host(:focus-visible) .frame");
    expect(focus).toMatch(
      /^outline: var\(--af-rule-w\) solid var\(--af-picture-focus\); outline-offset: var\(--af-space-1\); box-shadow: 0 0 0 var\(--af-frame-ring-w, var\(--af-line-w\)\) var\(--_ring\), 0 0 0 var\(--af-space-2\) var\(--af-picture-focus-halo\);$/,
    );
    // a framed picture with its wall shadow keeps the shadow under the halo
    expect(rule(css, ":host([shadow][interactive]) .frame:focus-visible, :host([shadow]:focus-visible) .frame")).toMatch(
      /var\(--af-shadow-frame\), 0 0 0 var\(--af-space-2\) var\(--af-picture-focus-halo\)/,
    );
    // no outline or ring of the frame's own sheet is red (the confirmation sweep is a moment, not a ring)
    const own = cssOf((AfFrame.styles as unknown[]).at(-1));
    expect(own).not.toMatch(/(outline|box-shadow|border)[\w-]*: [^;]*var\(--af-(focus|accent|selected-rule)/);
  });
});

describe("icon button current rule in the toolbar (LOOK-ICON-BUTTON-RULE)", () => {
  it("sits 3 px inside the square by default and where a bar sets --af-current-rule-bottom", () => {
    expect(rule(cssOf(AfIconButton.styles), "button::before")).toMatch(/bottom: var\(--af-current-rule-bottom, var\(--af-space-1\)\);/);
  });

  it("the toolbar sets it to the distance from its centred buttons down to its 1 px bottom border", () => {
    const css = cssOf(AfToolbar.styles);
    expect(rule(css, "header")).toMatch(/^--af-current-rule-bottom: calc\(\(var\(--af-control-h\) \+ var\(--af-line-w\) - var\(--af-toolbar-h\)\) \/ 2\);/);
    expect(rule(css, ":host")).toMatch(/height: var\(--af-toolbar-h\);[^}]*border-bottom: var\(--af-border\);/);
    // 36 px square in the 56 px bar: 9.5 px below the square, the line the section tabs' rule sits on
    expect((36 + 1 - 56) / 2).toBe(-9.5);
  });
});

describe("button disabled and loading per variant (LOOK-DISABLED-PRIMARY)", () => {
  const css = cssOf(AfButton.styles);
  const variants: (ButtonVariant | null)[] = [null, "primary", "send", "secondary", "quiet", "destructive", "destructive-quiet", "danger", "danger-quiet"];
  const filled = ["primary", "send", "destructive", "danger"];
  const bare = ["quiet", "destructive-quiet", "danger-quiet"];

  it("draws off as 42 % opacity and a not-allowed cursor, filled and destructive variants also grey, never pink", () => {
    expect(rule(css, ":host([disabled]) .btn")).toBe("opacity: var(--af-disabled-opacity); cursor: not-allowed;");
    const grey = [...css.matchAll(/:host\(\[disabled\]:is\(([^)]*)\)\) \.btn \{([^}]*)\}/g)];
    expect(grey).toHaveLength(1);
    expect(grey[0]![2]).toContain("filter: grayscale(1)");
    for (const v of [...filled, "destructive-quiet", "danger-quiet"]) expect(grey[0]![1], v).toContain(`[variant="${v}"]`);
  });

  it("has a pressed state for every variant and a hover state for the filled and bordered ones, none on a disabled or loading button", () => {
    const pressed = (v: string | null) => (v ? v : "secondary");
    for (const v of variants) {
      if (v && bare.includes(v)) continue;
      const host = v
        ? new RegExp(`:host\\((?::is\\()?[^)]*\\[variant="${v}"\\][^{]*\\.btn:active:not\\(\\[aria-disabled="true"\\]\\)`)
        : /:host\(:not\(\[variant\]\)\) \.btn:active:not\(\[aria-disabled="true"\]\)/;
      expect(css, `${pressed(v)} pressed`).toMatch(host);
    }
    for (const v of ["primary", "send", "destructive", "danger"])
      expect(css, `${v} hover`).toMatch(new RegExp(`\\[variant="${v}"\\][^{]*\\.btn:hover:not\\(\\[aria-disabled="true"\\]\\):not\\(:active\\)`));
    expect(css).toContain(':host([variant="secondary"]) .btn:hover:not([aria-disabled="true"])');
  });

  it("gives quiet and destructive-quiet a state layer on hover and press, never an underline", () => {
    const quiet = '[variant="quiet"], [variant="destructive-quiet"], [variant="danger-quiet"]';
    expect(css).toMatch(/@media \(hover: hover\) \{[^@]*:host\(:is\(\[variant="quiet"\][^{]*\.btn:hover:not\(\[aria-disabled="true"\]\):not\(:active\) \{ background-color: var\(--af-layer-hover\);/);
    expect(rule(css, `:host(:is(${quiet})) .btn:active:not([aria-disabled="true"])`)).toBe("background-color: var(--af-layer-pressed);");
    expect(rule(css, `:host(:is(${quiet})) .label`)).not.toMatch(/text-decoration/);
    for (const r of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/variant="(quiet|destructive-quiet|danger-quiet)"/.test(r[1] ?? "") && /:hover/.test(r[1] ?? "")) expect(r[2], r[1]).not.toMatch(/text-decoration/);
    }
  });

  it("gives the link variant its underline as the one hover cue, no fill, no box", () => {
    expect(rule(css, ':host([variant="link"]) .btn')).toMatch(
      /padding: 0; border: 0; border-radius: 0;[^]*text-decoration: underline var\(--af-line-w\) transparent; text-underline-offset: var\(--af-underline-offset\);/,
    );
    expect(css).toMatch(/@media \(hover: hover\) \{[^@]*:host\(\[variant="link"\]\) \.btn:hover:not\(\[aria-disabled="true"\]\) \{ text-decoration-color: currentColor; \}/);
    expect(css).not.toMatch(/\[variant="link"\]\) \.btn:(hover|active)[^{]*\{[^}]*(background|box-shadow)/);
  });

  it("keeps secondary's fill in hover and pressed: the border turns ink", () => {
    expect(rule(css, ':host(:not([variant])) .btn:active:not([aria-disabled="true"]), :host([variant="secondary"]) .btn:active:not([aria-disabled="true"])')).toBe("border-color: var(--af-text);");
    expect(rule(css, ':host(:not([variant])) .btn:hover:not([aria-disabled="true"]), :host([variant="secondary"]) .btn:hover:not([aria-disabled="true"])')).toBe("border-color: var(--af-text);");
  });

  it("turns a trailing chevron half a turn while its trigger is expanded", () => {
    expect(rule(css, ':host([aria-expanded="true"]) .trail')).toBe("transform: rotate(180deg);");
  });

  const states = variants.flatMap((variant) => [false, true].flatMap((disabled) => [false, true].map((loading) => ({ variant, disabled, loading }))));
  it.each(states)("renders $variant disabled=$disabled loading=$loading", async ({ variant, disabled, loading }) => {
    const b = document.createElement("af-button") as AfButton;
    if (variant) b.variant = variant;
    Object.assign(b, { disabled, loading, loadingLabel: "Sendet …", disabledReason: "Erst ein Bild wählen" });
    b.textContent = "Senden";
    document.body.append(b);
    await b.updateComplete;
    const btn = b.shadowRoot!.querySelector("button")!;
    expect(btn.getAttribute("aria-disabled")).toBe(String(disabled || loading));
    expect(btn.getAttribute("aria-busy")).toBe(String(loading));
    expect(b.hasAttribute("disabled")).toBe(disabled);
    expect(btn.getAttribute("title")).toBe(disabled ? "Erst ein Bild wählen" : null);
    // the look of work waits 300 ms (button-action.test.ts), the button takes no click from the first moment
    expect(b.shadowRoot!.querySelector(".run, af-spinner")).toBeNull();
    // the resting and the busy label share one grid cell: both are in the DOM, the one that is off keeps its width
    expect(b.shadowRoot!.querySelector(".swap .off")!.textContent!.trim()).toBe("Sendet …");
    let reached = false;
    b.addEventListener("click", () => (reached = true));
    btn.click();
    expect(reached).toBe(!disabled && !loading);
  });
});

describe("icon button state layer", () => {
  const css = cssOf(AfIconButton.styles);

  it("rests in --af-icon-rest with no fill; hover and press lay the state layer like a quiet button, the ink stays (one cue)", () => {
    expect(rule(css, "button")).toContain("color: var(--af-icon-rest)");
    expect(rule(css, "button")).toContain("background-color: transparent");
    const hover = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => /button:hover:not\(\[aria-disabled="true"\], \[aria-pressed="true"\]\):not\(:active\)/.test(m[1]!));
    expect(hover?.[2]).toContain("background-color: var(--af-layer-hover)");
    expect(hover?.[2]).not.toMatch(/(^|[^-])color:/);
    const press = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => /button:active:not\(\[aria-disabled="true"\], \[aria-pressed="true"\]\)\s*$/.test(m[1]!));
    expect(press?.[2]).toContain("background-color: var(--af-layer-pressed)");
    expect(press?.[2]).not.toMatch(/(^|[^-])color:/);
    expect(css).toMatch(/button:active:not\(\[aria-disabled="true"\]\) af-icon \{ transform: scale\(var\(--af-press-scale\)\); \}/);
  });

  it("the confirm button of an irreversible action is the destructive rank, not the danger alias", async () => {
    await import("../src/components/af-confirm");
    const c = document.createElement("af-confirm") as HTMLElement & { updateComplete: Promise<unknown>; confirmLabel: string };
    c.confirmLabel = "Endgültig löschen";
    document.body.append(c);
    await c.updateComplete;
    expect(c.shadowRoot!.querySelector("af-hold-button")?.textContent?.trim()).toBe("Endgültig löschen");
    expect((c.shadowRoot!.querySelector("af-hold-button") as AfButton).variant).toBe("destructive");
    expect(c.shadowRoot!.querySelector("af-button[variant=quiet]")).not.toBeNull();
  });
});

describe("empty state without the placeholder mark (LOOK-EMPTY-MARK)", () => {
  const make = async (glyph: boolean): Promise<AfEmpty> => {
    const e = document.createElement("af-empty") as AfEmpty;
    e.headline = "Noch keine Bilder";
    e.text = "Lade Bilder hoch.";
    e.setAttribute("mark", ""); // views still pass the retired attribute; it draws nothing
    if (glyph) e.innerHTML = '<af-icon slot="art" name="image"></af-icon>';
    document.body.append(e);
    await e.updateComplete;
    e.shadowRoot!.querySelector("slot[name=art]")!.dispatchEvent(new Event("slotchange"));
    await e.updateComplete;
    return e;
  };

  it("draws no registration mark and keeps the art row out of the layout when nothing is slotted", async () => {
    const e = await make(false);
    expect(e.shadowRoot!.querySelector<HTMLElement>(".art")!.hidden).toBe(true);
    expect(e.shadowRoot!.querySelector("h2")!.textContent).toBe("Noch keine Bilder");
  });

  it("shows a quiet glyph a view slots into art", async () => {
    const e = await make(true);
    expect(e.shadowRoot!.querySelector<HTMLElement>(".art")!.hidden).toBe(false);
    expect(rule(cssOf(AfEmpty.styles), ".art")).toBe("margin-bottom: var(--af-space-4); color: var(--af-text-3);");
  });
});

describe("kit page: every primitive in every state (LOOK-KIT-AND-PRIMITIVES)", () => {
  const kit = async (): Promise<ShadowRoot> => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0 }));
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    document.body.append(host);
    const el = document.createElement("af-kit-view") as HTMLElement & { updateComplete: Promise<unknown> };
    host.append(el);
    await el.updateComplete;
    return el.shadowRoot!;
  };
  const columns = ["Ruhe", "Hover", "Gedrückt", "Fokus", "Gewählt", "Gesperrt", "Lädt"];
  const row = (root: ShadowRoot, name: string): HTMLElement[] => {
    const block = [...root.querySelectorAll("#states h3")].find((h) => h.textContent === name)!.parentElement!;
    return [...block.querySelectorAll("figure")] as HTMLElement[];
  };

  it("has the seven state columns on every row", async () => {
    const root = await kit();
    for (const h of root.querySelectorAll("#states h3")) {
      const cells = row(root, h.textContent!);
      expect(
        cells.map((c) => c.querySelector("figcaption")!.textContent),
        h.textContent!,
      ).toEqual(columns);
    }
  });

  it.each([
    ["Primär", "primary"],
    ["Sekundär", "secondary"],
    ["Leise", "quiet"],
    ["Löschen", "destructive"],
    ["Löschen leise", "destructive-quiet"],
  ])("shows %s in rest, hover, pressed, focus, disabled and loading", async (name, variant) => {
    const root = await kit();
    const cells = row(root, name);
    const at = (label: string) => cells[columns.indexOf(label)]!.querySelector("af-button");
    for (const label of ["Ruhe", "Hover", "Gedrückt", "Fokus", "Gesperrt", "Lädt"]) expect(at(label)?.getAttribute("variant"), label).toBe(variant);
    expect(at("Gewählt")).toBeNull();
    expect(at("Hover")!.dataset.force).toBe("hover");
    expect(at("Gedrückt")!.dataset.force).toBe("pressed");
    expect(at("Fokus")!.dataset.force).toBe("focus");
    expect(at("Gesperrt")!.hasAttribute("disabled")).toBe(true);
    expect(at("Lädt")!.hasAttribute("loading")).toBe(true);
    expect(at("Ruhe")!.hasAttribute("disabled") || at("Ruhe")!.hasAttribute("loading")).toBe(false);
  });

  it("shows a picture tile and a bare frame with neutral selection and focus", async () => {
    const root = await kit();
    const tiles = row(root, "Bild").map((c) => c.querySelector("af-thumb"));
    expect(tiles.map((t) => t?.getAttribute("data-lab-force") ?? (t ? "" : null))).toEqual(["", "hover", "pressed", "focus", "", null, null]);
    expect(tiles[4]!.hasAttribute("selected")).toBe(true);
    expect(tiles[4]!.hasAttribute("selectable")).toBe(true);
    const frames = row(root, "Rahmen allein").map((c) => c.querySelector("af-frame"));
    expect(frames[3]!.dataset.force).toBe("focus");
    expect(frames[4]!.hasAttribute("selected")).toBe(true);
    const thumb = cssOf((customElements.get("af-thumb") as unknown as { styles: unknown }).styles);
    expect(thumb).toMatch(/:host\(\[selected\]:not\(\[bare\]\)\) \.frame::after \{[^}]*opacity: 1/);
    expect(thumb).toMatch(/\.frame::after \{[^}]*box-shadow: var\(--af-ring-select\)/);
    expect(thumb).toMatch(/:host\(:focus-visible\) \{[^}]*box-shadow: var\(--af-picture-focus-ring\)/);
  });

  it("retires the registration mark and shows the empty state with and without a glyph", async () => {
    const root = await kit();
    const empties = [...root.querySelectorAll("af-empty")];
    expect(empties.length).toBeGreaterThanOrEqual(2);
    expect(empties.every((e) => !e.hasAttribute("mark"))).toBe(true);
    expect(empties.some((e) => e.querySelector("af-icon[slot=art]") !== null)).toBe(true);
    expect(empties.some((e) => e.querySelector("af-icon[slot=art]") === null)).toBe(true);
  });
});

describe("controls system variants", () => {
  it("af-button link has no box, the accent ink, and a 44 px hit area on touch only", () => {
    const css = cssOf(AfButton.styles);
    expect(rule(css, ':host([variant="link"]) .btn')).toMatch(/height: auto;[^}]*padding: 0;[^}]*color: var\(--af-link-color, var\(--af-accent-text\)\)/);
    expect(css).toMatch(/@media \(pointer: coarse\) \{ \.btn::after \{[^}]*var\(--af-target-min\)/);
  });

  it("af-banner inline sits in the flow without a bar and takes the neutral tone", async () => {
    const { AfBanner } = await import("../src/components/af-banner");
    const css = cssOf(AfBanner.styles);
    expect(css).toMatch(/:host\(\[variant="inline"\]\) \.bar \{[^}]*background: none;[^}]*border: 0/);
    expect(css).toMatch(/:host\(\[tone="neutral"\]\) \{ --tone: var\(--af-text-2\)/);
  });

  it("af-disclosure has a row and an inline variant", async () => {
    const { AfDisclosure } = await import("../src/components/af-disclosure");
    const css = cssOf(AfDisclosure.styles);
    // the button hangs by the row inset for its hover layer, so the rule under it is drawn between the insets
    expect(css).not.toMatch(/:host\(\[variant="row"\]\) button \{[^}]*border-bottom/);
    expect(css).toMatch(/:host\(\[variant="row"\]\) button::after \{[^}]*inset: auto var\(--af-row-inset\) 0;[^}]*border-bottom: var\(--af-border\)/);
    expect(css).toMatch(/:host\(\[variant="inline"\]\) button \{[^}]*width: auto/);
    // a toggle in the flow of a sentence draws no section rule above itself
    expect(css).toMatch(/:host\(\[variant="inline"\]\) \{ border-top: 0; \}/);
    // owner 2026-12-14: a header row takes the row's hover layer, never an underline
    expect(css).not.toMatch(/text-decoration/);
    expect(css).toMatch(/:host\(:not\(\[variant="inline"\]\)\) button:hover \{[^}]*background-color: var\(--af-layer-hover\)/);
    const el = document.createElement("af-disclosure") as InstanceType<typeof AfDisclosure>;
    el.variant = "row";
    el.heading = "Kopf";
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('slot[name="meta"]')).not.toBeNull();
    el.remove();
  });

  it("af-toast shows its action as a quiet inverse button in the lifted red", async () => {
    const { AfToast } = await import("../src/components/af-toast");
    const el = document.createElement("af-toast") as InstanceType<typeof AfToast>;
    el.toast = { id: 1, text: "Gelöscht", tone: "green", duration: 5000, action: { label: "Rückgängig", run: () => undefined } } as never;
    document.body.append(el);
    await el.updateComplete;
    const action = el.shadowRoot!.querySelector("af-button")!;
    expect(action.getAttribute("variant")).toBe("quiet");
    expect(action.hasAttribute("inverse")).toBe(true);
    const css = (AfToast.styles as unknown as { cssText: string }[]).map((s) => s.cssText).join("\n");
    expect(css).toMatch(/af-button\s*\{[^}]*--af-inverse-quiet:\s*var\(--af-accent-on-inverse\)/);
    expect(el.shadowRoot!.querySelector("button")).toBeNull();
    el.remove();
  });
});
