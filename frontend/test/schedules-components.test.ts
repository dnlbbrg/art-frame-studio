// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { LitElement } from "lit";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import type { Rotation } from "../src/api/contract";
import { buildFixture, type FixtureName } from "../src/data/fixtures";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import { AfScheduleEditor } from "../src/views/schedules/editor";
import "../src/views/schedules/editor";
import "../src/views/schedules/settings-view";
import "../src/views/schedules/schedules-view";
import "../src/views/schedules/usage-charts";
import "../src/views/frames/activity-view";
import { frameFacts } from "../src/views/schedules/settings-view";
import { parseRoute } from "../src/nav";
import { sizeContext, type PanelSize } from "../src/data/layout";
import "../src/views/schedules/budget-meter";
import "../src/views/onboarding/onboarding-view";
import { lineOf, q, qa, settle, text } from "./support/schedules-components";
import { editor, NOW } from "./support/editor-direct";

beforeAll(() => {
  setLanguage("de", "24");
});

const cssOf = (el: Element): string => ((el.constructor as typeof LitElement).elementStyles ?? []).map((x) => (x as { cssText: string }).cssText).join("\n");

describe("schedule editor", () => {
  it("starts with the Name field, then target, album, kind", async () => {
    const { el } = await editor();
    const order = qa<HTMLElement>(el, ".form > *").map((n) => n.localName + (n.localName === "fieldset" ? `:${n.querySelector("legend")?.textContent}` : ""));
    // the live sentence comes first, then the name and the target
    expect(order.slice(0, 3)).toEqual(["div", "af-field", "fieldset:Rahmen oder Wand"]);
    expect(q<HTMLElement>(el, ".form > af-field")!.getAttribute("label")).toBe("Name");
    el.remove();
  });

  it("groups targets under typographic heads with counts and no second line for frames", async () => {
    const { el, data } = await editor();
    const heads = qa<HTMLElement>(el, ".picks .group").map((g) => g.textContent!.replace(/\s+/g, " ").trim());
    expect(heads).toEqual([`Wände ${data.bootstrap.places.length}`, `Rahmen ${data.bootstrap.frames.length}`]);
    const frameRows = qa<HTMLElement>(el, ".picks af-list-item").slice(-data.bootstrap.frames.length);
    for (const row of frameRows) expect(row.querySelector("[slot='meta']"), row.textContent!).toBeNull();
    // the target rows keep their radio semantics: one checked radio, the rest unchecked
    const radios = qa<HTMLElement>(el, ".picks af-list-item").map((r) => r.shadowRoot!.querySelector("button")!);
    expect(radios.every((b) => b.getAttribute("role") === "radio")).toBe(true);
    expect(radios.filter((b) => b.getAttribute("aria-checked") === "true")).toHaveLength(1);
    el.remove();
  });

  it("groups the frames by room with the floor in meta, loose frames under Ohne Raum", async () => {
    const { el } = await editor({ name: "housemixed" });
    const heads = qa<HTMLElement>(el, ".picks .group.room").map((g) => g.textContent!.replace(/\s+/g, " ").trim());
    expect(heads.at(-1)).toBe("Ohne Raum");
    expect(heads.length).toBeGreaterThan(1);
    expect(qa(el, ".picks .group").some((g) => g.textContent!.includes("Rahmen "))).toBe(false);
    el.remove();
  });

  it("shows the battery rows of the target frame: the picked interval bold, the running one tagged jetzt", async () => {
    const data = buildFixture("battery", NOW);
    const rotation = { ...data.bootstrap.rotations[0]!, target_type: "frame", target_id: "AA0000000001", interval_minutes: 60 } as Rotation;
    const { el } = await editor({ name: "battery", rotation, battery: true });
    const rows = qa<HTMLElement>(el, ".battery .bat-f .wi li");
    expect(rows.map((r) => r.firstElementChild!.textContent!.replace(/\s+/g, " ").trim())).toEqual(["15 Min.", "1 Std.", "2 Std.jetzt", "1 Tag"]);
    expect(rows.filter((r) => r.classList.contains("picked")).map((r) => r.firstElementChild!.textContent!.trim())).toEqual(["1 Std."]);
    expect(rows[1]!.textContent).toContain("bis");
    el.remove();
  });

  it("without a split it hides the slower rows and says why once", async () => {
    const data = buildFixture("battery", NOW);
    const rotation = { ...data.bootstrap.rotations[0]!, target_type: "frame", target_id: "AA0000000002", interval_minutes: 30 } as Rotation;
    const { el } = await editor({ name: "battery", rotation, battery: true });
    expect(qa(el, ".battery .wi li")).toHaveLength(0);
    expect(lineOf(el, ".battery .bat-f .helper")).toContain("Seltener wechseln verkürzt die Laufzeit nicht");
    el.remove();
  });

  it("shows no battery block when the preview has no forecast", async () => {
    const { el } = await editor({ name: "battery" });
    expect(q(el, ".battery")).toBeNull();
    el.remove();
  });

  it("saves a typed name and leaves it out when empty", async () => {
    const { el, saved } = await editor();
    const name = q<HTMLElement>(el, ".form > af-field")!;
    name.dispatchEvent(new CustomEvent("af-input", { detail: "  Abendprogramm " }));
    await settle(el);
    qa<HTMLElement>(el, "af-button[variant='primary']")[0]!.click();
    await settle(el);
    expect((saved[0] as Rotation).name).toBe("Abendprogramm");
    el.remove();
    const second = await editor();
    qa<HTMLElement>(second.el, "af-button[variant='primary']")[0]!.click();
    await settle(second.el);
    expect("name" in (second.saved[0] as object)).toBe(false);
    second.el.remove();
  });
});

