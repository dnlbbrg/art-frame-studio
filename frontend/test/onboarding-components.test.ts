// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { DeliveryEntry, DeliveryPhase, FrameEntry } from "../src/api/contract";
import type { FixtureName } from "../src/data/fixtures";
import type { Store } from "../src/data/store";
import { formatClock, setLanguage } from "../src/i18n";
import { baseStyles } from "../src/styles/base";
import { SHIFT } from "../src/styles/motion";
import type { AfObFrameSetup } from "../src/views/onboarding/ob-frame-setup";
import type { AfObJourney } from "../src/views/onboarding/ob-journey";

import { rig, text, view } from "./helpers/onboarding-rig";

describe("first run: one state vocabulary", () => {
  it("calls an offline frame offline since a time, the way the wall does, never asleep", async () => {
    const { store, host } = await rig("default");
    const frame = structuredClone(store.state.frames[0]) as FrameEntry;
    frame.status = { ...frame.status!, online: false, observed_at: new Date().toISOString() };
    const card = document.createElement("af-ob-frame-setup") as AfObFrameSetup;
    card.entry = frame;
    host.append(card);
    await card.updateComplete;
    expect(text(card)).toContain(`Offline seit ${formatClock(frame.status.observed_at)}`);
    expect(text(card)).not.toContain("Schläft");
    // the notice closes the card: the field rows start at the same height as in an online card
    const kids = [...card.shadowRoot!.querySelector("article")!.children].map((c) => c.localName + "." + c.className);
    expect(kids.at(-1)).toBe("div.foot");
    expect(kids.indexOf("af-field.")).toBeLessThan(kids.indexOf("div.foot"));
  });
});

describe("first run: frame card state line", () => {
  async function card(fixture: FixtureName, index: number, patch: (f: FrameEntry) => void = () => undefined): Promise<AfObFrameSetup> {
    const { store, host } = await rig(fixture);
    const frame = structuredClone(store.state.frames[index]) as FrameEntry;
    patch(frame);
    const el = document.createElement("af-ob-frame-setup") as AfObFrameSetup;
    el.entry = frame;
    host.append(el);
    await el.updateComplete;
    return el;
  }
  const parts = (el: AfObFrameSetup) => {
    const head = el.shadowRoot!.querySelector(".head")!;
    const state = head.querySelector(".state")!;
    return {
      head: [...head.children].map((c) => c.className),
      state: [...state.children].map((c) => c.className.trim()),
      text: state.querySelector(".line .text")?.textContent?.trim() ?? "",
      battery: state.querySelector(".battery")?.textContent?.trim() ?? null,
    };
  };
  const NN = "\u00a0";

  // Gen 1 reports through the cloud (long line), Gen 2 shows its image, an unknown model shows no battery
  it.each([
    ["Gen 1, cloud reported", "firstrun", 0, /^Gemeldet \d{1,2}:\d\d$/, `52${NN}%`, ""],
    ["Gen 1, second frame", "firstrun", 1, /^Gemeldet \d{1,2}:\d\d$/, `91${NN}%`, ""],
    ["Gen 2, shown", "firstrun", 2, /.+/, `84${NN}%`, ""],
    ["Gen 2, low battery and offline", "firstrun", 3, /^Offline seit/, `12${NN}%`, "low"],
    ["unknown model without battery", "unknown", 4, /.+/, null, ""],
  ] as const)("%s: the state text and the battery sit in parts of their own", async (_, fixture, index, text, battery, low) => {
    const el = await card(fixture, index);
    const p = parts(el);
    expect(p.head).toEqual(["model", "state"]);
    expect(p.text).toMatch(text);
    expect(p.battery?.replace(/\s+/g, "") ?? null).toBe(battery?.replace(/\s+/g, "") ?? null);
    expect(p.state).toEqual(battery === null ? ["line"] : ["line", `battery ${low}`.trim()]);
  });

  it("lets the state wrap inside the card and puts the battery on its own line", () => {
    const css = (customElements.get("af-ob-frame-setup") as unknown as { styles: { cssText: string }[] }).styles.map((x) => x.cssText).join("");
    const rule = (selector: string): string =>
      css
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .split("}")
        .map((block) => block.split("{"))
        .find(([sel]) => sel?.trim() === selector)?.[1] ?? "";
    expect(rule(".state")).toMatch(/flex-wrap:\s*wrap/);
    expect(rule(".state")).toMatch(/min-width:\s*0/);
    expect(rule(".state")).toMatch(/flex:\s*1 1 auto/);
    expect(rule(".state")).not.toMatch(/flex:\s*none/);
    expect(rule(".line")).toMatch(/min-width:\s*0/);
    expect(rule(".text")).toMatch(/min-width:\s*0/);
    expect(rule(".battery")).toMatch(/flex:\s*1 0 100%/);
  });
});

