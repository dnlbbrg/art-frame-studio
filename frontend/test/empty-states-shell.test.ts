// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { render } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeliveryEntry } from "../src/api/contract";
import { AfDeliveryProgress } from "../src/components/af-delivery-progress";
import type { AfTicket } from "../src/components/af-ticket";
import "../src/components/af-ticket";
import { AfRouterOutlet } from "../src/components/af-router-outlet";
import { ArtframeStudioPanel } from "../src/app-shell";
import { ownsDock, parseRoute } from "../src/nav";
import { phaseLabel, phaseText } from "../src/data/delivery";
import type { FixtureName } from "../src/data/fixtures";
import { sizeContext } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { countdownText, setLanguage, t } from "../src/i18n";
import "../src/views/placeholder-view";
import type { AfViewPlaceholder } from "../src/views/placeholder-view";
import type { HassLike } from "../src/api/contract";

const NB = " ";
const NOT_SET_UP_HREF = "/config/integrations/dashboard/add?domain=artframe_studio";

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

/** A shell whose store booted from `fixture`; `hass` carries the user's role. */
async function shell(fixture: FixtureName, admin: boolean | undefined = true) {
  setLanguage("de");
  const panel = new ArtframeStudioPanel();
  panel.hass = { user: { is_admin: admin } } as unknown as HassLike;
  await panel.store.start(createMockTransport({ delayScale: 0, fixture }));
  const set = (patch: object): void => (panel.store as unknown as { set(p: object): void }).set(patch);
  const box = document.createElement("div");
  document.body.append(box);
  const call = (name: "renderContent" | "renderBanner"): HTMLElement => {
    const fn = (panel as unknown as Record<string, (...a: unknown[]) => unknown>)[name]!;
    render((name === "renderContent" ? fn.call(panel, { section: "frames", params: [] }) : fn.call(panel)) as never, box);
    return box;
  };
  return { panel, set, content: () => call("renderContent"), banner: () => call("renderBanner").querySelector("af-banner")! };
}

const empty = (box: HTMLElement) => box.querySelector("af-empty") as HTMLElement & { headline: string; text: string };
const buttons = (host: Element) => [...host.querySelectorAll("af-button")] as (HTMLElement & { variant: string; icon: string })[];