async function settings(name: FixtureName) {
  const store = new Store({ now: () => NOW });
  const transport = createMockTransport({ delayScale: 0, fixture: name, now: () => NOW });
  await store.start(transport);
  const host = document.createElement("div") as unknown as LitElement;
  const view = document.createElement("af-view-settings") as LitElement;
  document.body.append(host as unknown as Node);
  new ContextProvider(host, { context: storeContext, initialValue: store });
  (host as unknown as HTMLElement).append(view);
  await settle(view);
  return { view, host: host as unknown as HTMLElement };
}

describe("settings view", () => {
  it("shows storage and about with their controls for admins", async () => {
    const { view, host } = await settings("default");
    const t = text(view);
    for (const label of [
      "Speicher",
      "Originale",
      "Vorbereitete Varianten",
      "Vorschaubilder",
      "Papierkorb",
      "/config/artframe_studio",
      "Album als ZIP herunterladen",
      "Über",
      "Art Frame Studio 0.4.2",
      "Dokumentation",
      "Fehler melden",
    ]) {
      expect(t, label).toContain(label);
    }
    // The backup line and the free space, which is not part of the total.
    expect(t).toContain("Alles davon ist in jedem Home-Assistant-Backup enthalten.");
    expect(t).toContain("Frei auf dem Server");
    expect(q(view, ".free .swatch.low")).toBeNull();
    expect(q(view, "af-icon-button[label='Pfad kopieren']")).not.toBeNull();
    expect(q(view, "af-menu")).not.toBeNull();
    host.remove();
  });

  it("shows values but no controls to non-admins", async () => {
    const { view, host } = await settings("nonadmin");
    expect(text(view)).toContain("/config/artframe_studio");
    expect(q(view, "af-icon-button[label='Pfad kopieren']")).toBeNull();
    expect(q(view, "af-menu")).toBeNull();
    expect(q(view, "a[href*='/config/integrations']")).toBeNull();
    host.remove();
  });
});