describe("first run: frames chapter", () => {
  it("keeps one intro sentence and explains name, mounting and size inside each card, not in a block of mini-headings", async () => {
    const el = await view("default", "frames");
    expect(el.shadowRoot?.querySelector(".intro dl, .intro .tips")).toBeNull();
    const cards = [...(el.shadowRoot?.querySelectorAll("af-ob-frame-setup") ?? [])];
    expect(cards.length).toBeGreaterThan(1);
    for (const card of cards) {
      expect(card.shadowRoot!.querySelector("af-field")?.getAttribute("helper")).toContain("Über dem Sofa");
      const helpers = [...card.shadowRoot!.querySelectorAll("p.helper")].map((p) => p.textContent ?? "");
      expect(helpers).toEqual(["Voreingestellt sind 13,3\u00a0Zoll."]);
    }
    expect(el.shadowRoot!.querySelectorAll(".fact.notes").length).toBe(1);
    expect(el.shadowRoot!.querySelector(".fact.notes")?.textContent).toContain("Kopfüber montiert");
  });

  it("shows the closing wall at full strength: a non-interactive stage there is a picture, not a disabled control", async () => {
    const el = await view("firstrun", "done");
    const stage = el.shadowRoot!.querySelector(".end af-wall-stage") as HTMLElement & { interactive: boolean };
    expect(stage).not.toBeNull();
    expect(stage.interactive).toBe(false);
    const viewCss = (el.constructor as unknown as { styles: { cssText: string }[] }).styles.map((x) => x.cssText).join("");
    expect(viewCss).toMatch(/\.end af-wall-stage \{[^}]*--af-disabled-opacity: 1/);
  });

  it("keeps every card's content inside its border: one shrinkable column, cards wide enough for three sizes", async () => {
    const el = await view("default", "frames");
    const card = el.shadowRoot!.querySelector("af-ob-frame-setup")!;
    const cardCss = (card.constructor as unknown as { styles: { cssText: string }[] }).styles.map((x) => x.cssText).join("");
    expect(cardCss).toMatch(/article \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    const viewCss = (el.constructor as unknown as { styles: { cssText: string }[] }).styles.map((x) => x.cssText).join("");
    expect(viewCss, "auto-fill: a lone frame keeps card width").toMatch(/\.cards \{[^}]*repeat\(auto-fill, minmax\(min\(100%, var\(--af-popover-max\)\), 1fr\)/);
  });

  it("slides each frame card in by the sibling shift, with a real transform", async () => {
    const seen: Keyframe[][] = [];
    const proto = Element.prototype as unknown as { animate?: unknown };
    const before = proto.animate;
    proto.animate = (kf: Keyframe[]) => {
      seen.push(kf);
      return { finished: Promise.resolve() };
    };
    try {
      const el = await view("default", "frames");
      await new Promise((r) => setTimeout(r, 0));
      await el.updateComplete;
      await new Promise((r) => setTimeout(r, 0));
      const slides = seen.filter((kf) => String(kf[0]?.transform).startsWith("translateY"));
      expect(slides.length).toBeGreaterThan(1);
      for (const kf of slides) expect(kf[0]!.transform).toBe(`translateY(${SHIFT.sibling}px)`);
    } finally {
      proto.animate = before;
    }
  });
});

describe("first run: image journey timer", () => {
  const NN = "\u00a0";
  const NB = "\u00a0";
  async function mount(phase: DeliveryPhase, ageS: number, error: string | null): Promise<AfObJourney> {
    const { store, host } = await rig("default");
    const created = Date.now() - ageS * 1000;
    const frame = store.state.frames[0] as FrameEntry;
    const delivery: DeliveryEntry = {
      id: "d1",
      device_id: frame.info.device_id,
      image_id: "i1",
      variant_key: "v",
      priority: 0,
      phase,
      created_at: new Date(created).toISOString(),
      updated_at: new Date(created + ageS * 1000).toISOString(),
      source: "manual",
      fit: "cover",
      temporary_seconds: null,
      error,
      timings: {},
      image_title: "Seerosen",
      image_thumb_url: null,
      image_avg_color: null,
    };
    const el = document.createElement("af-ob-journey") as AfObJourney;
    el.delivery = delivery;
    el.frame = frame;
    host.append(el);
    await el.updateComplete;
    return el;
  }
  async function journey(phase: DeliveryPhase, ageS = 7, lang: "de" | "en" = "de"): Promise<string> {
    setLanguage(lang);
    const el = await mount(phase, ageS, phase === "failed" ? "timeout" : null);
    const timer = el.shadowRoot?.querySelector(".timer")?.textContent?.trim() ?? "";
    setLanguage("de");
    return timer;
  }

  it("ticks finished steps with the system check icon and says an unconfirmed ending as a warning notice", async () => {
    const shown = await mount("shown", 7, null);
    const ticks = [...(shown.shadowRoot?.querySelectorAll("li.done .mark af-icon.tick") ?? [])];
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks.every((i) => i.getAttribute("name") === "check")).toBe(true);
    expect(shown.shadowRoot?.querySelector(".mark svg")).toBeNull();
    const waiting = await mount("unconfirmed", 7, null);
    const notice = waiting.shadowRoot?.querySelector("af-notice");
    expect(notice?.getAttribute("tone")).toBe("warning");
    expect(notice?.getAttribute("text")).toContain("E-Ink");
  });

  // the known reasons that name the frame read with its name, never with a gap where it belongs
  it.each([
    ["frame_full", "Das Album auf {frame} ist voll."],
    ["budget: daily share of 400 requests used", "Das Abrufbudget für heute war aufgebraucht. {frame} zeigt weiter das vorige Bild."],
    ["auth", "SwitchBot hat die Anmeldung abgelehnt. {frame} zeigt weiter das vorige Bild."],
  ] as const)("names the frame in the failure line for %s", async (error, start) => {
    const el = await mount("failed", 7, error);
    const name = el.frame.info.name;
    expect(name.length).toBeGreaterThan(0);
    // the failure is the system notice in the danger tone, never a hand-drawn note
    const notice = el.shadowRoot?.querySelector("af-notice");
    expect(notice?.getAttribute("tone")).toBe("danger");
    expect(el.shadowRoot?.querySelector(".note, svg")).toBeNull();
    const line = notice?.getAttribute("text")?.trim() ?? "";
    expect(line.startsWith(start.replace("{frame}", name))).toBe(true);
    expect(line).not.toMatch(/ {2}|^ | \.|auf {1,2}ist|Das hat nicht geklappt/);
  });

  it("marks the failed step with the error icon and colour, ticks the finished ones and keeps later ones numbered", async () => {
    const el = await mount("failed", 7, "frame_full");
    const root = el.shadowRoot!;
    const failed = root.querySelectorAll("li.failed");
    expect(failed.length).toBe(1);
    expect(failed[0]!.querySelector(".mark af-icon")?.getAttribute("name")).toBe("alert");
    const css = (customElements.get("af-ob-journey") as unknown as { styles: { cssText: string }[] }).styles.map((x) => x.cssText).join("");
    expect(css).toMatch(/li\.failed \.mark\s*\{[^}]*var\(--af-danger\)/);
    expect(css).toMatch(/li\.failed \.line\s*\{[^}]*var\(--af-danger-text\)/);
    const items = [...root.querySelectorAll("li")];
    const at = items.indexOf(failed[0] as HTMLLIElement);
    items.slice(0, at).forEach((li) => expect(li.querySelector(".mark af-icon")?.getAttribute("name")).toBe("check"));
    items.slice(at + 1).forEach((li) => expect(li.querySelector(".mark")?.textContent?.trim()).toMatch(/^\d$/));
  });

  it("tells the phases once: the bar under the title carries no second set of words", async () => {
    const { store, host } = await rig("default");
    const frame = store.state.frames[0] as FrameEntry;
    const el = document.createElement("af-ob-journey") as AfObJourney;
    el.delivery = { ...store.state.deliveries[0]!, device_id: frame.info.device_id, phase: "uploading" };
    el.frame = frame;
    host.append(el);
    await el.updateComplete;
    const bar = el.shadowRoot?.querySelector("af-delivery-progress");
    expect(bar?.hasAttribute("no-labels")).toBe(true);
    await (bar as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    const label = bar?.shadowRoot?.querySelector(".label") as HTMLElement;
    expect(getComputedStyle(label).display).toBe("none");
    expect(text(el)).toContain("Wird übertragen");
  });

  it("draws every finished phase alike; only the arrival has its own colour", () => {
    const styles = (customElements.get("af-delivery-progress") as unknown as { styles: { cssText: string }[] }).styles;
    const rules =
      styles
        .map((x) => x.cssText)
        .join("")
        .match(/[^{}]*state-done[^{}]*\{[^}]*\}/g) ?? [];
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.filter((r) => /--seg/.test(r) && /seg-(?!shown)/.test(r.split("{")[0]!))).toEqual([]);
  });

  it("says the image arrived once it is shown, not that it is still on the way", async () => {
    expect(await journey("shown")).toBe(`Nach 7${NN}s angekommen`);
  });

  it("says the journey stopped when it failed", async () => {
    expect(await journey("failed")).toBe(`Nach 7${NN}s abgebrochen`);
  });

  // the elapsed time carries its unit like the tickets do, so "0:07" never reads as a clock time;
  // the one span format: seconds, then minutes, then hours and minutes (never "1:05 min")
  it.each([
    ["queued", 7, "de", `7${NN}s unterwegs`],
    ["uploading", 65, "de", `1${NB}Min. unterwegs`],
    ["confirming", 3729, "de", `1${NB}Std. 2${NB}Min. unterwegs`],
    ["shown", 65, "de", `Nach 1${NB}Min. angekommen`],
    ["unconfirmed", 3729, "de", `Nach 1${NB}Std. 2${NB}Min. ohne Rückmeldung`],
    ["failed", 65, "de", `Nach 1${NB}Min. abgebrochen`],
    ["uploading", 7, "en", `7${NN}s on the way`],
    ["shown", 65, "en", `Arrived after 1${NB}min`],
    ["unconfirmed", 7, "en", `No word after 7${NN}s`],
    ["failed", 3729, "en", `Stopped after 1${NB}h 2${NB}min`],
  ] as const)("%s after %i s in %s reads %s", async (phase, ageS, lang, expected) => {
    expect(await journey(phase, ageS, lang)).toBe(expected);
  });
});

