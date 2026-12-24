// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ContextProvider } from "@lit/context";
import { afterEach, describe, expect, it } from "vitest";
import { AfEmpty, AfInlineError } from "../src/components/af-empty";
import { AfFrame } from "../src/components/af-frame";
import { AfNotice } from "../src/components/af-notice";
import { AfProgressLine } from "../src/components/af-progress-line";
import { sizeContext, type PanelSize } from "../src/data/layout";
import "../src/components/af-button";

const tokens = readFileSync(join(__dirname, "../src/styles/tokens.css"), "utf8") + readFileSync(join(__dirname, "../src/styles/tokens-features.css"), "utf8");
const cssOf = (c: { styles?: unknown }): string =>
  [c.styles]
    .flat(Infinity)
    .map((s) => (s as { cssText?: string }).cssText ?? "")
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");

afterEach(() => {
  document.body.innerHTML = "";
});

async function empty(props: Partial<AfEmpty> = {}, size: PanelSize = "wide", inner = ""): Promise<AfEmpty> {
  const host = document.createElement("div");
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  const e = document.createElement("af-empty") as AfEmpty;
  Object.assign(e, props);
  e.innerHTML = inner;
  host.append(e);
  document.body.append(host);
  await e.updateComplete;
  return e;
}

describe("af-empty tiers and slots", () => {
  it("S3.2: page tier is the default and the headline carries data-headline", async () => {
    const e = await empty({ headline: "Noch keine Bilder", text: "Lade das erste hoch." });
    expect(e.tier).toBe("page");
    expect(e.shadowRoot!.querySelector("[data-headline]")!.textContent).toBe("Noch keine Bilder");
    expect(e.shadowRoot!.querySelector("p.text")!.textContent).toBe("Lade das erste hoch.");
  });

  it("S2: section tier shows one sentence and its action, no text, causes or lead", async () => {
    const e = await empty({ tier: "section", headline: "Hier ist nichts geplant.", text: "x", lead: "y", causes: ["z"] }, "wide", '<af-button size="sm">Anlegen</af-button>');
    expect(e.getAttribute("tier")).toBe("section");
    expect(e.shadowRoot!.querySelector("[data-headline]")!.textContent).toBe("Hier ist nichts geplant.");
    expect(e.shadowRoot!.querySelector("p, ol")).toBeNull();
    expect(e.querySelector("af-button")!.textContent).toBe("Anlegen");
    expect(cssOf(AfEmpty)).toMatch(/:host\(\[tier="section"\]\) \.group \{[^}]*flex-direction: row/);
  });

  it("S3.2: causes render as an ordered list after the text, then the hint", async () => {
    const e = await empty({ headline: "H", text: "T", lead: "L", causes: ["Eins", "Zwei"], hint: "Tipp" });
    const st = e.shadowRoot!.querySelector(".statement")!;
    const order = [...st.children].map((c) => c.tagName.toLowerCase() + (c.className ? "." + c.className.split(" ")[0] : ""));
    expect(order.indexOf("p.text")).toBeLessThan(order.indexOf("ol"));
    expect(order.indexOf("ol")).toBeLessThan(order.indexOf("div.hint"));
    expect([...e.shadowRoot!.querySelectorAll("ol > li")].map((l) => l.textContent)).toEqual(["Eins", "Zwei"]);
    expect(e.shadowRoot!.querySelector(".lead")!.textContent).toBe("L");
  });

  it("S3.1: object and after slots exist, the after slot sits under the actions with space 8 above", async () => {
    const e = await empty({ headline: "H" }, "wide", '<img slot="object" alt="" /><af-button>Weiter</af-button><span slot="after">Kette</span>');
    e.shadowRoot!.querySelector("slot[name=object]")!.dispatchEvent(new Event("slotchange"));
    await e.updateComplete;
    expect(e.shadowRoot!.querySelector(".object")!.classList.contains("has")).toBe(true);
    const st = [...e.shadowRoot!.querySelector(".statement")!.children].map((c) => c.className);
    expect(st.indexOf("after")).toBe(st.indexOf("actions") + 1);
    expect(cssOf(AfEmpty)).toMatch(/\.after \{ margin-top: var\(--af-space-8\)/);
  });

  it("2.4.3: without actions or an after part their rows take no room, so an empty section is one line", async () => {
    const bare = await empty({ tier: "section", headline: "Noch kein Bild gesendet." }, "narrow");
    expect(bare.shadowRoot!.querySelector(".actions")!.hasAttribute("hidden")).toBe(true);
    expect(bare.shadowRoot!.querySelector(".after")!.hasAttribute("hidden")).toBe(true);
    const e = await empty({ tier: "section", headline: "H" }, "narrow", '<af-button size="sm">Anlegen</af-button><span slot="after">Kette</span>');
    for (const s of e.shadowRoot!.querySelectorAll("slot:not([name=object]):not([name=art])")) s.dispatchEvent(new Event("slotchange"));
    await e.updateComplete;
    expect(e.shadowRoot!.querySelector(".actions")!.hasAttribute("hidden")).toBe(false);
    expect(e.shadowRoot!.querySelector(".after")!.hasAttribute("hidden")).toBe(false);
  });

  it("S1.3: a state without an object hides the object column and is centred as one group", async () => {
    const e = await empty({ headline: "H" });
    expect(e.shadowRoot!.querySelector(".object")!.classList.contains("has")).toBe(false);
    expect(cssOf(AfEmpty)).toMatch(/\.object:not\(\.has\) \{ display: none/);
    expect(cssOf(AfEmpty)).toMatch(/align-content: safe center; justify-content: safe center/);
  });

  it("stands the object above the centred statement, never beside it", () => {
    const css = cssOf(AfEmpty);
    expect(css).toMatch(/\.group \{ display: flex; flex-direction: column;/);
    expect(css).toMatch(/:host\(:not\(\[tier="section"\], \[size="narrow"\], \[start\]\)\) \.group \{ align-items: center; text-align: center/);
  });

  it("keeps a statement on the left edge when the page asks for start, and the default carries no align attribute", async () => {
    const e = await empty({ headline: "H" });
    // a plain align attribute is a presentational text-align the browser applies to the shadow content
    expect(e.hasAttribute("align")).toBe(false);
    expect(e.hasAttribute("start")).toBe(false);
    e.setAttribute("start", "");
    expect((e as unknown as { start: boolean }).start).toBe(true);
    expect(cssOf(AfEmpty)).not.toMatch(/\[start\]\) \.group \{ align-items: center/);
  });

  it("S3.1: narrow reads headline, text, object, causes, actions and stacks the actions at 44 px", async () => {
    const e = await empty({ headline: "H" }, "narrow");
    expect(e.getAttribute("size")).toBe("narrow");
    const css = cssOf(AfEmpty);
    const order = (n: number): RegExp => new RegExp(`\\{ order: ${n};`);
    expect(css).toMatch(/:host\(\[size="narrow"\]\) :is\(h2, \.lead, \.text\) \{ order: 1;/);
    for (const n of [2, 3, 4, 5]) expect(css).toMatch(order(n));
    expect(css).toMatch(/\.object \{ order: 2;/);
    expect(css).toMatch(/:is\(ol, \.closing, \.hint\) \{ order: 3;/);
    expect(css).toMatch(/\.actions \{ order: 4; flex-direction: column/);
    expect(css).toMatch(/\.actions ::slotted\(\*\) \{[^}]*width: 100%; min-height: var\(--af-target-min\)/);
  });

  it("S3.2: the statement column is capped by the token and the object gap is a token", () => {
    expect(cssOf(AfEmpty)).toMatch(/max-width: min\(100%, var\(--af-statement-max\)\)/);
    expect(cssOf(AfEmpty)).toMatch(/margin-block: var\(--af-object-gap\)/);
    expect(tokens).toMatch(/--af-statement-max: 520px;/);
    expect(tokens).toMatch(/--af-object-gap: var\(--af-space-16\);/);
    expect(tokens).toMatch(/:host\(\[size="medium"\]\) \{[^}]*--af-object-gap: var\(--af-space-10\);/);
    expect(tokens).toMatch(/:host\(\[size="narrow"\]\) \{[^}]*--af-object-gap: var\(--af-space-6\);/);
  });
});

describe("af-inline-error", () => {
  it("S2: retry button carries the rotate icon and an optional headline stands above the message", async () => {
    const e = document.createElement("af-inline-error") as AfInlineError;
    e.headline = "Verbindung";
    e.message = "Nicht geklappt";
    document.body.append(e);
    await e.updateComplete;
    const kids = [...e.shadowRoot!.querySelector(".text")!.children].map((c) => c.className);
    expect(kids).toEqual(["headline", "message"]);
    expect(e.shadowRoot!.querySelector("af-button")!.getAttribute("icon")).toBe("rotate");
  });
});

describe("af-empty section row", () => {
  it("S2: a section tier statement dissolves into the row so the action stands beside the sentence", () => {
    expect(cssOf(AfEmpty)).toMatch(/:host\(\[tier="section"\]\) \.statement \{\s*display: contents;/);
  });

  it("S2: the section action follows the sentence instead of floating to the middle of the row", () => {
    expect(cssOf(AfEmpty)).toMatch(/:host\(\[tier="section"\]\) \.group \{[^}]*justify-content: flex-start;/);
  });
});

describe("af-notice", () => {
  const make = async (props: Partial<AfNotice>, inner = ""): Promise<AfNotice> => {
    const n = document.createElement("af-notice") as AfNotice;
    Object.assign(n, props);
    n.innerHTML = inner;
    document.body.append(n);
    await n.updateComplete;
    return n;
  };

  it("S2: the tone is reflected and drives the square, sentence and detail render", async () => {
    const n = await make({ tone: "danger", text: "Datei abgelehnt.", detail: "Zu groß." }, '<af-button size="sm">Andere wählen</af-button>');
    expect(n.getAttribute("tone")).toBe("danger");
    expect(n.shadowRoot!.querySelector(".sentence")!.textContent).toBe("Datei abgelehnt.");
    expect(n.shadowRoot!.querySelector(".detail")!.textContent).toBe("Zu groß.");
    expect(n.shadowRoot!.querySelector(".text")!.getAttribute("role")).toBe("alert");
    expect(n.querySelector("af-button")!.textContent).toBe("Andere wählen");
    const css = cssOf(AfNotice);
    for (const [tone, v] of [
      ["danger", "--af-danger"],
      ["warning", "--af-warning"],
      ["ok", "--af-success"],
      ["neutral", "--af-offline"],
    ]) {
      expect(css).toContain(`:host([tone="${tone}"]) { --tone: var(${v}); }`);
    }
  });

  it("C12: the rule attribute draws a 2 px danger rule above", async () => {
    const n = await make({ tone: "danger", text: "x", rule: true });
    expect(n.hasAttribute("rule")).toBe(true);
    expect(cssOf(AfNotice)).toMatch(/:host\(\[rule\]\) \{ border-top: var\(--af-rule-w\) solid var\(--af-danger\)/);
    expect(tokens).toMatch(/--af-rule-w: 2px;/);
  });

  it("QA frames: on a narrow row the action wraps under the sentence instead of squeezing it into a column", async () => {
    const n = await make({ tone: "danger", text: "Seit 10:16 offline.", detail: "Kostet 1 Abruf." }, '<af-button size="sm">Erneut prüfen</af-button>');
    // sentence and action are the two items of one wrapping row, beside the square
    const body = n.shadowRoot!.querySelector(".body")!;
    expect([...body.children].map((c) => c.className)).toEqual(["text", "action"]);
    const css = cssOf(AfNotice);
    expect(css).toMatch(/\.body \{[^}]*flex-wrap: wrap;/);
    // the sentence keeps the shared wrap basis; below it the action takes the next line
    expect(css).toMatch(/\.text \{ flex: 1 1 var\(--af-wrap-basis\);/);
    expect(css).not.toMatch(/\.text \{ flex: 1; /);
  });

  it("S1.1: no fill and no border box", () => {
    // the notice's own rules, not the shared base and swatch rules (the square is the only filled thing)
    const own = (AfNotice.styles as unknown as { cssText: string }[]).at(-1)!;
    const css = cssOf({ styles: own });
    expect(css).not.toMatch(/background/);
    expect(css).not.toMatch(/(^|[ {;])border(-top)?: (?!0)(?!var\(--af-rule-w\) solid var\(--af-danger\))/);
    expect(css).not.toMatch(/box-shadow|outline/);
  });
});

describe("af-progress-line", () => {
  it("S2: words and one thin line, role status, static under reduced motion", async () => {
    const p = document.createElement("af-progress-line") as AfProgressLine;
    p.text = "Rahmen werden geladen";
    document.body.append(p);
    await p.updateComplete;
    const status = p.shadowRoot!.querySelector("[role=status]")!;
    expect(status.querySelector(".words")!.textContent).toBe("Rahmen werden geladen");
    expect(p.shadowRoot!.querySelectorAll(".line")).toHaveLength(1);
    const css = cssOf(AfProgressLine);
    expect(css).toMatch(/animation: sweep var\(--af-dur-shimmer\)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.line::after \{[^}]*animation: none/);
  });
});

describe("af-frame empty and the red", () => {
  it("S3.3: an empty frame has no registration mark and paints the empty panel tokens", async () => {
    const f = document.createElement("af-frame") as AfFrame;
    f.state = "empty";
    document.body.append(f);
    await f.updateComplete;
    expect(f.shadowRoot!.querySelector(".empty")).not.toBeNull();
    expect(cssOf(AfFrame)).toMatch(/\.empty \{[^}]*background: var\(--af-panel-empty\); box-shadow: inset 0 0 0 var\(--af-line-w\) var\(--af-panel-edge\)/);
  });

  it("S3.0: the panel tokens differ per theme and danger is the panel red", () => {
    expect(tokens).toMatch(/--af-panel-empty: var\(--af-mat\);/);
    expect(tokens).toMatch(/--af-panel-edge: transparent;/);
    expect(tokens).toMatch(/--af-panel-empty: var\(--af-surface-ground\);/);
    expect(tokens).toMatch(/--af-panel-edge: var\(--af-line-strong\);/);
    expect(tokens).toMatch(/--af-danger: var\(--af-accent\);/);
    expect(tokens).toMatch(/--af-danger: var\(--af-accent-text\);/);
    expect(tokens).not.toContain("9a3408;\n  --af-danger-text");
  });

  it("S3.0: no burnt orange failure ink is left, the wall labels and the offline mark use the panel red", () => {
    expect(tokens).not.toMatch(/f59162|9a3408/i);
    expect(tokens).toMatch(/--af-wall-label-ink-danger: #ff6b61;/);
    expect(tokens).toMatch(/--af-wall-label-paper-danger: #b21318;/);
    expect(tokens).toMatch(/--af-wall-mark: #b21318;/);
  });

  it("S3.6: the drop outline is solid and the invalid one is danger", () => {
    expect(tokens).toMatch(/--af-border-drop: var\(--af-rule-w\) solid var\(--af-text\);/);
    expect(tokens).toMatch(/--af-border-drop-invalid: var\(--af-rule-w\) solid var\(--af-danger\);/);
  });
});