describe("shell states (A6, A7, A10, L1)", () => {
  it("A6: integration not set up, admin", async () => {
    const s = await shell("notsetup");
    const box = s.content();
    expect(empty(box).headline).toBe("Noch nicht eingerichtet");
    expect(empty(box).text).toBe("Art Frame Studio braucht dein SwitchBot-Konto. Sobald es in Home Assistant verbunden ist, erscheinen hier deine Rahmen.");
    const [add, ...more] = buttons(box);
    expect(more).toHaveLength(0);
    expect(add!.textContent).toBe("Integration hinzufügen");
    expect(add!.getAttribute("variant")).toBe("primary");
    expect(add!.getAttribute("icon")).toBe("plus");
    expect(box.querySelector("[slot=object]")).toBeNull();
    const go = vi.spyOn(s.panel, "navigate").mockImplementation(() => undefined);
    add!.dispatchEvent(new MouseEvent("click"));
    expect(go).toHaveBeenCalledWith(NOT_SET_UP_HREF);
    setLanguage("en");
    expect(empty(s.content()).headline).toBe("Not set up yet");
  });

  it("A10: integration not set up, no admin rights", async () => {
    const s = await shell("notsetup", false);
    const box = s.content();
    expect(empty(box).headline).toBe("Noch nicht eingerichtet");
    expect(empty(box).text).toBe("Ein Admin von Home Assistant verbindet das SwitchBot-Konto. Danach erscheinen hier die Rahmen und du kannst Bilder senden.");
    expect(buttons(box)).toHaveLength(0);
    setLanguage("en");
    expect(empty(s.content()).text).toBe("A Home Assistant admin connects the SwitchBot account. Then the frames show up here and you can send images.");
  });

  it("A7: the integration does not answer, frames of an earlier bootstrap stay", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const s = await shell("default");
    s.set({ status: "failed", error: "Bootstrap got no answer in time" });
    const box = s.content();
    expect(empty(box).headline).toBe("Art Frame Studio antwortet nicht");
    expect(empty(box).text).toBe(`Home Assistant läuft, aber die Integration hat nach 10${NB}Sekunden nicht geantwortet. Deine Rahmen zeigen weiter ihr letztes Bild.`);
    expect(empty(box).text).not.toContain("Bootstrap");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Bootstrap got no answer in time"));
    const [retry, logs] = buttons(box);
    expect(retry!.textContent).toBe("Erneut versuchen");
    expect(retry!.getAttribute("variant")).toBe("primary");
    expect(retry!.getAttribute("icon")).toBe("rotate");
    expect(logs!.textContent).toBe("Protokoll öffnen");
    expect(logs!.getAttribute("variant")).toBe("quiet");
    const frames = box.querySelectorAll("[slot=object] af-frame");
    expect(frames.length).toBe(s.panel.store.state.frames.filter((f) => f.current_url).length);
    expect(frames.length).toBeGreaterThan(0);
    expect([...frames].every((f) => f.getAttribute("src"))).toBe(true);
    const go = vi.spyOn(s.panel, "navigate").mockImplementation(() => undefined);
    logs!.dispatchEvent(new MouseEvent("click"));
    expect(go).toHaveBeenCalledWith("/config/logs");
    const again = vi.spyOn(s.panel.store, "retry").mockResolvedValue();
    retry!.dispatchEvent(new MouseEvent("click"));
    expect(again).toHaveBeenCalled();
    setLanguage("en");
    expect(empty(s.content()).headline).toBe("Art Frame Studio is not responding");
  });

  it("A7: no object without frames, and no log button without admin rights", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const s = await shell("default", false);
    s.set({ status: "failed", error: "x", frames: [] });
    const box = s.content();
    expect(box.querySelector("[slot=object]")).toBeNull();
    expect(buttons(box).map((b) => b.textContent)).toEqual(["Erneut versuchen"]);
  });

  it("L1: start, data not there yet", async () => {
    const s = await shell("default");
    s.set({ status: "booting" });
    const box = s.content();
    const line = box.querySelector("af-skeleton-gate > af-progress-line[slot=skeleton]") as HTMLElement & { text: string };
    expect(line.text).toBe("Rahmen werden abgefragt");
    expect(box.querySelector("af-view-skeleton")).toBeNull();
    // the words keep the page gutter on every width, they never run to the screen edge
    expect(box.querySelector(".column")!.classList.contains("bleed")).toBe(false);
    expect(buttons(box)).toHaveLength(0);
    setLanguage("en");
    expect((s.content().querySelector("af-progress-line") as HTMLElement & { text: string }).text).toBe("Asking the frames");
  });

  it("L2: Home Assistant restarted and the integration still starts: calm words, no error, no button", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const s = await shell("default");
    s.set({ status: "starting", error: null });
    const box = s.content();
    const line = box.querySelector("af-skeleton-gate > af-progress-line[slot=skeleton]") as HTMLElement & { text: string };
    expect(line.text).toBe("Home Assistant startet Art Frame Studio");
    expect(box.querySelector("af-empty")).toBeNull();
    expect(buttons(box)).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
    setLanguage("en");
    expect((s.content().querySelector("af-progress-line") as HTMLElement & { text: string }).text).toBe("Home Assistant is starting Art Frame Studio");
  });
});

