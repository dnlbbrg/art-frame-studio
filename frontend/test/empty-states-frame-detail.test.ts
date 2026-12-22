// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BatteryReply, BatteryWhatIf } from "../src/api/contract";
import { sizeContext } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import type { Transport } from "../src/data/transport";
import { setLanguage } from "../src/i18n";
import "../src/views/frames/battery-chart";
import type { AfFrameDetail } from "../src/views/frames/frame-detail";
import "../src/views/frames/frame-detail";

const NOW = Date.UTC(2026, 11, 10, 12);

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});

afterEach(() => {
  setLanguage("de", "24");
  vi.useRealTimers();
  document.body.innerHTML = "";
});

const settle = async (el: { updateComplete: Promise<unknown> }, rounds = 6): Promise<void> => {
  for (let i = 0; i < rounds; i += 1) {
    await el.updateComplete;
    await new Promise((r) => setTimeout(r, 0));
  }
};

async function mount(fixture: string, id: string, opts: { whatIf?: BatteryWhatIf[]; lang?: "de" | "en" } = {}) {
  setLanguage(opts.lang ?? "de", "24");
  const mock = createMockTransport({ delayScale: 0, fixture, now: () => NOW });
  const transport: Transport = {
    ...mock,
    call: (async (type: string, payload: unknown) => {
      const reply = await mock.call(type as never, payload as never);
      if (opts.whatIf && type === "artframe_studio/battery_runtime") return { ...(reply as BatteryReply), what_if: opts.whatIf };
      return reply;
    }) as Transport["call"],
    subscribe: mock.subscribe,
  };
  const store = new Store({ now: () => NOW });
  await store.start(transport);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const el = document.createElement("af-frame-detail") as AfFrameDetail;
  el.deviceId = id;
  (el as unknown as { width: number }).width = 1200;
  host.append(el);
  document.body.append(host);
  await settle(el);
  const navigated: string[] = [];
  el.addEventListener("af-navigate", (e) => navigated.push((e as CustomEvent<string>).detail));
  return { el, store, root: el.shadowRoot!, navigated };
}

const buttonOf = (scope: ParentNode, label: string): HTMLElement | undefined => [...scope.querySelectorAll<HTMLElement>("af-button")].find((b) => b.textContent?.trim() === label);