describe("budget meter", () => {
  it("hangs the projection label on its marker and turns both red past the share", async () => {
    const meter = document.createElement("af-budget-meter") as unknown as LitElement & Record<string, unknown>;
    Object.assign(meter, { used: 1400, share: 5000, reserve: 500, projected: 2900, projectionLabel: "bis 0:00 etwa 2 900" });
    document.body.append(meter);
    await settle(meter);
    const label = q<HTMLElement>(meter, ".plabel")!;
    expect(label.textContent).toBe("bis 0:00 etwa 2 900");
    expect(q<HTMLElement>(meter, ".top")!.getAttribute("style")).toContain("--p:0.58");
    expect(q<HTMLElement>(meter, ".mark")!.getAttribute("style")).toContain("left:58%");
    Object.assign(meter, { projected: 5000, projectionOver: true, projectionLabel: "reicht bis etwa 21:30" });
    await settle(meter);
    expect(q(meter, ".plabel.over")).not.toBeNull();
    expect(q(meter, ".mark.over")).not.toBeNull();
    meter.remove();
  });

  it("lays the projection label out between two spacers, so it cannot leave the meter on the left", async () => {
    const meter = document.createElement("af-budget-meter") as unknown as LitElement & Record<string, unknown>;
    Object.assign(meter, { used: 3, share: 5000, projected: 7, projectionLabel: "by midnight about 7" });
    document.body.append(meter);
    await settle(meter);
    const top = q<HTMLElement>(meter, ".top")!;
    expect([...top.children].map((c) => c.localName)).toEqual(["i", "span", "i"]);
    const css = cssOf(meter);
    expect(css).toMatch(/\.top \{[^}]*display: flex/);
    expect(css).not.toMatch(/\.plabel \{[^}]*(translate|left:)/);
    meter.remove();
  });

  it("keeps the label's place between 0 and 1 of the meter for tiny, mid and over values in both languages", async () => {
    const meter = document.createElement("af-budget-meter") as unknown as LitElement & Record<string, unknown>;
    document.body.append(meter);
    for (const [projected, label, p] of [
      [0, "bis 0:00 etwa 0", "0"],
      [7, "by midnight about 7", "0.0014"],
      [2900, "bis 0:00 etwa 2 900", "0.58"],
      [5000, "lasts until about 23:56", "1"],
      [9000, "reicht bis etwa 21:30", "1"],
    ] as const) {
      Object.assign(meter, { used: 3, share: 5000, projected, projectionLabel: label });
      await settle(meter);
      expect(q<HTMLElement>(meter, ".top")!.getAttribute("style"), label).toBe(`--p:${p}`);
      expect(q<HTMLElement>(meter, ".plabel")!.textContent).toBe(label);
    }
    const css = cssOf(meter);
    expect(css).toMatch(/\.top > i \{[^}]*flex: 0 1 calc\(var\(--p\) \* 100%\);[^}]*min-width: 0/);
    expect(css).toMatch(/\.plabel \{[^}]*flex: none/);
    meter.remove();
  });

  it("shows the level on the rule and never recolours a segment, so the legend keeps matching", async () => {
    const meter = document.createElement("af-budget-meter") as LitElement;
    const css = (meter.constructor as typeof LitElement).elementStyles.map((s) => (s as { cssText: string }).cssText).join("\n");
    expect(css).toMatch(/:host\(\[level="tight"\]\) \.rule/);
    expect(css).toMatch(/:host\(\[level="over"\]\) \.rule/);
    expect(css).not.toMatch(/:host\(\[level="[a-z]+"\]\) \.seg/);
  });

  it("draws each kind in its chart colour, red only rings a spent or passed share", () => {
    const css = cssOf(document.createElement("af-budget-meter") as LitElement);
    const fill = (cls: string): string => new RegExp(`\\.seg\\.${cls} > span \\{\\s*background: var\\(([^)]+)\\)`).exec(css)?.[1] ?? "";
    expect(fill("used")).toBe("--af-chart-status");
    expect(fill("confirm")).toBe("--af-chart-confirm");
    expect(fill("command")).toBe("--af-chart-command");
    expect(fill("others")).toBe("--af-line-strong");
    expect(fill("mine")).toBe("--af-sending");
    expect(css, "no segment in the accent").not.toMatch(/\.seg[^{]*\{[^}]*--af-accent/);
    expect(css).not.toMatch(/--af-accent/);
    // Red stays for the over states: the ring, the marker and its label.
    expect(css).toMatch(/:host\(\[level="over"\]\) \.rule \{\s*outline-color: var\(--af-danger\)/);
    expect(css).toMatch(/\.mark\.over \{\s*border-left-color: var\(--af-danger\)/);
    expect(css).toMatch(/\.plabel\.over \{\s*color: var\(--af-danger-text\)/);
  });

  it("keeps every legend swatch on its segment's colour: Settings register, editor line, onboarding legend", async () => {
    const { view, host } = await settings("default");
    const swatches = qa<HTMLElement>(view, ".register li")
      .slice(0, 3)
      .map((li) => [li.querySelector(".lab > span")!.textContent, li.querySelector<HTMLElement>(".swatch")!.style.getPropertyValue("--swatch")]);
    expect(swatches).toEqual([
      ["Statusabfragen", "var(--af-chart-status)"],
      ["Bestätigungen", "var(--af-chart-confirm)"],
      ["Befehle", "var(--af-chart-command)"],
    ]);
    host.remove();
    const ob = cssOf(document.createElement("af-view-onboarding") as LitElement);
    expect(ob).toMatch(/\.legend i\.used \{\s*background: var\(--af-chart-status\)/);
    expect(ob).toMatch(/\.legend i\.mine \{\s*background: var\(--af-sending\)/);
  });

  it("draws the reserve swatches exactly like the reserve on the meter", async () => {
    const meter = cssOf(document.createElement("af-budget-meter") as LitElement);
    const set = cssOf(document.createElement("af-view-settings") as LitElement);
    const body = (css: string, sel: string): string =>
      (new RegExp(`${sel.replace(/[.>[\]()]/g, "\\$&")} \\{([^}]*)\\}`).exec(css)?.[1] ?? "")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\s+/g, " ")
        .trim();
    // compare the drawing, not the spelling: a view that still writes 1px and one that writes the token draw the same
    const drawn = (s: string): string =>
      s
        .replace(/var\(--af-ring-strong\)/g, "inset 0 0 0 1px var(--af-line-strong)")
        .replace(/var\(--af-line-w\)/g, "1px")
        .replace(/var\(--af-rule-w\)/g, "2px");
    expect(drawn(body(meter, ".reserve"))).toContain(drawn(body(set, ".register li .swatch.reserve")));
    expect(body(set, ".register li .swatch.reserve")).toMatch(
      /background: var\(--af-chart-reserve\);\s*box-shadow: inset var\(--af-rule-w\) 0 var\(--af-chart-command\), inset 0 0 0 var\(--af-line-w\) var\(--af-chart-command\);/,
    );
    const ob = cssOf(document.createElement("af-view-onboarding") as LitElement);
    expect(drawn(body(ob, ".legend i.reserve"))).toBe(drawn(body(set, ".register li .swatch.reserve")));
    // the panel's own calls are no segment, so the register shows no swatch for them
    expect(body(set, ".register li .swatch.own")).toBe("visibility: hidden;");
    const { view, host } = await settings("default");
    const kinds = qa<HTMLElement>(view, ".register li .swatch").map((sw) => sw.className);
    expect(kinds).toEqual(expect.arrayContaining(["swatch command", "swatch reserve"]));
    host.remove();
  });

  it("keeps the onboarding legend swatch on the meter's status colour at every level and says tight or over in text", async () => {
    const ob = cssOf(document.createElement("af-view-onboarding") as LitElement);
    expect(ob).not.toMatch(/\.legend i\.used\.(tight|over)/);
    expect(ob).not.toMatch(/\.legend i[^{]*\{[^}]*--af-(warning|danger)\b/);
  });

  it("draws no marker without a projection", async () => {
    const meter = document.createElement("af-budget-meter") as unknown as LitElement & Record<string, unknown>;
    Object.assign(meter, { used: 0, share: 5000, projected: null });
    document.body.append(meter);
    await settle(meter);
    expect(q(meter, ".mark")).toBeNull();
    expect(q(meter, ".plabel")).toBeNull();
    meter.remove();
  });
});

describe("budget meter motion", () => {
  it("draws one segment per kind and ticks when used grows", async () => {
    const animate = vi.fn(() => ({ finished: Promise.resolve() }));
    // Restored after the test: a leaked stub without cancel() breaks every later test that animates.
    const proto = Element.prototype as unknown as { animate: unknown };
    const original = proto.animate;
    proto.animate = animate;
    onTestFinished(() => {
      proto.animate = original;
    });
    const meter = document.createElement("af-budget-meter") as LitElement & { used: number; kinds: unknown };
    Object.assign(meter, { used: 100, share: 5000, kinds: { status: 60, confirm: 25, command: 15 } });
    document.body.append(meter);
    await settle(meter);
    expect(qa(meter, ".seg.used, .seg.confirm, .seg.command")).toHaveLength(3);
    meter.used = 140;
    await settle(meter);
    expect(animate).toHaveBeenCalled();
    // the tick sweep ends at its resting state: a fill that outlives it would keep the tick a stacking context
    for (const call of animate.mock.calls as unknown as [Keyframe[], KeyframeAnimationOptions][]) expect(["none", "backwards"]).toContain(call[1].fill);
    // the tick names the batch it counted
    expect(q(meter, ".batch")?.textContent).toBe("+40");
    meter.remove();
  });
});

async function schedules(name: FixtureName, opts: { size?: PanelSize; path?: string } = {}) {
  const store = new Store({ now: () => NOW });
  await store.start(createMockTransport({ delayScale: 0, fixture: name, now: () => NOW }));
  const host = document.createElement("div") as unknown as LitElement;
  const view = document.createElement("af-view-schedules") as LitElement & { route: unknown };
  view.route = parseRoute(opts.path ?? "/schedules");
  document.body.append(host as unknown as Node);
  new ContextProvider(host, { context: storeContext, initialValue: store });
  if (opts.size) new ContextProvider(host, { context: sizeContext, initialValue: opts.size });
  (host as unknown as HTMLElement).append(view);
  await settle(view);
  return { view, host: host as unknown as HTMLElement };
}

describe("schedules view", () => {
  it("is one column without tabs: head, day line, schedules, sleep plans", async () => {
    const { view, host } = await schedules("default", { size: "narrow" });
    expect(q(view, "af-tab-panels")).toBeNull();
    expect(q(view, "af-segmented")).toBeNull();
    expect(q(view, "af-sleep-section")).not.toBeNull();
    expect(q(view, "af-schedule-timeline")).toBeNull();
    host.remove();
  });

  it("opens a new schedule for the frame whose empty row asked for one", async () => {
    const { view, host } = await schedules("default", { path: "/schedules/new?frame=AA0000000004" });
    const editor = q<AfScheduleEditor>(view, "af-schedule-editor")!;
    expect(editor.target).toEqual({ type: "frame", id: "AA0000000004" });
    const draft = (editor as unknown as { draft: Rotation }).draft;
    expect([draft.target_type, draft.target_id]).toEqual(["frame", "AA0000000004"]);
    host.remove();
  });

  it("leaves a used-up budget to the shell banner: no second alert", async () => {
    const { view, host } = await schedules("budget100");
    expect(q(view, ".exhausted")).toBeNull();
    expect(q(view, "[role='alert']")).toBeNull();
    host.remove();
  });

  it("with a used-up budget promises no time: active rows pause until midnight", async () => {
    const { view, host } = await schedules("budget100");
    const runs = qa<HTMLElement>(view, ".row > .run").map((r) => r.textContent!.trim());
    expect(runs).toContain("Pausiert bis Mitternacht");
    for (const run of runs) expect(run).toMatch(/^(Pausiert bis Mitternacht|Pausiert)$/);
    expect(qa(view, ".run-inline.spent").length).toBeGreaterThan(0);
    host.remove();
  });

  it("puts the next change or Pausiert in the right column and the manual pause in a band", async () => {
    const { view, host } = await schedules("default");
    const runs = qa<HTMLElement>(view, ".row > .run").map((r) => r.textContent!.trim());
    expect(runs.length).toBeGreaterThan(1);
    for (const run of runs) expect(run).toMatch(/^(Nächster Wechsel (um|morgen um|am .+ um) \d{1,2}:\d{2}|Pausiert)$/); // describe.ts whenPhrase: today, tomorrow or a later day
    const band = q<HTMLElement>(view, "af-notice[tone='warning']");
    expect(band?.getAttribute("text")).toMatch(/Pausiert bis \d{1,2}:\d{2}, weil du ein Bild von Hand gesendet hast\./);
    expect(band?.querySelector("af-button")?.textContent).toContain("Jetzt fortsetzen");
    host.remove();
  });

  it("never reserves a dock column: the collapsed dock bar floats over the bottom padding", async () => {
    const { view, host } = await schedules("default");
    expect(view.hasAttribute("dock")).toBe(false);
    host.remove();
  });
});

describe("settings view rules", () => {
  it("closes the connection card as one expandable list item with its facts in the detail slot", async () => {
    const { view, host } = await settings("default");
    const row = q<HTMLElement & { expanded: boolean }>(view, ".group > af-list-item[expandable]")!;
    expect(row.expanded).toBe(false);
    // cloud, frames reachable (3 of the 4 default frames are online, "Bett" is offline) and app account
    const facts = [...row.querySelectorAll("[slot='detail'] .fact")].map((f) => f.textContent!.replace(/\s+/g, " ").trim());
    expect(facts).toHaveLength(3);
    expect(facts[1]).toBe("Rahmen erreichbar 3 von 4");
    expect(q(view, "button.rowx"), "no hand built row button is left").toBeNull();
    host.remove();
  });

  it("wraps the register hint and the storage path instead of cutting them", async () => {
    const css = cssOf(document.createElement("af-view-settings") as LitElement);
    expect(css).not.toMatch(/\.register li small \{[^}]*(ellipsis|nowrap)/);
    expect(css).not.toMatch(/\.path code \{[^}]*(ellipsis|nowrap)/);
    expect(css).toMatch(/\.rowx\.pathrow \{[^}]*flex-wrap: wrap/);
    expect(css, "the swatch stays on the label's line when the hint wraps").toMatch(/\.register li \.swatch \{[^}]*align-self: start;[^}]*margin-top: calc\(\(1lh - var\(--af-mark\)\) \/ 2\)/);
    const { view, host } = await settings("default");
    expect(q(view, ".rowx.pathrow .path code")).not.toBeNull();
    host.remove();
  });

  it("lets narrow schedule rows wrap their summary instead of clamping it", () => {
    const css = cssOf(document.createElement("af-view-schedules") as LitElement);
    expect(css).not.toMatch(/line-clamp/);
    expect(css, "the summary and the targets wrap at every width").not.toMatch(/\.main [^{]*\{[^}]*(nowrap|ellipsis)/);
    expect(css).toMatch(/\.main \.lines \{[^}]*text-wrap: pretty/);
    expect(css).toMatch(/@container \(width <= 640px\)/);
  });

  it("sets the day curve's scale label above its rule", () => {
    const css = cssOf(document.createElement("af-day-curve") as LitElement);
    expect(css).toMatch(/\.scale span \{(?![^}]*top:)[^}]*bottom:/);
    expect(css).toMatch(/\.plot \{[^}]*margin-top:/);
  });

  it("collapses the empty page header on a phone, so the first card starts at the column padding and no band sits above it", () => {
    const css = cssOf(document.createElement("af-view-settings") as LitElement);
    expect(css).toMatch(/:host\(\[narrow\]\) af-page-header \{\s*margin-bottom: 0;\s*\}/);
    expect(css.match(/af-page-header \{[^}]*margin/g), "wide keeps the header's own margin under its title").toHaveLength(1);
    for (const tag of ["af-view-schedules", "af-view-activity"]) {
      if (!customElements.get(tag)) continue;
      expect(cssOf(document.createElement(tag) as LitElement), tag).not.toMatch(/af-page-header \{[^}]*margin/);
    }
  });

  it("on a phone puts every group on the page ground and closes the strip above the first line", () => {
    const css = cssOf(document.createElement("af-view-settings") as LitElement);
    expect(css).toMatch(/:host\(\[narrow\]\) \.group,\s*:host\(\[narrow\]\) \.instrument \{[^}]*background: transparent;/);
    expect(css).toMatch(/:host\(\[narrow\]\) \.main > section:first-child \.group \{\s*margin-top: calc\(-1 \* var\(--af-page-top\)\);\s*border-top: 0;/);
  });

  it("stretches the about rows evenly past the column, so hover, pressed and focus layers sit centred on it", () => {
    const css = cssOf(document.createElement("af-view-settings") as LitElement);
    const rule = /\.links a,\s*\.links af-list-item \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toMatch(/margin: 0 calc\(-1 \* var\(--af-space-4\)\)/);
    expect(/\.links a \{([^}]*)\}/.exec(css)?.[1] ?? "").toMatch(/padding: var\(--af-row-pad-y\) var\(--af-space-4\)/);
  });

  it("puts every register hint under its label, never in a column of its own", async () => {
    const css = cssOf(document.createElement("af-view-settings") as LitElement);
    expect(css).toMatch(/\.register li \{[^}]*grid-template-columns: var\(--af-mark\) minmax\(0, 1fr\) auto/);
    expect(css).toMatch(/\.register li \.lab \{[^}]*flex-direction: column/);
    const { view, host } = await settings("default");
    const rows = qa<HTMLElement>(view, ".register li");
    expect(rows.length).toBeGreaterThanOrEqual(4);
    for (const li of rows) {
      expect([...li.children].map((c) => c.localName + (c.className ? `.${c.className.split(" ")[0]}` : ""))).toEqual(["span.swatch", "span.lab", "b"]);
    }
    const command = rows.find((li) => li.textContent!.includes("Befehle"))!;
    expect(command.querySelector(".lab small")!.textContent).toBe("Hochladen, Weiter, Zurück, Löschen");
    expect(rows[0]!.querySelector(".lab > span")!.textContent).toBe("Statusabfragen");
    host.remove();
  });
});

describe("settings view layout", () => {
  it("keeps the full width (no dock column) and puts the budget in its own section", async () => {
    const { view, host } = await settings("default");
    expect(view.hasAttribute("dock")).toBe(false);
    expect(qa(view, ".grid > .main > section.budget")).toHaveLength(1);
    host.remove();
  });

  it("shows no calls for an account without frames", async () => {
    const { view, host } = await settings("empty");
    expect(text(view)).not.toContain("1.840");
    host.remove();
  });

  it("at zero requests shows no projection and says the day has none yet", async () => {
    const { view, host } = await settings("empty");
    const meter = q<HTMLElement & { projected: number | null }>(view, "af-budget-meter")!;
    expect(meter.projected).toBeNull();
    const curve = q<LitElement>(view, "af-day-curve");
    if (curve) {
      await settle(curve);
      expect(q(curve, ".cols"), "the hourly grid is still drawn").not.toBeNull();
      expect(q(curve, ".cols i")).toBeNull();
    }
    expect(text(view)).toContain("Heute noch keine Abrufe");
    host.remove();
  });

  it("hands the week strip the backend history as it is, without a local-clock day appended", async () => {
    const { view, host } = await settings("default");
    const strip = q<HTMLElement & { history: unknown[] }>(view, "af-week-strip")!;
    const usage = (view as unknown as { store: { value: { state: { usage: { history: unknown[] } } } } }).store.value.state.usage;
    expect(strip.history).toBe(usage.history);
    host.remove();
  });

  it("draws no day of the week strip as today when the backend history holds finished days only", async () => {
    const { view, host } = await settings("default");
    const strip = q<LitElement>(view, "af-week-strip")!;
    await settle(strip);
    expect(strip.shadowRoot!.querySelectorAll(".d").length).toBeGreaterThan(0);
    expect(strip.shadowRoot!.querySelectorAll(".d.today")).toHaveLength(0);
    host.remove();
  });

  it("names the countdown to the new day and, when spent, when sending works again", async () => {
    const calm = await settings("default");
    expect(q(calm.view, ".countdown")!.textContent!.replace(/\s+/g, " ").trim()).toMatch(/^Neuer Tag in (\d{1,2} Std\.( \d{1,2} Min\.)?|\d{1,2} Min\.|weniger als 1 Min\.)$/);
    calm.host.remove();
    // Spent, the section sentence spells the time left out ("also noch 9 Stunden und 28 Minuten"), never the countdown twice.
    const spent = await settings("budget100");
    expect(q(spent.view, ".countdown")).toBeNull();
    const line = q(spent.view, "af-empty[tier='section']")!.getAttribute("headline")!;
    expect(line).toMatch(
      /^Das Abrufbudget ist aufgebraucht\. Bildwechsel und Senden pausieren bis Mitternacht, also noch (\d+\u00a0Stunden?( und \d+\u00a0Minuten?)?|\d+\u00a0Minuten?|weniger als einer Minute)\.$/,
    );
    expect(text(spent.view)).not.toContain("Senden geht ab");
    spent.host.remove();
  });

  it("subtitles each frame row with generation, online state and battery, never the name or model again", async () => {
    const { view, host } = await settings("default");
    const rows = qa<HTMLElement>(view, ".frame-row");
    const nameOf = (r: HTMLElement): string =>
      [...r.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent)
        .join("")
        .trim();
    const lines = rows.map((r) => [nameOf(r), r.querySelector("[slot='meta'] .facts")?.textContent ?? ""]);
    expect(lines).toEqual([
      ["Büro links", "1. Generation, Online, Akku\u00a052\u00a0%"],
      ["Flur", "1. Generation, Online, Akku\u00a091\u00a0%"],
      ["Sofa", "2. Generation, Online, Akku\u00a084\u00a0%"],
      ["Bett", "2. Generation, Offline"],
    ]);
    for (const r of rows) expect(r.querySelector("[slot='meta']")!.textContent).not.toMatch(/AI Art Frame|V\d/);
    // no middle-dot meta string anywhere in the rendered settings, and no comma next to "und"
    expect(text(view)).not.toMatch(/ · /);
    for (const r of rows) expect(r.querySelector("[slot='meta']")!.textContent).not.toMatch(/, und|und,/);
    host.remove();
  });

  it("builds the frame facts for every state in both languages and leaves out what the frame does not report", () => {
    const f = buildFixture("default", NOW).bootstrap.frames[0]!;
    const make = (info: Partial<typeof f.info>, status: Partial<NonNullable<typeof f.status>> | null) => ({
      ...f,
      info: { ...f.info, ...info },
      status: status === null ? null : { ...f.status!, ...status },
    });
    expect(frameFacts(make({ generation: 1 }, { online: true, battery: 50 }))).toBe("1. Generation, Online, Akku\u00a050\u00a0%");
    expect(frameFacts(make({ generation: 2 }, { online: false, battery: 12 })), "a stale battery reading is left out").toBe("2. Generation, Offline");
    expect(frameFacts(make({ generation: null }, { online: true, battery: 50 }))).toBe("Online, Akku\u00a050\u00a0%");
    expect(frameFacts(make({ generation: 1 }, { online: null, battery: 50 })), "unknown online state, battery still shown").toBe("1. Generation, Akku\u00a050\u00a0%");
    expect(frameFacts(make({ generation: null }, { online: null, battery: null }))).toBe("");
    expect(frameFacts(make({ generation: 1 }, null))).toBe("1. Generation");
    expect(frameFacts(make({ generation: 1, capabilities: { ...f.info.capabilities, battery: "unsupported", online_status: "unsupported" } }, { online: true, battery: 50 }))).toBe("1. Generation");
    setLanguage("en", "24");
    try {
      expect(frameFacts(make({ generation: 2 }, { online: true, battery: 7 }))).toBe("Generation 2, Online, Battery\u00a07%");
      expect(frameFacts(make({ generation: 1 }, { online: false, battery: 7 }))).toBe("Generation 1, Offline");
    } finally {
      setLanguage("de", "24");
    }
  });

  it("has storage as the total and its parts as figures, no proportion bar, and about as a link list", async () => {
    const { view, host } = await settings("default");
    expect(q(view, ".stack"), "a bar of the parts without the free space always reads full").toBeNull();
    expect(qa(view, ".store .swatch")).toHaveLength(0);
    const parts = qa<HTMLElement>(view, ".store-legend li").map((li) => [...li.children].map((c) => c.localName));
    expect(parts).toEqual([
      ["span", "b"],
      ["span", "b"],
      ["span", "b"],
      ["span", "b"],
    ]);
    expect(qa(view, ".store-legend li span").map((x) => x.textContent)).toEqual(["Originale", "Vorbereitete Varianten", "Vorschaubilder", "Papierkorb"]);
    expect(qa(view, ".links a").length).toBeGreaterThanOrEqual(3);
    expect(text(view)).toContain("Art Frame Studio 0.4.2");
    host.remove();
  });
});

async function activity(size: PanelSize) {
  const store = new Store({ now: () => NOW });
  await store.start(createMockTransport({ delayScale: 0, fixture: "default", now: () => NOW }));
  const host = document.createElement("div") as unknown as LitElement;
  const view = document.createElement("af-view-activity") as LitElement & { route: unknown };
  view.route = parseRoute("/activity");
  document.body.append(host as unknown as Node);
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  (host as unknown as HTMLElement).append(view);
  await settle(view);
  return { view, host: host as unknown as HTMLElement };
}

describe("activity filters", () => {
  it("on a wide screen shows the search and two labelled selects on one toolbar, no register, no rule, never a pill", async () => {
    const { view, host } = await activity("wide");
    const toolbar = q<HTMLElement>(view, ".toolbar")!;
    expect([...toolbar.children].map((c) => c.localName)).toEqual(["af-field", "af-filter-select", "af-filter-select"]);
    expect([...toolbar.querySelectorAll("af-filter-select")].map((s) => s.getAttribute("label"))).toEqual(["Ergebnis", "Rahmen"]);
    expect(qa(view, "af-filter-register"), "the registers belong in the sheet of the narrow layout").toHaveLength(0);
    const css = cssOf(view);
    expect(css).not.toMatch(/\.field \+ \.field/);
    expect(css).not.toMatch(/border-radius: 999|--af-radius-pill/);
    expect(q(view, ".tools")).toBeNull();
    host.remove();
  });

  it("shows the reset link only while a filter is active and clears every filter", async () => {
    const { view, host } = await activity("wide");
    expect(q(view, ".toolbar af-button"), "nothing to reset yet").toBeNull();
    const result = qa<HTMLElement>(view, "af-filter-select")[0]!;
    result.dispatchEvent(new CustomEvent("af-change", { detail: "failed", bubbles: true, composed: true }));
    await settle(view);
    const reset = q<HTMLElement>(view, ".toolbar af-button")!;
    expect(reset.getAttribute("variant")).toBe("link");
    expect(reset.textContent).toContain("Filter zurücksetzen");
    reset.click();
    await settle(view);
    expect(q(view, ".toolbar af-button")).toBeNull();
    expect(qa<HTMLElement & { value: string }>(view, "af-filter-select")[0]!.value).toBe("all");
    host.remove();
  });

  it("keeps the legend of a register that does not hide it", async () => {
    const reg = document.createElement("af-filter-register") as unknown as LitElement & Record<string, unknown>;
    Object.assign(reg, { label: "Ergebnis", options: [{ id: "all", label: "Alle" }], value: "all" });
    document.body.append(reg);
    await settle(reg);
    expect(q(reg, ".legend")!.textContent).toBe("Ergebnis");
    reg.remove();
  });

  it("on a phone gives the search the line and the filter an icon button with a count badge", async () => {
    const { view, host } = await activity("narrow");
    const tools = q<HTMLElement>(view, ".tools")!;
    expect([...tools.children].map((c) => c.localName + (c.className ? `.${c.className}` : ""))).toEqual(["af-field.search", "span.filter-btn"]);
    const button = q<HTMLElement & { label: string; icon: string }>(view, ".filter-btn af-icon-button")!;
    expect(button.icon).toBe("sliders");
    expect(button.label).toBe("Filter");
    expect(q(view, ".filter-btn .badge")).toBeNull();
    expect(q(view, ".tools af-button"), "no text button next to the search").toBeNull();
    // Two active filters: the badge counts them and the button names them.
    const sheetRegs = qa<HTMLElement>(view, "af-sheet af-filter-register");
    sheetRegs[0]!.dispatchEvent(new CustomEvent("af-change", { detail: "failed", bubbles: true, composed: true }));
    sheetRegs[1]!.dispatchEvent(new CustomEvent("af-change", { detail: "AA0000000001", bubbles: true, composed: true }));
    await settle(view);
    expect(q(view, ".filter-btn .badge")!.textContent).toBe("2");
    expect(button.label).toBe("Filter, 2 aktiv");
    expect(cssOf(view)).toMatch(/\.tools af-field\.search \{[^}]*flex: 1 1 auto/);
    button.click();
    await settle(view);
    expect(q<HTMLElement & { open: boolean }>(view, "af-sheet")!.open).toBe(true);
    host.remove();
  });
});

describe("schedule editor footer on a phone (DIALOGS-FOOTER)", () => {
  it("puts Abbrechen and Speichern in equal halves that wrap, an error on its own row", async () => {
    const { AfScheduleEditor } = await import("../src/views/schedules/editor");
    const css = ([AfScheduleEditor.styles].flat(Infinity) as { cssText?: string }[])
      .map((x) => x.cssText ?? "")
      .join(" ")
      .replace(/\s+/g, " ");
    const phone = css.slice(css.indexOf("@media (width < 600px) { .actions"));
    expect(phone).toContain(".actions { gap: var(--af-space-3); }");
    for (const rule of [".actions { display: flex; flex-wrap: wrap;", ".actions .err { flex: 1 1 100%;"]) expect(css).toContain(rule);
    expect(phone).toContain(".actions af-button { flex: 1 1 calc((100% - var(--af-space-3)) / 2); min-width: fit-content; }");
  });
});

describe("schedule editor footer at every width (SHEETS-SCHEDULE-EDITOR)", () => {
  for (const size of ["narrow", "medium", "wide"] as const) {
    it(`${size}: a bordered Abbrechen next to the primary Speichern, never a bare text Abbrechen`, async () => {
      const { el } = await editor({ size });
      const buttons = qa<HTMLElement>(el, ".actions af-button");
      expect(buttons.map((b) => b.textContent?.trim())).toEqual(["Abbrechen", "Speichern"]);
      expect(buttons[0]!.getAttribute("variant") ?? "secondary").toBe("secondary");
      expect(buttons[1]!.getAttribute("variant")).toBe("primary");
      el.remove();
    });
  }
});