describe("first run: automation card", () => {
  it("says the budget is used up when it is, not that it gets tight", async () => {
    const el = await view("budget100", "automation");
    expect(text(el)).toContain("Das Abrufbudget für heute ist aufgebraucht");
    expect(text(el)).not.toContain("Das wird knapp");
  });

  it("names the meter's parts like Settings does", async () => {
    const el = await view("default", "automation");
    const legend = el.shadowRoot?.querySelector(".legend")?.textContent ?? "";
    expect(legend).toContain("Heute genutzt");
    expect(legend).toContain("Diese Diashow");
    expect(legend).toContain("bis Mitternacht etwa");
    expect(legend).toContain("Reserve für Befehle");
  });

  it("lists schedule targets as radio rows with their full names, not a segmented control", async () => {
    const el = await view("default", "automation");
    const group = el.shadowRoot?.querySelector('[aria-labelledby="for-label"]');
    expect(group?.getAttribute("role")).toBe("radiogroup");
    expect(group?.querySelectorAll("af-list-item[radio]").length).toBeGreaterThan(1);
    expect(el.shadowRoot?.querySelectorAll("af-segmented").length).toBe(1);
  });

  it("marks links to the docs with the external glyph, never the send glyph", async () => {
    const el = await view("default", "automation");
    // every docs link is the shared help link (af-help text) with the external glyph, never a hand-rolled anchor
    expect(el.shadowRoot?.querySelector("a.help")).toBeNull();
    const helps = [...(el.shadowRoot?.querySelectorAll("af-help[text]") ?? [])] as (HTMLElement & { updateComplete: Promise<boolean> })[];
    expect(helps.length).toBeGreaterThan(0);
    await Promise.all(helps.map((h) => h.updateComplete));
    for (const h of helps) {
      const a = h.shadowRoot!.querySelector("a")!;
      expect(a.querySelector("af-icon")?.getAttribute("name")).toBe("external");
      // a docs link opens a new tab, so the panel stays where it is
      expect(a.target).toBe("_blank");
      expect(a.rel).toContain("noopener");
    }
  });
});

