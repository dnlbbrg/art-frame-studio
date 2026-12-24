// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import type { Transport } from "../src/data/transport";
import { setLanguage } from "../src/i18n";
import { parseRoute } from "../src/nav";
import type { AfScheduleEditor } from "../src/views/schedules/editor";
import "../src/views/schedules/editor";
import "../src/views/schedules/schedules-view";
import "../src/views/schedules/settings-view";
import "../src/views/schedules/usage-charts";

const NOW = Date.UTC(2026, 11, 10, 12);

beforeAll(() => {
  setLanguage("de", "24");
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});

afterEach(() => {
  setLanguage("de", "24");
  vi.useRealTimers();
  document.body.innerHTML = "";
});

interface Sent {
  type: string;
  payload: unknown;
}

const settle = async (el: { updateComplete: Promise<unknown> }, rounds = 6): Promise<void> => {
  for (let i = 0; i < rounds; i += 1) {
    await el.updateComplete;
    await new Promise((r) => setTimeout(r, 0));
  }
};
const q = <T extends Element = HTMLElement>(el: Element, sel: string): T | null => el.shadowRoot?.querySelector<T>(sel) ?? null;
const qa = <T extends Element = HTMLElement>(el: Element, sel: string): T[] => [...(el.shadowRoot?.querySelectorAll<T>(sel) ?? [])];

async function mount(tag: "af-view-schedules" | "af-view-settings", fixture: string, opts: { path?: string; size?: PanelSize } = {}) {
  const sent: Sent[] = [];
  const mock = createMockTransport({ delayScale: 0, fixture, now: () => NOW });
  const transport: Transport = {
    ...mock,
    call: (async (type: string, payload: unknown) => {
      sent.push({ type, payload });
      return mock.call(type as never, payload as never);
    }) as Transport["call"],
    subscribe: mock.subscribe,
  };
  const store = new Store({ now: () => NOW });
  await store.start(transport);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: opts.size ?? "wide" });
  const view = document.createElement(tag) as LitElement & { route?: unknown };
  view.route = parseRoute(opts.path ?? (tag === "af-view-settings" ? "/settings" : "/schedules"));
  host.append(view);
  document.body.append(host);
  await settle(view);
  const navigated: string[] = [];
  view.addEventListener("af-navigate", (e) => navigated.push((e as CustomEvent<string>).detail));
  return { view, store, sent, navigated };
}

const attr = (el: Element | null, name: string): string | null => el?.getAttribute(name) ?? null;