describe("empty-states-frame-detail", () => {
  it("B3: frame is offline", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const { el, store, root } = await mount("detailOffline", "AA0000000003");
    const notice = root.querySelector('af-notice[tone="danger"]')!;
    expect(notice.getAttribute("text")).toMatch(/^Seit \d{1,2}:\d{2} offline\. Neue Bilder gehen trotzdem raus und erscheinen, sobald sich der Rahmen meldet\.$/);
    const recheck = buttonOf(notice, "Erneut prüfen")!;
    expect(recheck.getAttribute("variant")).toBe("secondary");
    expect(recheck.getAttribute("icon")).toBe("rotate");
    expect(root.querySelector(".notice.danger")).toBeNull();
    // the start of the outage with its day, not the latest poll
    store.frame("AA0000000003")!.status!.offline_since = new Date(2026, 11, 8, 3, 29).toISOString();
    el.requestUpdate();
    await settle(el);
    expect(root.querySelector('af-notice[tone="danger"]')!.getAttribute("text")).toMatch(/^Seit Dienstag, 3:29 offline\./);
  });

  it("B3: offline notice in English", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const { root } = await mount("detailOffline", "AA0000000003", { lang: "en" });
    expect(root.querySelector('af-notice[tone="danger"]')!.getAttribute("text")).toMatch(/^Offline since \d{1,2}:\d{2}\. New images still go out and appear as soon as the frame checks in\.$/);
    expect(buttonOf(root.querySelector('af-notice[tone="danger"]')!, "Check again")).toBeTruthy();
  });

  it("B4: frame has never reported an image", async () => {
    const { el, root } = await mount("detailNeverReported", "AA0000000002");
    const album = (el as unknown as { album: { capacity: number } }).album;
    (el as unknown as { album: unknown }).album = { status: "ready", entries: [], capacity: album.capacity };
    await settle(el);
    const empty = root.querySelector("af-empty.never")!;
    expect(empty.getAttribute("headline")).toBe("Noch kein Bild gemeldet");
    expect(empty.getAttribute("text")).toMatch(/^Flur ist verbunden, die SwitchBot-Cloud kennt aber noch kein Bild auf ihm\./);
    expect(empty.getAttribute("hint")).toBeNull();
    const slots = root.querySelector("section.sec af-frame-album ~ af-empty.slots")!;
    expect(slots.getAttribute("headline")).toMatch(/^Noch kein Bild gespeichert\. Jedes gesendete Bild belegt einen der \d+\u00a0Plätze\.$/);
    const send = buttonOf(empty, "Bild senden")!;
    expect(send.getAttribute("variant")).toBe("primary");
    expect(root.querySelectorAll('af-button[variant="primary"]')).toHaveLength(1);
    // no battery value before the first report, the frame itself stays and holds no image
    expect(root.querySelector(".facts .fact af-icon")).toBeNull();
    expect(root.querySelector("af-frame")!.getAttribute("state")).toBe("empty");
    expect(root.querySelector("af-frame")!.getAttribute("src")).toBe("");
    // one send button: the control bar holds no second picker button
    expect(root.querySelector(".control .pick")).toBeNull();
    send.click();
    await el.updateComplete;
    expect(root.querySelector("af-frame-picker")!.hasAttribute("open")).toBe(true);
    // the history says the same, with the frame's name
    expect(root.querySelector('af-empty[tier="section"]:not(.slots)')!.getAttribute("headline")).toBe("Noch nichts an Flur gesendet. Danach steht hier jeder Auftrag mit seiner Dauer.");
  });

  it("B4: the slots sentence is not shown once the album holds images", async () => {
    const { el, root } = await mount("detailNeverReported", "AA0000000002");
    expect((el as unknown as { album: { entries: unknown[] } }).album.entries.length).toBeGreaterThan(0);
    expect(root.querySelector("af-empty.slots")).toBeNull();
    expect(root.querySelector("af-empty.never")!.getAttribute("hint")).toBeNull();
  });

  it("B4: never reported in English", async () => {
    const { root } = await mount("detailNeverReported", "AA0000000002", { lang: "en" });
    expect(root.querySelector("af-empty.never")!.getAttribute("headline")).toBe("No image reported yet");
    expect(buttonOf(root, "Send an image")).toBeTruthy();
  });

  it("B5: Gen 1 report may be stale", async () => {
    const { root } = await mount("default", "AA0000000002");
    const notice = root.querySelector('af-notice[tone="neutral"]')!;
    expect(notice.getAttribute("text")).toMatch(/^Die Cloud hat dieses Bild gemeldet\. Die eigene Diashow des Rahmens kann es seitdem gewechselt haben\.$/);
    const recheck = buttonOf(notice, "Erneut prüfen")!;
    expect(recheck.getAttribute("variant")).toBe("secondary");
    expect(recheck.getAttribute("icon")).toBe("rotate");
  });

  it("B5: a Gen 2 frame has no stale notice", async () => {
    const { root } = await mount("default", "AA0000000003");
    expect(root.querySelector('af-notice[tone="neutral"]:not(.temporary):not(.schedule-paused)')).toBeNull();
  });

  it("B6: SwitchBot app slideshow is running", async () => {
    const { root } = await mount("detailSlideshow", "AA0000000003");
    // the notice now lives in the "Diashow" section, once
    const shows = root.querySelector("af-frame-shows")!.shadowRoot!;
    const notice = shows.querySelector('af-notice[tone="warning"]')!;
    expect(notice.getAttribute("text")).toBe("Die eigene Diashow des Rahmens läuft. Stell sie in der SwitchBot-App auf Statisch, sonst wechseln beide.");
    expect(root.querySelectorAll('af-notice[tone="warning"]')).toHaveLength(0);
  });

  it("B7: frame is removed or unknown", async () => {
    const { root, navigated } = await mount("default", "AA9999999999");
    const empty = root.querySelector("af-empty")!;
    expect(empty.getAttribute("headline")).toBe("Diesen Rahmen gibt es nicht mehr");
    expect(empty.getAttribute("text")).toBe("Er ist nicht mehr in deinem SwitchBot-Konto. Seine Bilder bleiben in deiner Bibliothek.");
    expect(empty.hasAttribute("mark")).toBe(false);
    const back = buttonOf(empty, "Zu den Rahmen")!;
    expect(back.getAttribute("variant")).toBe("primary");
    back.click();
    expect(navigated[0]).toMatch(/\/frames$/);
  });

  it("B7: unknown frame in English", async () => {
    const { root } = await mount("default", "AA9999999999", { lang: "en" });
    expect(root.querySelector("af-empty")!.getAttribute("headline")).toBe("This frame no longer exists");
  });

  it("B8: history is empty and the frame shows an image", async () => {
    const { root } = await mount("detailEmptyHistory", "AA0000000002");
    expect(root.querySelector("h2")).toBeTruthy();
    const empty = root.querySelector('af-empty[tier="section"]')!;
    expect(empty.getAttribute("headline")).toBe("Noch nichts an diesen Rahmen gesendet. Danach steht hier jeder Auftrag mit seiner Dauer.");
    expect(empty.querySelector("af-button")).toBeNull();
    expect(root.querySelector("af-empty.never")).toBeNull();
  });

  it("B8: history empty in English", async () => {
    const { root } = await mount("detailEmptyHistory", "AA0000000002", { lang: "en" });
    expect(root.querySelector('af-empty[tier="section"]')!.getAttribute("headline")).toBe("Nothing sent to this frame yet. Afterwards every job shows here with how long it took.");
  });

  it("B9: history is empty and the first job is running", async () => {
    const { root } = await mount("detailFirstJob", "AA0000000002");
    expect(root.querySelector('af-empty[tier="section"]')!.getAttribute("headline")).toBe("Der erste Auftrag läuft oben. Sobald er fertig ist, steht er hier.");
  });

  it("battery list: rows, the current mark and the bounds sentence", async () => {
    const whatIf: BatteryWhatIf[] = [
      { per_day: 96, days_low: 9.66, days_high: 15.81, method: "split", capped: false, current: false },
      { per_day: 12, days_low: 66.36, days_high: 71.28, method: "split", capped: false, current: true },
      { per_day: 1, days_low: 114.47, days_high: null, method: "bounds", capped: false, current: false },
    ];
    const { root } = await mount("battery", "AA0000000001", { whatIf });
    const list = root.querySelector("af-battery-what-if") as HTMLElement & { updateComplete: Promise<unknown> };
    await list.updateComplete;
    const lr = list.shadowRoot!;
    expect(lr.querySelector("h3")!.textContent).toBe("Bei einem anderen Wechsel");
    const rows = [...lr.querySelectorAll("li")];
    // the slower rate with only a bound repeats the cautious end, so its row is left out and the sentence says it
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.classList.contains("current"))).toHaveLength(1);
    expect(rows[1]!.textContent).toContain("eingestellt");
    expect(rows[0]!.textContent).not.toContain("eingestellt");
    expect(lr.querySelector("p")!.textContent).toMatch(/^Büro links wechselt jeden Tag gleich oft\./);
  });

  it("battery list: hidden when what_if is empty", async () => {
    const { root } = await mount("battery", "AA0000000004", { whatIf: [] });
    const list = root.querySelector("af-battery-what-if") as HTMLElement & { updateComplete: Promise<unknown> };
    await list.updateComplete;
    expect(list.shadowRoot!.querySelector("h3")).toBeNull();
    expect(list.shadowRoot!.querySelector("li")).toBeNull();
    // no box, so no margin (:host([hidden]) is display none)
    expect(list.hasAttribute("hidden")).toBe(true);
  });

  it("battery list: no bounds sentence while every row has a split", async () => {
    const whatIf: BatteryWhatIf[] = [{ per_day: 12, days_low: 66.36, days_high: 71.28, method: "split", capped: false, current: true }];
    const { root } = await mount("battery", "AA0000000001", { whatIf });
    const list = root.querySelector("af-battery-what-if") as HTMLElement & { updateComplete: Promise<unknown> };
    await list.updateComplete;
    expect(list.shadowRoot!.querySelectorAll("li")).toHaveLength(1);
    expect(list.shadowRoot!.querySelector("p")).toBeNull();
  });
});