describe("first run: quick schedule sentence", () => {
  it("names the album as an album and the default wall by its frames, at 7 Uhr", async () => {
    const el = await view("firstrun", "automation");
    const sentence = el.shadowRoot?.querySelector(".sentence")?.textContent?.trim() ?? "";
    expect(sentence).toMatch(/^Jeden Morgen um 7 Uhr ein neues Bild aus dem Album „[^“]+“ auf allen vier Rahmen\.$/);
    expect(sentence).not.toContain("Alle Rahmen");
  });
});

describe("first run: walls chapter", () => {
  it("offers an own photo as a fifth background; the upload becomes this wall's photo", async () => {
    const el = await view("firstrun", "walls");
    const store = (el as unknown as { store: { value: Store } }).store.value;
    const own = el.shadowRoot?.querySelector<HTMLElement>('[slot="extra"] af-thumb.own');
    expect(own?.textContent).toContain("Eigenes Foto");
    const picker = el.shadowRoot?.querySelector("af-wall-backgrounds");
    await picker?.updateComplete;
    const slot = picker?.shadowRoot?.querySelector<HTMLSlotElement>('slot[name="extra"]');
    expect(slot?.assignedElements().some((n) => n.contains(own!))).toBe(true);
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], "flur.jpg", { type: "image/jpeg" });
    const input = el.shadowRoot?.querySelector<HTMLInputElement>("input.bg-file")!;
    Object.defineProperty(input, "files", { value: [file] });
    input.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(store.state.places[0]?.background_id).toMatch(/^custom-/));
    expect(store.state.backgrounds.some((b) => !b.shipped)).toBe(true);
  });

  it("says in plain words why a file is no wall photo", async () => {
    const el = await view("firstrun", "walls");
    const input = el.shadowRoot?.querySelector<HTMLInputElement>("input.bg-file")!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "notiz.txt", { type: "text/plain" })] });
    input.dispatchEvent(new Event("change"));
    await el.updateComplete;
    expect(el.shadowRoot?.querySelector("af-notice")?.getAttribute("text")).toContain("Nimm ein JPEG, PNG, WebP oder HEIC");
  });
});