describe("empty-states-schedules", () => {
  it("F1: no schedule, no frame answers, admin: one create action", async () => {
    const { view, navigated } = await mount("af-view-schedules", "schedNoneOffline");
    const empty = q(view, ".none af-empty")!;
    expect(attr(empty, "headline")).toBe("Noch keine Diashow.");
    expect(attr(empty, "text")).toMatch(/^Eine Diashow wechselt die Bilder eines Albums von selbst/);
    const creates = qa(view, "af-button").filter((b) => b.textContent?.trim() === "Diashow anlegen");
    expect(creates).toHaveLength(1);
    expect(attr(creates[0]!, "variant")).toBe("secondary");
    expect(qa(view, "af-schedule-timeline")).toHaveLength(0);
    creates[0]!.click();
    expect(navigated).toEqual(["/schedules/new"]);
    setLanguage("en", "24");
    view.requestUpdate();
    await settle(view);
    expect(attr(q(view, ".none af-empty"), "headline")).toBe("No slideshow yet.");
  });

  it("F2: no schedule, no frame answers, no admin rights: the sentence and no button", async () => {
    const { view, store } = await mount("af-view-schedules", "schedNoneOffline");
    (store as unknown as { set: (p: { isAdmin: boolean }) => void }).set({ isAdmin: false });
    await settle(view);
    const empty = q(view, ".none af-empty")!;
    expect(attr(empty, "headline")).toBe("Noch keine Diashow.");
    expect(attr(empty, "text")).toBe("Ein Admin legt Diashows an. Solange wechselt ein Bild nur, wenn jemand ein neues sendet.");
    expect(empty.querySelector("af-button")).toBeNull();
    setLanguage("en", "24");
    view.requestUpdate();
    await settle(view);
    expect(attr(q(view, ".none af-empty"), "headline")).toBe("No slideshow yet.");
  });

  it("F3: all schedules paused: one section sentence under the heading resumes each one", async () => {
    const { view, store } = await mount("af-view-schedules", "schedPaused");
    const empty = q(view, "section[slot='schedules'] af-empty[tier='section']")!;
    expect(attr(empty, "headline")).toBe("Alle Diashows sind pausiert. Jedes Bild bleibt, bis du eine fortsetzt.");
    expect(q(view, "af-empty:not([tier='section'])")).toBeNull();
    const button = empty.querySelector("af-button")!;
    expect(button.textContent?.trim()).toBe("Alle fortsetzen");
    expect(attr(button, "variant")).toBe("primary");
    expect(attr(button, "icon")).toBe("play");
    setLanguage("en", "24");
    view.requestUpdate();
    await settle(view);
    expect(attr(q(view, "af-empty"), "headline")).toBe("All slideshows are paused. Every image stays until you resume one.");
    setLanguage("de", "24");
    button.click();
    await settle(view);
    expect(store.state.rotations.length).toBeGreaterThan(0);
    expect(store.state.rotations.every((r) => r.enabled)).toBe(true);
  });

  it("F4: nothing more planned today: the next real change in one sentence", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 10, 12, 0));
    const { view, store } = await mount("af-view-schedules", "schedNoMoreToday");
    const section = q(view, "af-empty[tier='section']")!;
    expect(attr(section, "headline")).toBe(`Heute ist kein Wechsel mehr geplant. Der nächste kommt morgen um 0:00 auf ${store.frameName("AA0000000001")}.`);
    expect(section.querySelector("af-button")).toBeNull();
    expect(attr(q(view, "af-page-header"), "fact")).toBe("");
  });

  it("F5: the album of a schedule is empty: the album's name and Album füllen", async () => {
    const { view, store, navigated } = await mount("af-view-schedules", "schedAlbumEmpty");
    const id = store.state.rotations[0]!.album_id;
    const notice = q(view, "af-notice[tone='warning']")!;
    expect(attr(notice, "text")).toBe(`Album ${store.album(id)!.name} ist leer. Die Diashow ist pausiert, bis es Bilder hat.`);
    const button = notice.querySelector("af-button")!;
    expect(button.textContent?.trim()).toBe("Album füllen");
    expect(attr(button, "variant")).toBe("secondary");
    button.click();
    expect(navigated).toEqual([`/library/album/${id}`]);
    setLanguage("en", "24");
    view.requestUpdate();
    await settle(view);
    expect(attr(q(view, "af-notice[tone='warning']"), "text")).toMatch(/^Album .+ is empty\. The slideshow is paused until it has images\.$/);
  });

  it("F5: on a phone the action stands under the sentence at full width", async () => {
    const { view } = await mount("af-view-schedules", "schedAlbumEmpty", { size: "narrow" });
    const notice = q(view, "af-notice[tone='warning']")!;
    expect(notice.querySelector("af-button")).toBeNull();
    const button = q(view, ".note-action af-button")!;
    expect(button.textContent?.trim()).toBe("Album füllen");
    expect(button.hasAttribute("block")).toBe(true);
    expect(attr(button, "size")).toBe("md");
  });

  it("F6: the album was deleted: Album wählen opens the editor", async () => {
    const { view, store, navigated } = await mount("af-view-schedules", "schedAlbumGone");
    // the row names its place only: a count of zero albums is no sentence, the one red notice says what is wrong
    expect(q(view, ".row .targets")!.textContent!.trim()).toBe("Wohnzimmer");
    const notice = q(view, "af-notice[tone='danger']")!;
    expect(attr(notice, "text")).toBe("Das Album dieser Diashow wurde gelöscht. Wähle ein anderes, dann läuft sie weiter.");
    const button = notice.querySelector("af-button")!;
    expect(button.textContent?.trim()).toBe("Album wählen");
    expect(attr(button, "variant")).toBe("secondary");
    button.click();
    expect(navigated).toEqual([`/schedules/${store.state.rotations[0]!.id}`]);
    setLanguage("en", "24");
    view.requestUpdate();
    await settle(view);
    expect(attr(q(view, "af-notice[tone='danger']"), "text")).toBe("This slideshow's album was deleted. Choose another one and it runs again.");
    expect(q(view, ".row .targets")!.textContent!.trim()).toBe("Wohnzimmer");
  });

  it("F7: paused by a manual send: the time and Jetzt fortsetzen", async () => {
    const { view, sent } = await mount("af-view-schedules", "default");
    const notice = qa(view, "af-notice[tone='warning']").find((n) => /^Pausiert bis/.test(attr(n, "text") ?? ""))!;
    expect(attr(notice, "text")).toMatch(/^Pausiert bis \d{1,2}:\d{2}, weil du ein Bild von Hand gesendet hast\.$/);
    const button = notice.querySelector("af-button")!;
    expect(button.textContent?.trim()).toBe("Jetzt fortsetzen");
    expect(attr(button, "variant")).toBe("secondary");
    expect(attr(button, "icon")).toBe("play");
    button.click();
    await settle(view);
    expect(sent.find((s) => s.type === "artframe_studio/frame/command")?.payload).toMatchObject({ command: "resume_schedule" });
    setLanguage("en", "24");
    view.requestUpdate();
    await settle(view);
    expect(attr(qa(view, "af-notice[tone='warning']")[0]!, "text")).toMatch(/^Paused until .+ because you sent an image by hand\.$/);
  });

  it("F8: the target frame is offline: since when, no action", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const { view, store } = await mount("af-view-schedules", "schedOffline");
    const notice = q(view, "af-notice[tone='danger']")!;
    expect(attr(notice, "text")).toBe(
      `${store.frameName("AA0000000001")} ist seit ${new Intl.DateTimeFormat("de", { hour: "numeric", minute: "2-digit", hour12: false }).format(new Date(store.frame("AA0000000001")!.status!.observed_at))} offline. Neue Bilder gehen trotzdem raus und erscheinen, sobald er sich wieder meldet.`,
    );
    expect(notice.querySelector("af-button")).toBeNull();
    // the start of the outage with its day, not the latest poll
    const status = store.frame("AA0000000001")!.status!;
    status.offline_since = new Date(2026, 11, 8, 3, 29).toISOString();
    view.requestUpdate();
    await settle(view);
    expect(attr(q(view, "af-notice[tone='danger']"), "text")).toContain(" ist seit Dienstag, 3:29 offline.");
    status.offline_since = null;
    setLanguage("en", "24");
    view.requestUpdate();
    await settle(view);
    expect(attr(q(view, "af-notice[tone='danger']"), "text")).toMatch(/has been offline since .+\. New images still go out and appear as soon as it checks in again\.$/);
  });

  it("F10: interval too frequent: the numbers under the field and the fitting interval", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 10, 12, 0));
    const { view } = await mount("af-view-schedules", "default", { path: "/schedules/new" });
    const editor = q<AfScheduleEditor>(view, "af-schedule-editor")!;
    editor.usage = { ...editor.usage, used_today: 4990 };
    await settle(editor);
    const error = q(editor, "af-inline-error")!;
    expect(attr(error, "headline")).toBe("Zu oft für dein Abrufbudget");
    expect(attr(error, "message")).toMatch(/^Alle .+ auf \d+\sRahmen braucht [\d.]+\sAbrufe am Tag, frei sind [\d.]+\. Mit .+ reicht es für den ganzen Tag\.$/);
    expect(attr(error, "retry-label")).toBe("");
    const fix = q(editor, ".fix af-button")!;
    expect(fix.textContent?.trim()).toMatch(/^Auf \d+ (Min|Std)\. setzen$/);
    expect(attr(fix, "size")).toBe("sm");
    fix.click();
    await settle(editor);
    expect(q(editor, "af-inline-error")).toBeNull();
    setLanguage("en", "24");
    editor.requestUpdate();
    editor.usage = { ...editor.usage, used_today: 4990 };
    await settle(editor);
  });

  it("F10: a daily interval that is still too frequent reads as one sentence, never 'Alle einem Wechsel am Tag'", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 10, 12, 0));
    const { view } = await mount("af-view-schedules", "default", { path: "/schedules/new" });
    const editor = q<AfScheduleEditor>(view, "af-schedule-editor")!;
    editor.usage = { ...editor.usage, used_today: 5000 };
    (editor as unknown as { patch(c: object): void }).patch({ interval_minutes: 1440 });
    await settle(editor, 12);
    const message = attr(q(editor, "af-inline-error"), "message")!;
    expect(message).toMatch(/^Einmal am Tag auf \d+\sRahmen braucht /);
    expect(message).not.toContain("Alle einem");
  });

  it("F11: request budget used up: the page says nothing under the heading, the banner and the rows carry it", async () => {
    const { view } = await mount("af-view-schedules", "budget100");
    expect(q(view, "section[slot='schedules'] af-empty")).toBeNull();
    expect(q(view, "af-empty:not([tier='section'])")).toBeNull();
    expect(view.shadowRoot!.textContent).not.toContain("Anteil erhöhen");
    expect(view.shadowRoot!.textContent).not.toContain("Abrufbudget ist aufgebraucht");
  });

  it("F13: no album: one sentence and an album from every image", async () => {
    const { view, store, sent } = await mount("af-view-schedules", "schedNoAlbums", { path: "/schedules/new" });
    await settle(view, 10);
    const editor = q<AfScheduleEditor>(view, "af-schedule-editor")!;
    await settle(editor, 10);
    expect(q(editor, ".sentence")?.textContent).toBe("Noch kein Album. Eine Diashow zeigt Bilder aus einem Album.");
    expect(q(editor, "af-menu[label='Album']")).toBeNull();
    const button = q(editor, "fieldset af-button[icon='plus']")!;
    const total = store.library({})!.total!;
    expect(total).toBeGreaterThan(0);
    expect(button.textContent?.trim()).toBe(`Album aus allen ${total} Bildern anlegen`);
    expect(attr(button, "variant")).toBe("secondary");
    expect(attr(button, "icon")).toBe("plus");
    sent.length = 0;
    button.click();
    await settle(editor, 10);
    const creates = sent.filter((s) => s.type === "artframe_studio/album/create");
    expect(creates).toHaveLength(1);
    const payload = creates[0]!.payload as { name: string; image_ids: string[] };
    expect(payload.name).toBe("Alle Bilder");
    // the album holds exactly the library's ids, in the order of the loaded pages
    const cache = store.library({})!;
    expect(cache.done).toBe(true);
    expect(cache.images).toHaveLength(total);
    expect(payload.image_ids).toEqual(cache.images.map((i) => i.id));
    expect(new Set(payload.image_ids).size).toBe(total);
    expect(store.state.albums.map((a) => a.name)).toEqual(["Alle Bilder"]);
    // with a source the line becomes the live sentence of the slideshow
    expect(q(editor, ".sentence")?.textContent).toContain("Alle Bilder");
    expect(attr(q(editor, "af-menu[label='Album']"), "label")).toBe("Album");
  });

  it("H3: no requests yet today: the sentence, the axis and no line", async () => {
    const { view } = await mount("af-view-settings", "schedNoCalls");
    expect(q(view, ".calm")?.textContent).toBe("Heute noch keine Abrufe. Der Zähler beginnt um Mitternacht bei null.");
    const curve = q<LitElement>(view, "af-day-curve")!;
    await settle(curve);
    expect(q(curve, ".axis")).not.toBeNull();
    expect(q(curve, ".cols i")).toBeNull();
    expect(q(curve, ".scale")).toBeNull();
    setLanguage("en", "24");
    view.requestUpdate();
    await settle(view);
    expect(q(view, ".calm")?.textContent).toBe("No requests yet today. The count starts at zero at midnight.");
  });

  it("H4: numbers unavailable: the cause and Erneut versuchen", async () => {
    const { view, store } = await mount("af-view-settings", "schedNoNumbers");
    const error = q(view, "af-inline-error")!;
    expect(attr(error, "headline")).toBe("Zahlen gerade nicht abrufbar");
    expect(attr(error, "message")).toBe("Die Integration hat nicht geantwortet. Senden ist davon nicht betroffen.");
    const retry = vi.spyOn(store, "retry").mockResolvedValue(undefined);
    error.dispatchEvent(new CustomEvent("af-retry", { bubbles: true, composed: true }));
    expect(retry).toHaveBeenCalledTimes(1);
    setLanguage("en", "24");
    view.requestUpdate();
    await settle(view);
    expect(attr(q(view, "af-inline-error"), "headline")).toBe("Numbers not available right now");
  });

  it("H7: the share option link in the budget section is for admins only", async () => {
    const { view, store } = await mount("af-view-settings", "budget100");
    const shareLinks = () => qa(view, "af-button").filter((b) => ["Anteil ändern", "Anteil erhöhen"].includes(b.textContent?.trim() ?? ""));
    expect(shareLinks().length).toBeGreaterThan(0);
    expect(shareLinks().every((b) => b.getAttribute("href")?.includes("config/integrations"))).toBe(true);
    (store as unknown as { set: (p: { isAdmin: boolean }) => void }).set({ isAdmin: false });
    await settle(view);
    expect(shareLinks()).toHaveLength(0);
  });

  it("H6: no connection to Home Assistant: the page adds only the time of its values, the banner says the rest", async () => {
    const { view, store } = await mount("af-view-settings", "default");
    store.setConnected(false);
    await settle(view);
    const section = q(view, "section[aria-label='Verbindung'] af-empty[tier='section']")!;
    expect(attr(section, "headline")).toMatch(/^Die Werte unten sind von \d{1,2}:\d{2}\.$/);
    expect(section.querySelector("af-button")).toBeNull();
    setLanguage("en", "24");
    view.requestUpdate();
    await settle(view);
    expect(attr(q(view, "af-empty[tier='section']"), "headline")).toMatch(/^The values below are from \d{1,2}:\d{2}\.$/);
  });

  it("H10: the connection line wraps, so a signed out app account is read whole on a narrow screen", async () => {
    const { view } = await mount("af-view-settings", "default", { size: "narrow" });
    expect(q(view, "section[aria-label='Verbindung'] af-list-item")!.hasAttribute("wrap")).toBe(true);
  });
});