describe("A8: one view fails to load", () => {
  it("A8: the page chunk does not load", () => {
    setLanguage("de");
    const outlet = new AfRouterOutlet();
    const column = document.createElement("div");
    const layer = { column, skeleton: null, entry: { def: { load: () => new Promise(() => undefined) } } };
    (outlet as unknown as { loadFailed(l: unknown): void }).loadFailed(layer);
    const e = column.querySelector("af-empty")!;
    expect(e.getAttribute("headline")).toBe("Diese Seite ließ sich nicht laden");
    expect(e.getAttribute("text")).toBe("Die Verbindung ist beim Laden abgerissen. Die anderen Seiten funktionieren weiter.");
    const retry = e.querySelector("af-button")!;
    expect(retry.textContent).toBe("Erneut versuchen");
    expect(retry.getAttribute("variant")).toBe("primary");
    expect(retry.getAttribute("icon")).toBe("rotate");
    retry.dispatchEvent(new MouseEvent("click"));
    expect(column.querySelector("af-empty")).toBeNull();
    setLanguage("en");
    expect(t("shell.viewFailed.title")).toBe("This page could not be loaded");
  });
});

describe("J2: view not built yet", () => {
  it("J2: placeholder sends to the frames", async () => {
    setLanguage("de");
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: new Store() });
    new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
    document.body.append(host);
    const el = document.createElement("af-view-placeholder") as AfViewPlaceholder;
    el.route = { section: "library", params: [] } as never;
    el.basePath = "/artframe-studio";
    host.append(el);
    await el.updateComplete;
    const e = el.shadowRoot!.querySelector("af-empty")!;
    expect(e.getAttribute("headline")).toBe("Diese Ansicht ist noch nicht fertig");
    expect(e.getAttribute("text")).toBe("Alles, was du jetzt brauchst, findest du bei den Rahmen.");
    expect(e.hasAttribute("mark")).toBe(false);
    const go = e.querySelector("af-button")!;
    expect(go.textContent).toBe("Zu den Rahmen");
    expect(go.getAttribute("variant")).toBe("primary");
    let target = "";
    host.addEventListener("af-navigate", (ev) => (target = (ev as CustomEvent<string>).detail));
    go.dispatchEvent(new MouseEvent("click"));
    expect(target).toBe("/artframe-studio/frames");
    setLanguage("en");
    expect(t("shell.pending.title")).toBe("This view is not finished yet");
  });
});

describe("banners (H1, H2, H5)", () => {
  it("H1: budget used up spells the countdown out", async () => {
    setLanguage("de");
    expect(countdownText(new Date(2026, 11, 11, 14, 32))).toBe(`9${NB}Stunden und 28${NB}Minuten`);
    expect(countdownText(new Date(2026, 11, 11, 23, 1))).toBe(`59${NB}Minuten`);
    expect(countdownText(new Date(2026, 11, 11, 23, 0))).toBe(`1${NB}Stunde`);
    const s = await shell("budget100");
    const el = s.banner();
    expect(el.getAttribute("text")).toMatch(/^Abrufbudget für heute aufgebraucht\. Senden geht ab Mitternacht wieder, in .*(Stunde|Minute)/);
    const [raise] = buttons(el);
    expect(raise!.textContent).toBe("Anteil erhöhen");
    expect(raise!.getAttribute("variant")).toBe("quiet");
    const go = vi.spyOn(s.panel, "navigate").mockImplementation(() => undefined);
    raise!.dispatchEvent(new MouseEvent("click"));
    expect(go).toHaveBeenCalledWith(expect.stringMatching(/\/settings$/));
    setLanguage("en");
    expect(countdownText(new Date(2026, 11, 11, 14, 32))).toBe(`9${NB}hours and 28${NB}minutes`);
    expect(t("banner.exhausted.text", { time: "x" })).toBe("Today's request budget is used up. Sending works again from midnight, in x.");
  });

  it("H1: no action without admin rights", async () => {
    const s = await shell("budget100");
    s.set({ isAdmin: false });
    expect(buttons(s.banner())).toHaveLength(0);
  });

  it("H2: budget at 85 percent or more", async () => {
    const s = await shell("budget85");
    const el = s.banner();
    expect(el.getAttribute("text")).toMatch(/des Abrufbudgets verbraucht\. Die Rahmen werden seltener abgefragt, Senden geht weiter\.$/);
    const [details] = buttons(el);
    expect(details!.textContent).toBe("Details");
    expect(details!.getAttribute("variant")).toBe("quiet");
    setLanguage("en");
    expect(t("banner.budget", { percent: "87 %" })).toBe("87 % of the request budget used. The frames are polled less often, sending still works.");
  });

  it("H5: app account signed out", async () => {
    const s = await shell("appauth");
    const el = s.banner();
    expect(el.getAttribute("text")).toBe("Das SwitchBot-App-Konto ist abgemeldet. Das Album auf dem Rahmen und das Sichern pausieren, Senden läuft weiter.");
    const [again] = buttons(el);
    expect(again!.textContent).toBe("Neu anmelden");
    expect(again!.getAttribute("variant")).toBe("quiet");
    setLanguage("en");
    expect(t("banner.appAuth")).toBe("The SwitchBot app account is signed out. The album on the frame and the backup are paused, sending still works.");
  });
});