describe("first run: the dock leaves the journey's delivery out", () => {
  it("hosts the delivery while the journey shows it and hands it back on leaving", async () => {
    const el = await view("default", "image");
    const store = (el as unknown as { store: { value: Store } }).store.value;
    const id = store.dockDeliveries()[0]!.id;
    (el as unknown as { deliveryId: string }).deliveryId = id;
    await el.updateComplete;
    expect(el.shadowRoot?.querySelector("af-ob-journey")).not.toBeNull();
    expect(store.state.hosted).toBe(id);
    expect(store.dockDeliveries().some((d) => d.id === id)).toBe(false);
    el.remove();
    expect(store.state.hosted).toBe("");
    expect(store.dockDeliveries().some((d) => d.id === id)).toBe(true);
  });
});

describe("first run: image chapter", () => {
  it("names the missing connection once, next to the disabled button, not again above the grid", async () => {
    const el = await view("lost", "image", false);
    expect(el.shadowRoot?.querySelector(".note")).toBeNull();
    expect(text(el).split("Keine Verbindung zu Home Assistant").length - 1).toBe(1);
  });
});

describe("first run: frames step header and button", () => {
  it("titles the toolbar Einrichtung without an eyebrow and says Weiter zur Wand", async () => {
    const el = await view("default", "frames");
    const root = el.shadowRoot as ShadowRoot;
    expect(root.querySelector(".stepline")?.textContent?.trim()).toBe("Einrichtung");
    expect(root.querySelector(".intro .label")).toBeNull();
    expect(root.querySelector(".foot .next")?.textContent?.trim()).toBe("Weiter zur Wand");
  });
});

