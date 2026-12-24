// @vitest-environment happy-dom
// Delivery: every delivery fix has its test here.
import { ContextProvider } from "@lit/context";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeliveryEntry } from "../src/api/contract";
import { ArtframeStudioPanel } from "../src/app-shell";
import { AfTicket } from "../src/components/af-ticket";
import type { AfDock } from "../src/components/af-dock";
import "../src/components/af-dock";
import { canCancel, phaseText } from "../src/data/delivery";
import { sizeContext } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import type { AfActivityRow } from "../src/views/frames/activity-row";
import "../src/views/frames/activity-row";

const DEV = "AA0000000001";

function job(phase: DeliveryEntry["phase"], overrides: Partial<DeliveryEntry> = {}): DeliveryEntry {
  return {
    id: "coverage-1",
    device_id: DEV,
    image_id: "img-0001",
    variant_key: "v",
    priority: 10,
    phase,
    created_at: new Date(Date.now() - 20_000).toISOString(),
    updated_at: new Date(Date.now() - 5_000).toISOString(),
    source: "panel",
    fit: "cover",
    temporary_seconds: null,
    error: null,
    timings: {},
    image_title: "Dünen",
    image_thumb_url: null,
    image_avg_color: null,
    ...overrides,
  };
}

const ctx = { frameName: "Flur", frameOnline: true, stats: null, nowMs: Date.now(), clock: () => "10:00" };

async function rig(): Promise<{ store: Store; host: HTMLElement }> {
  setLanguage("de");
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "narrow" });
  document.body.append(host);
  return { store, host };
}

async function ticket(host: HTMLElement, d: DeliveryEntry): Promise<AfTicket> {
  const el = document.createElement("af-ticket") as AfTicket;
  el.static = true;
  el.delivery = d;
  host.append(el);
  await el.updateComplete;
  return el;
}

const buttons = (el: HTMLElement): string[] => [...el.shadowRoot!.querySelectorAll("af-button")].map((b) => (b.textContent ?? "").trim());

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("failure reasons in words (machine codes never reach the copy)", () => {
  it("frame_full, budget and auth read as sentences, in both languages", () => {
    setLanguage("de");
    const full = phaseText(job("failed", { error: "frame_full" }), ctx);
    expect(full).toBe(
      "Das Album auf Flur ist voll. Ohne gesicherte Kopie wird dort nichts gelöscht. Entferne ein Bild in der SwitchBot-App oder verbinde das App-Konto in den Optionen der Integration.",
    );
    expect(phaseText(job("failed", { error: "budget: daily share of 5000 requests used (5000)" }), ctx)).toBe(
      "Das Abrufbudget für heute war aufgebraucht. Flur zeigt weiter das vorige Bild. Ab Mitternacht geht Senden wieder.",
    );
    expect(phaseText(job("failed", { error: "auth: Credentials were rejected" }), ctx)).toBe("SwitchBot hat die Anmeldung abgelehnt. Flur zeigt weiter das vorige Bild.");
    setLanguage("en");
    for (const error of ["frame_full", "budget: SwitchBot request limit reached", "auth: x"]) {
      const text = phaseText(job("failed", { error }), ctx);
      expect(text).not.toMatch(/frame_full|budget:|auth:|request limit/);
      expect(text).toContain("Flur");
    }
  });

  it("a vendor answer is still quoted, a prefix inside a word is no code", () => {
    setLanguage("de");
    expect(phaseText(job("failed", { error: "budgetary 190: x" }), ctx)).toBe("Die SwitchBot-Cloud hat das Bild nicht angenommen: budgetary 190: x. Flur zeigt weiter das vorige Bild.");
  });

  it("an unconfirmed job whose picture landed in the album says so", () => {
    expect(phaseText(job("unconfirmed", { error: "landed" }), ctx)).toBe("Dein Bild liegt im Album von Flur, wird aber noch nicht angezeigt. Wähle es in der SwitchBot-App aus, damit es erscheint.");
    expect(phaseText(job("unconfirmed"), ctx)).toContain("nicht bestätigt");
  });

  it("a job the scheduler took back as its frame fell asleep does not claim the user cancelled it", () => {
    setLanguage("de");
    expect(phaseText(job("cancelled", { error: "asleep" }), ctx)).toBe("Flur ruht. Der geplante Auftrag wurde deshalb nicht gesendet.");
    expect(phaseText(job("cancelled", { error: "cancelled" }), ctx)).toBe("Du hast den Auftrag abgebrochen.");
  });
});