describe("B4b: frame without an image", () => {
  it("B4b: the overview line", () => {
    setLanguage("de");
    expect(t("frame.noImage")).toBe("Noch ohne Bild");
    setLanguage("en");
    expect(t("frame.noImage")).toBe("No picture yet");
  });
});

describe("B4b: the onboarding frame line", () => {
  it("uses the glossary standard, not a variant", async () => {
    await import("../src/views/onboarding/strings");
    setLanguage("de");
    expect(t("ob.frames.empty")).toBe("Noch ohne Bild");
    setLanguage("en");
    expect(t("ob.frames.empty")).toBe("No picture yet");
  });
});

describe("job notices (B21 to B23c)", () => {
  const job = (phase: DeliveryEntry["phase"], extra: Partial<DeliveryEntry> = {}): DeliveryEntry =>
    ({ id: "d1", device_id: "", image_id: "i1", phase, created_at: "2026-12-11T13:58:00", updated_at: "2026-12-11T14:30:00", error: null, timings: {}, ...extra }) as DeliveryEntry;
  const ctx = { frameName: "Sofa", frameOnline: true, stats: null, nowMs: 0, clock: () => "14:30" };
  const full = (d: DeliveryEntry) => `${phaseLabel(d)}. ${phaseText(d, ctx)}`;

  async function progress(d: DeliveryEntry, online: boolean | null): Promise<AfDeliveryProgress> {
    setLanguage("de");
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
    const frame = store.state.frames[0]!;
    frame.info.name = "Bett";
    frame.status = { ...frame.status!, online, observed_at: "2026-12-11T13:58:00" };
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    document.body.append(host);
    const el = document.createElement("af-delivery-progress") as AfDeliveryProgress;
    el.delivery = { ...d, device_id: frame.info.device_id };
    host.append(el);
    await el.updateComplete;
    return el;
  }

  it("B21: job waiting, frame offline", async () => {
    const el = await progress(job("queued"), false);
    const notice = el.shadowRoot!.querySelector("af-notice")!;
    expect(notice.getAttribute("tone")).toBe("warning");
    expect(notice.getAttribute("text")).toBe("Wartet auf den vorherigen Auftrag an Bett. Das Bild erscheint, sobald der Rahmen sich meldet. Spätestens um 14:28 verfällt der Auftrag.");
    setLanguage("en");
    expect(t("phase.waiting", { frame: "Bed", until: "15:01" })).toBe("Waiting for the previous job to Bed. The image appears as soon as the frame checks in. The job expires at 15:01 at the latest.");
  });

  it("B21 to B23c: the ticket offers the right action per notice kind", async () => {
    setLanguage("de");
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
    const frame = store.state.frames[0]!;
    frame.status = { ...frame.status!, online: false, observed_at: "2026-12-11T13:58:00" };
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    document.body.append(host);
    const labels = async (phase: DeliveryEntry["phase"]): Promise<string[]> => {
      const el = document.createElement("af-ticket") as AfTicket;
      el.delivery = { ...job(phase), device_id: frame.info.device_id };
      host.append(el);
      await el.updateComplete;
      return [...el.shadowRoot!.querySelectorAll("af-button")].map((b) => (b.textContent ?? "").trim());
    };
    expect(await labels("queued")).toEqual(["Abbrechen"]); // B21: waiting can be cancelled
    expect(await labels("unconfirmed")).toEqual(["Erneut prüfen"]); // B23: recheck only
    expect(await labels("failed")).toEqual(["Erneut senden", "Details"]); // B23b
    expect(await labels("replaced")).toEqual(["Erneut senden"]); // B23c
    expect(await labels("expired")).toEqual(["Erneut senden"]); // B22
    // variant and icon as expected: B22 and B23b primary, B23c secondary, all with the send icon
    const look = async (phase: DeliveryEntry["phase"]): Promise<string[]> => {
      const el = document.createElement("af-ticket") as AfTicket;
      el.delivery = { ...job(phase), device_id: frame.info.device_id };
      host.append(el);
      await el.updateComplete;
      const b = el.shadowRoot!.querySelector("af-button")!;
      return [b.getAttribute("variant") ?? "", b.getAttribute("icon") ?? ""];
    };
    expect(await look("expired")).toEqual(["primary", "send"]);
    expect(await look("failed")).toEqual(["primary", "send"]);
    expect(await look("replaced")).toEqual(["secondary", "send"]);
    expect(await look("unconfirmed")).toEqual(["secondary", "rotate"]);
  });

  it("B21: no waiting notice while the frame is online", async () => {
    const el = await progress(job("queued"), true);
    expect(el.shadowRoot!.querySelector("af-notice")).toBeNull();
  });

  it("B22: job expired", () => {
    setLanguage("de");
    expect(full(job("expired"))).toBe(`Nicht angekommen. Der Auftrag wartete mehr als 30${NB}Minuten hinter einem anderen und ist verfallen. Sofa zeigt weiter das vorige Bild.`);
    setLanguage("en");
    expect(full(job("expired"))).toBe(`Not delivered. The job waited more than 30${NB}minutes behind another one and expired. Sofa keeps showing the previous image.`);
  });

  it("B23: sent, not confirmed", () => {
    setLanguage("de");
    expect(phaseText(job("unconfirmed"), ctx)).toBe("Gesendet, aber nicht bestätigt. Vermutlich ist das Bild angekommen. Die Cloud hat es nur noch nicht gemeldet.");
    setLanguage("en");
    expect(phaseText(job("unconfirmed"), ctx)).toBe("Sent, but not confirmed. The image probably arrived. The cloud has not reported it yet.");
  });

  it("B23b: job failed", () => {
    setLanguage("de");
    expect(full(job("failed", { error: "das Hochladen dauerte zu lange" }))).toBe(
      "Fehlgeschlagen. Die SwitchBot-Cloud hat das Bild nicht angenommen: das Hochladen dauerte zu lange. Sofa zeigt weiter das vorige Bild.",
    );
    // the local reasons keep their own sentence
    expect(phaseText(job("failed", { error: "disk_full" }), ctx)).toMatch(/^Auf dem Server ist zu wenig Platz frei/);
    setLanguage("en");
    expect(full(job("failed", { error: "the upload took too long" }))).toBe("Failed. The SwitchBot cloud did not accept the image: the upload took too long. Sofa keeps showing the previous image.");
  });

  it("B23c: image replaced in the SwitchBot app", () => {
    setLanguage("de");
    expect(full(job("replaced"))).toBe("Ersetzt. Dein Bild kam an, inzwischen zeigt Sofa ein anderes, gewählt in der SwitchBot-App.");
    setLanguage("en");
    expect(full(job("replaced"))).toBe("Replaced. Your image arrived, but Sofa now shows another one, chosen in the SwitchBot app.");
  });
});

describe("dock ownership stays as before", () => {
  it("only the wall and a frame's detail page own the dock", () => {
    expect(ownsDock(parseRoute("/library/img-1/studio"))).toBe(false);
    expect(ownsDock(parseRoute("/wall"))).toBe(true);
    expect(ownsDock(parseRoute("/library"))).toBe(false);
  });
});