describe("first run: closing screen", () => {
  it("does not repeat the headline in the step line", async () => {
    const el = await view("default", "done");
    expect(el.shadowRoot?.querySelector(".stepline")?.textContent?.trim()).toBe("");
  });
});

describe("first run: shared components instead of local controls", () => {
  const css = (): string =>
    (customElements.get("af-view-onboarding") as unknown as { styles: { cssText: string }[] }).styles
      .map((x) => x.cssText)
      .join("")
      .replace(/\/\*[\s\S]*?\*\//g, "");

  it("marks exactly one image tile selected through af-thumb and moves the mark on activation", async () => {
    const el = await view("default", "image");
    await new Promise((r) => setTimeout(r, 0));
    await el.updateComplete;
    const tiles = (): HTMLElement[] => [...(el.shadowRoot?.querySelectorAll<HTMLElement>("af-thumb[radio]") ?? [])];
    expect(tiles().length).toBeGreaterThan(1);
    tiles()[1]!.click();
    await el.updateComplete;
    await Promise.all(tiles().map((x) => (x as unknown as { updateComplete: Promise<unknown> }).updateComplete));
    expect(tiles().map((x) => x.getAttribute("aria-checked"))).toEqual(tiles().map((_, i) => String(i === 1)));
    tiles()[0]!.click();
    await el.updateComplete;
    await Promise.all(tiles().map((x) => (x as unknown as { updateComplete: Promise<unknown> }).updateComplete));
    expect(tiles()[0]!.getAttribute("aria-checked")).toBe("true");
    expect(tiles()[1]!.getAttribute("aria-checked")).toBe("false");
  });

  it("lists the target frames as radio rows of af-list-item and no local tile, target or ring rule remains", async () => {
    const el = await view("default", "image");
    expect(el.shadowRoot?.querySelectorAll(".targets af-list-item[radio]").length).toBeGreaterThan(1);
    expect(css()).not.toMatch(/\.tile\b|\.target\b|\.radio\b|\.badge\b/);
  });

  it("draws the chapter register with af-segmented-nav in steps mode, one step current", async () => {
    const el = await view("default", "walls");
    const nav = el.shadowRoot?.querySelector<HTMLElement & { items: { id: string }[]; value: string }>("af-segmented-nav.register");
    expect(nav?.getAttribute("mode")).toBe("steps");
    expect(nav?.items.map((i) => i.id)).toEqual(["frames", "walls", "image", "automation"]);
    expect(nav?.value).toBe("walls");
    expect(css()).not.toMatch(/\.register button/);
  });

  it("gives the upload tile an ink border on hover and no wash", () => {
    const hover = css().match(/\.upload:hover[^{]*\{([^}]*)\}/)?.[1] ?? "";
    expect(hover).toMatch(/border-color:\s*var\(--af-text\)/);
    expect(hover).not.toMatch(/background/);
  });

  it("keeps hover, pressed and disabled states on the own photo tile", () => {
    const own = css();
    expect(own).toMatch(/\.own:hover:not\(\[disabled\]\) \.own-zone\s*\{[^}]*background:\s*var\(--af-layer-hover\)/);
    expect(own).toMatch(/\.own:active:not\(\[disabled\]\) \.own-zone\s*\{[^}]*background:\s*var\(--af-layer-pressed\)/);
    expect(own).toMatch(/\.own\[disabled\]:not\(\[aria-busy="true"\]\) \.own-zone\s*\{[^}]*opacity:\s*var\(--af-disabled-opacity\)/);
  });

  it("disables the upload tile while uploading or offline, undimmed and still while busy, like the base button", async () => {
    const up = async (connected: boolean) => (await view("default", "image", connected)).shadowRoot!.querySelector<HTMLElement>("af-thumb.upload")!;
    expect((await up(true)).hasAttribute("disabled")).toBe(false);
    expect((await up(false)).hasAttribute("disabled")).toBe(true);
    const el = await view("default", "image");
    (el as unknown as { uploadProgress: number }).uploadProgress = 0.3;
    await el.updateComplete;
    const busy = el.shadowRoot!.querySelector<HTMLElement>("af-thumb.upload")!;
    expect(busy.hasAttribute("disabled")).toBe(true);
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(css()).toMatch(/\.upload\[aria-busy="true"\]\s*\{[^}]*opacity:\s*1/);
    expect(css()).toMatch(/\.upload:active:not\(\[disabled\]\) \.upload-face\s*\{[^}]*layer-pressed/);
  });

  it("sends with the primary button, never the retired send variant", async () => {
    const el = await view("default", "image");
    const variants = [...(el.shadowRoot?.querySelectorAll("af-button") ?? [])].map((b) => b.getAttribute("variant"));
    expect(variants).toContain("primary");
    expect(variants).not.toContain("send");
  });
});

describe("first run: frames chapter grouped by room", () => {
  it("names the rooms and floors taken from Home Assistant and heads each room", async () => {
    const el = await view("housetidy", "frames");
    const headings = [...(el.shadowRoot?.querySelectorAll(".room h3") ?? [])].map((h) => h.textContent?.trim());
    expect(headings.length).toBeGreaterThan(1);
    expect(text(el)).toMatch(/\d+ Räume? (auf \d+ Etagen? )?aus Home Assistant übernommen\./);
    expect(text(el)).toMatch(/Deine \d+ Rahmen sind da/);
    expect(el.shadowRoot?.querySelectorAll("af-ob-frame-setup").length).toBe((el as unknown as { store: { value: Store } }).store.value.state.frames.length);
  });

  it("heads each floor once with its rooms under it", async () => {
    const el = await view("housetidy", "frames");
    const floors = [...(el.shadowRoot?.querySelectorAll(".floor-section > .floor-heading") ?? [])];
    expect(floors.length).toBeGreaterThan(0);
    for (const f of floors) expect(f.parentElement?.querySelectorAll(":scope > .room").length).toBeGreaterThan(0);
  });

  it("says the frames start without a room when no area is assigned, with no room headings", async () => {
    const el = await view("housenone", "frames");
    expect(el.shadowRoot?.querySelectorAll(".room h3, .floor-heading").length).toBe(0);
    expect(text(el)).toContain("In Home Assistant sind noch keine Bereiche zugeordnet");
  });
});

describe("first run: styles come from tokens", () => {
  it("writes no raw pixel length, 50% radius or place tab button in the view, the journey or the frame card", () => {
    for (const tag of ["af-view-onboarding", "af-ob-journey", "af-ob-frame-setup"]) {
      const css = (customElements.get(tag) as unknown as { styles: { cssText: string }[] }).styles
        .filter((x) => x !== baseStyles)
        .map((x) => x.cssText)
        .join("")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      expect(css, tag).not.toMatch(/\b\d+(\.\d+)?px\b/);
      expect(css, tag).not.toMatch(/border-radius:\s*50%/);
      expect(css, tag).not.toMatch(/\.place-tab/);
    }
  });
});