describe("cancel only while the backend can stop a job", () => {
  const long = new Date(Date.now() - 3 * 3600_000).toISOString();

  it("mirrors delivery.py _PRE_UPLOAD", () => {
    expect(["queued", "preparing", "backing_up", "evicting"].every((p) => canCancel(job(p as DeliveryEntry["phase"])))).toBe(true);
    expect(["uploading", "confirming", "shown", "failed"].some((p) => canCancel(job(p as DeliveryEntry["phase"])))).toBe(false);
  });

  it("a stuck confirming ticket offers no cancel that would do nothing; backing up and making room offer it", async () => {
    const { host } = await rig();
    expect(buttons(await ticket(host, job("confirming", { created_at: long })))).not.toContain("Abbrechen");
    expect(buttons(await ticket(host, job("uploading", { created_at: long })))).not.toContain("Abbrechen");
    expect(buttons(await ticket(host, job("backing_up")))).toEqual(["Abbrechen"]);
    expect(buttons(await ticket(host, job("evicting", { created_at: long })))).toEqual(["Abbrechen"]);
  });

  it("a refused cancel says so instead of doing nothing", async () => {
    const { store } = await rig();
    const running = store.state.deliveries.find((d) => d.phase === "confirming" || d.phase === "uploading")!;
    await expect(store.actions.cancelDelivery(running.id)).rejects.toThrow("Der Auftrag lässt sich nicht mehr abbrechen. Das Bild ist schon unterwegs.");
  });
});

describe("send errors in the panel's language", () => {
  it("a used up budget throws the banner sentence, never English", async () => {
    const { store } = await rig();
    (store as unknown as { set(p: object): void }).set({ usage: { ...store.state.usage, used_today: store.state.usage.share } });
    const err = (await store.actions.send({ image_ids: ["img-0001"], targets: [DEV], fit: "cover" }).then(
      () => null,
      (e: unknown) => e,
    )) as Error & { code: string };
    expect(err.code).toBe("budget_exhausted");
    expect(err.message).toMatch(/^Abrufbudget aufgebraucht\. Senden geht ab Mitternacht wieder/);
  });
});

describe("ticket", () => {
  it("resends a temporary show as a temporary show", async () => {
    const { store, host } = await rig();
    const send = vi.spyOn(store.actions, "send").mockResolvedValue([]);
    const el = await ticket(host, job("failed", { error: "x", temporary_seconds: 600 }));
    const resend = [...el.shadowRoot!.querySelectorAll("af-button")].find((b) => b.textContent?.includes("Erneut senden"))!;
    resend.click();
    await Promise.resolve();
    expect(send).toHaveBeenCalledWith({ image_ids: ["img-0001"], targets: [DEV], fit: "cover", temporary_seconds: 600 });
  });

  it("waiting for an offline frame says it once (the bar's notice), not twice", async () => {
    const { store, host } = await rig();
    const frame = store.state.frames[0]!;
    frame.status = { ...frame.status!, online: false };
    const el = await ticket(host, job("queued", { device_id: frame.info.device_id }));
    const text = el.shadowRoot!.textContent ?? "";
    expect(text).not.toContain("Wartet, bis");
    const progress = el.shadowRoot!.querySelector("af-delivery-progress")!;
    await (progress as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(progress.shadowRoot!.querySelector("af-notice")?.getAttribute("text")).toMatch(/^Wartet auf /);
  });

  it("caps only the range under the timer on narrow tickets, the stuck line keeps the full width", () => {
    const css = (AfTicket.styles as unknown as Array<{ cssText: string }>).map((s) => s.cssText).join("\n");
    expect(css).toMatch(/:host\(\[narrow\]\) \.time \.usually\s*\{[^}]*max-width/);
    expect(css).not.toMatch(/:host\(\[narrow\]\) \.usually\s*\{/);
  });
});

describe("a ticket's Details leads to its job", () => {
  it("the shell opens the frame's activity log with that job", async () => {
    const { store } = await rig();
    const panel = new ArtframeStudioPanel();
    (panel as unknown as { store: Store }).store = store;
    const d = store.state.deliveries[0]!;
    const navigated: string[] = [];
    vi.spyOn(panel, "navigate").mockImplementation((href: string) => void navigated.push(href));
    (panel as unknown as { onDeliveryDetails(e: CustomEvent): void }).onDeliveryDetails(new CustomEvent("af-delivery-details", { detail: { id: d.id } }));
    expect(navigated).toEqual([`/artframe-studio/activity/${d.device_id}?delivery=${d.id}`]);
  });

  it("the dock folds its sheet away for it", async () => {
    const { host } = await rig();
    const dock = document.createElement("af-dock") as AfDock;
    host.append(dock);
    await dock.updateComplete;
    (dock as unknown as { sheetOpen: boolean }).sheetOpen = true;
    dock.dispatchEvent(new CustomEvent("af-delivery-details", { detail: { id: "x" } }));
    expect((dock as unknown as { sheetOpen: boolean }).sheetOpen).toBe(false);
  });

  it("an activity row asked to open shows its reason from the start", async () => {
    const { host } = await rig();
    const row = document.createElement("af-activity-row") as AfActivityRow;
    row.expandable = true;
    row.open = true;
    row.delivery = job("failed", { error: "frame_full" });
    host.append(row);
    await row.updateComplete;
    expect(row.shadowRoot!.querySelector("af-list-item")!.expanded).toBe(true);
    expect(row.shadowRoot!.querySelector(".reason")?.getAttribute("text")).toContain("ist voll");
  });
});
