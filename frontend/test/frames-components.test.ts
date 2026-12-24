// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { DeliveryEntry, FrameEntry } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import type { AfFrameDetail } from "../src/views/frames/frame-detail";
import type { AfDeliveryProgress } from "../src/components/af-delivery-progress";
import type { AfTicket } from "../src/components/af-ticket";
import { layerPhaseContext, type LayerPhase } from "../src/data/activity";
import { isStuck } from "../src/data/delivery";
import "../src/views/frames/frame-detail";
import "../src/components/af-delivery-progress";
import "../src/views/frames/activity-row";
import "../src/views/frames/frame-unit";
import "../src/views/kit-view";
import { flipped } from "../src/views/frames/frame-settings";
import { DELETE, detail, rig, type Rig } from "./frames-rig";

const menuIds = (el: AfFrameDetail): string[] => {
  const menu = el.shadowRoot?.querySelector("af-menu") as unknown as { items: { id: string }[] } | null;
  return (menu?.items ?? []).map((i) => i.id);
};

const supported = (f: FrameEntry): boolean => f.info.capabilities.delete === "supported" && f.info.capabilities.album_list === "supported";

beforeAll(() => setLanguage("de"));

describe("frame detail: delete with backup guarantee", () => {
  it("offers deleting only to admins on a frame that supports it", async () => {
    const r = await rig();
    const can = r.store.state.frames.find(supported) as FrameEntry;
    expect(can).toBeTruthy();
    expect(menuIds(await detail(r, can))).toContain("delete");
    // a non-admin never sees it
    r.store.state = { ...r.store.state, isAdmin: false };
    expect(menuIds(await detail(r, can))).not.toContain("delete");
    // nor does a frame whose capability is unsupported
    r.store.state = { ...r.store.state, isAdmin: true };
    can.info.capabilities.delete = "unsupported";
    expect(menuIds(await detail(r, can))).not.toContain("delete");
  });

  it("deletes the oldest image through the backend command and reports success", async () => {
    const r = await rig();
    const frame = r.store.state.frames.find(supported) as FrameEntry;
    const el = await detail(r, frame);
    await (el as unknown as { confirmDelete(): Promise<void> }).confirmDelete();
    expect(r.calls.find((c) => c.type === DELETE)?.payload).toEqual({ device_id: frame.info.device_id, album_id: 1001 });
    expect(r.store.state.toasts.at(-1)?.tone).toBe("green");
    expect((el as unknown as { deleteOpen: boolean }).deleteOpen).toBe(false);
  });

  it("keeps the confirm open and shows the reason when the backup or delete fails", async () => {
    const r = await rig({ deleteError: "backup_failed" });
    const frame = r.store.state.frames.find(supported) as FrameEntry;
    const el = await detail(r, frame);
    (el as unknown as { deleteOpen: boolean }).deleteOpen = true;
    await (el as unknown as { confirmDelete(): Promise<void> }).confirmDelete();
    const toast = r.store.state.toasts.at(-1);
    expect(toast?.tone).toBe("red");
    expect(toast?.text).toContain("backup_failed");
    expect((el as unknown as { deleteOpen: boolean }).deleteOpen).toBe(true);
    expect((el as unknown as { deleting: boolean }).deleting).toBe(false);
  });
});

describe("frame detail: sheets of a page that was left", () => {
  it("are closed when the page goes to the back of the stack, so the way back finds no old sheet", async () => {
    const r = await rig();
    const phase = new ContextProvider(r.host, { context: layerPhaseContext, initialValue: "active" as LayerPhase });
    const el = await detail(r, r.store.state.frames.find(supported) as FrameEntry);
    const sheets = el as unknown as { pickerOpen: boolean; settingsOpen: boolean; deleteOpen: boolean };
    sheets.pickerOpen = sheets.settingsOpen = sheets.deleteOpen = true;
    phase.setValue("outgoing");
    phase.setValue("hidden");
    phase.setValue("active");
    expect([sheets.pickerOpen, sheets.settingsOpen, sheets.deleteOpen]).toEqual([false, false, false]);
  });
});

describe("frame detail: not found", () => {
  it("uses the shared empty layout, headline first without a placeholder mark, and the way back", async () => {
    const r = await rig();
    const el = document.createElement("af-frame-detail") as AfFrameDetail;
    el.deviceId = "NOPE";
    r.host.append(el);
    await el.updateComplete;
    const empty = el.shadowRoot?.querySelector("af-empty") as (HTMLElement & { headline: string; updateComplete: Promise<unknown> }) | null;
    await empty?.updateComplete;
    expect(empty?.headline).toBe("Diesen Rahmen gibt es nicht mehr");
    expect(empty?.querySelector("af-button")?.textContent).toContain("Zu den Rahmen");
  });
});

describe("frame detail: hidden capabilities", () => {
  it("shows no slideshow notice on a frame without display mode, even if the status carries one", async () => {
    const r = await rig();
    const frame = r.store.state.frames.find((f) => f.info.capabilities.display_mode === "unsupported") as FrameEntry;
    const status = frame.status;
    expect(status).toBeTruthy();
    if (status) status.display_mode = 1;
    const el = await detail(r, frame);
    expect(el.shadowRoot?.querySelector('af-notice[tone="warning"]')).toBeNull();
    expect(el.shadowRoot?.querySelector("af-frame-album, section")).toBeTruthy();
  });

  it("shows the slideshow notice where display mode is offered", async () => {
    const r = await rig();
    const frame = r.store.state.frames.find((f) => f.info.capabilities.display_mode === "supported") as FrameEntry;
    if (frame.status) frame.status.display_mode = 1;
    const el = await detail(r, frame);
    const shows = el.shadowRoot?.querySelector("af-frame-shows")?.shadowRoot;
    expect(shows?.querySelector('af-notice[tone="warning"]')?.getAttribute("text")).toContain("Diashow");
  });
});

describe("frame detail: album thumbnails signed anew", () => {
  for (const tag of ["af-frame-detail"]) {
    it(`${tag} fetches the album again without an app request when the store signs anew`, async () => {
      const r = await rig();
      const frame = r.store.state.frames.find(supported) as FrameEntry;
      const el = document.createElement(tag) as HTMLElement & { deviceId: string };
      el.deviceId = frame.info.device_id;
      r.host.append(el);
      const albumCalls = () => r.calls.filter((c) => c.type === "artframe_studio/frame/album");
      await vi.waitFor(() => expect(albumCalls()).toHaveLength(1));
      // Private state of either view: the album has arrived.
      const loaded = (): boolean => {
        const view = el as unknown as { album: { status?: string } | null };
        return view.album !== null && view.album.status !== "loading";
      };
      await vi.waitFor(() => expect(loaded()).toBe(true));
      r.calls.length = 0;
      await r.store.refreshSigned();
      await vi.waitFor(() => expect(albumCalls().map((c) => c.payload)).toEqual([{ device_id: frame.info.device_id, fresh: false }]));
      r.store.stop();
    });
  }
});

function delivery(phase: DeliveryEntry["phase"], overrides: Partial<DeliveryEntry> = {}): DeliveryEntry {
  return {
    id: "d1",
    device_id: "AA0000000001",
    image_id: "img-0001",
    variant_key: "v",
    priority: 0,
    phase,
    created_at: new Date(Date.now() - 20_000).toISOString(),
    updated_at: new Date(Date.now() - 5_000).toISOString(),
    source: "manual",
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

describe("delivery progress labels", () => {
  it("names a phase with the same full words in the segment and in the one-line label", async () => {
    const el = document.createElement("af-delivery-progress") as AfDeliveryProgress;
    el.delivery = delivery("confirming");
    const r = await rig();
    r.host.append(el);
    await el.updateComplete;
    const segment = [...(el.shadowRoot?.querySelectorAll(".cell .label span") ?? [])].map((n) => n.textContent);
    expect(segment).toContain("Rahmen holt ab");
    expect(el.shadowRoot?.querySelector(".current span:last-child")?.textContent).toBe("Rahmen holt ab");
  });

  it("uses the full words for making room as well", async () => {
    const el = document.createElement("af-delivery-progress") as AfDeliveryProgress;
    el.delivery = delivery("evicting", { timings: { evict: 1 } });
    const r = await rig();
    r.host.append(el);
    await el.updateComplete;
    expect(el.shadowRoot?.querySelector(".current span:last-child")?.textContent).toBe("Platz schaffen");
  });
});

describe("ticket for a stuck delivery", () => {
  it("is stuck only when running long and not waiting for a frame", () => {
    const old = new Date(Date.now() - 3 * 3600_000).toISOString();
    expect(isStuck(delivery("evicting", { created_at: old }), null, Date.now())).toBe(true);
    expect(isStuck(delivery("queued", { created_at: old }), null, Date.now())).toBe(false);
    expect(isStuck(delivery("shown", { created_at: old }), null, Date.now())).toBe(false);
    expect(isStuck(delivery("confirming"), null, Date.now())).toBe(false);
  });

  it("drops the usual-time hint and offers cancel", async () => {
    const r = await rig();
    const el = document.createElement("af-ticket") as AfTicket;
    el.delivery = delivery("evicting", { created_at: new Date(Date.now() - 2 * 3600_000).toISOString() });
    r.host.append(el);
    await el.updateComplete;
    const text = el.shadowRoot?.textContent ?? "";
    expect(text).toContain("Dauert ungewöhnlich lang");
    expect(text).not.toContain("meist");
    expect(text).toContain("Abbrechen");
  });

  it("offers Erneut senden as a primary small button inside a failed ticket (B23b)", async () => {
    const r = await rig();
    const el = document.createElement("af-ticket") as AfTicket;
    el.delivery = delivery("failed");
    r.host.append(el);
    await el.updateComplete;
    const resend = [...el.shadowRoot!.querySelectorAll("af-button")].find((b) => b.textContent?.includes("Erneut senden"));
    expect(resend?.getAttribute("variant")).toBe("primary");
    expect(resend?.getAttribute("size")).toBe("sm");
  });
});

describe("frame detail: orientation and tickets", () => {
  it("turns a frame to landscape from the detail through the orientation shorthand", async () => {
    const r = await rig();
    const frame = r.store.state.frames.find((f) => f.info.mounting === 0) as FrameEntry;
    const el = await detail(r, frame);
    // one column in the test (no layout width): the control sits after the history
    const control = el.shadowRoot?.querySelector(".orient af-segmented") as HTMLElement | null;
    expect(control).toBeTruthy();
    await (el as unknown as { setOrientation(o: string): Promise<void> }).setOrientation("landscape");
    expect(r.calls.find((c) => c.type === "artframe_studio/frame/update")?.payload).toEqual({ device_id: frame.info.device_id, orientation: "landscape" });
    expect(r.store.frame(frame.info.device_id)?.info.mounting).toBe(270);
  });

  it("offers the orientation like the settings sheet: portrait first, full names", async () => {
    const r = await rig();
    const el = await detail(r, r.store.state.frames[0] as FrameEntry);
    const control = el.shadowRoot?.querySelector(".orient af-segmented") as (HTMLElement & { options: { id: string; label: string }[] }) | null;
    expect(control?.options.map((o) => [o.id, o.label])).toEqual([
      ["portrait", "Hochformat"],
      ["landscape", "Querformat"],
    ]);
  });

  it("hides the orientation control from non-admins", async () => {
    const r = await rig();
    r.store.state = { ...r.store.state, isAdmin: false };
    const el = await detail(r, r.store.state.frames[0] as FrameEntry);
    expect(el.shadowRoot?.querySelector(".orient")).toBeNull();
  });

  it("flips the mounting within its orientation", () => {
    expect([0, 90, 180, 270].map(flipped)).toEqual([180, 270, 0, 90]);
  });

  it("does not repeat the frame's name in its own ticket nor the ticket's job in the history", async () => {
    const r = await rig();
    const id = "AA0000000001";
    const live = delivery("confirming", { id: "live-1", device_id: id });
    r.store.state = { ...r.store.state, deliveries: [live, ...r.store.state.deliveries.filter((d) => d.device_id !== id)] };
    const el = await detail(r, r.store.frame(id) as FrameEntry);
    const ticket = el.shadowRoot?.querySelector("af-ticket") as AfTicket | null;
    expect(ticket).toBeTruthy();
    await ticket?.updateComplete;
    expect(ticket?.shadowRoot?.querySelector(".to")).toBeNull();
    const rows = [...(el.shadowRoot?.querySelectorAll("af-activity-row") ?? [])] as unknown as { delivery: DeliveryEntry }[];
    expect(rows.map((row) => row.delivery.id)).not.toContain("live-1");
  });
});

describe("activity row", () => {
  it("names a running phase once: on the open bar, not again in the result column", async () => {
    const r = await rig();
    const row = document.createElement("af-activity-row") as HTMLElement & { delivery: DeliveryEntry; expandable: boolean; updateComplete: Promise<unknown> };
    row.delivery = delivery("uploading");
    row.expandable = true;
    r.host.append(row);
    await row.updateComplete;
    expect(row.shadowRoot?.querySelector(".status")).toBeNull();
    row.delivery = delivery("shown");
    await row.updateComplete;
    expect(row.shadowRoot?.querySelector(".status")?.textContent?.trim()).toBe("Angezeigt");
  });
});

describe("activity row: result and reason", () => {
  type Row = HTMLElement & { delivery: DeliveryEntry; expandable: boolean; updateComplete: Promise<unknown> };
  async function open(r: Rig, d: DeliveryEntry): Promise<Row> {
    const row = document.createElement("af-activity-row") as Row;
    row.delivery = d;
    row.expandable = true;
    r.host.append(row);
    await row.updateComplete;
    const item = row.shadowRoot!.querySelector("af-list-item") as HTMLElement & { updateComplete: Promise<unknown> };
    await item.updateComplete;
    item.shadowRoot!.querySelector<HTMLElement>("button.row")!.click();
    await row.updateComplete;
    return row;
  }

  it("names an expired job 'Nicht angekommen' and in English 'Not delivered'", async () => {
    const r = await rig();
    const row = await open(r, delivery("expired"));
    expect(row.shadowRoot!.querySelector(".status")!.textContent!.trim()).toBe("Nicht angekommen");
    setLanguage("en");
    try {
      row.delivery = { ...row.delivery };
      await row.updateComplete;
      expect(row.shadowRoot!.querySelector(".status")!.textContent!.trim()).toBe("Not delivered");
    } finally {
      setLanguage("de");
    }
  });

  it("opens a finished job that did not arrive with a one-line reason and 'Erneut senden'", async () => {
    const r = await rig();
    for (const [phase, reason, resend] of [
      ["expired", "Der Auftrag wartete mehr als 30 Minuten hinter einem anderen und ist verfallen. Büro links zeigt weiter das vorige Bild.", true],
      ["failed", "Die SwitchBot-Cloud hat das Bild nicht angenommen: Zeitüberschreitung. Büro links zeigt weiter das vorige Bild.", true],
      ["cancelled", "Du hast den Auftrag abgebrochen.", true],
      ["shown", null, false],
    ] as const) {
      const row = await open(r, delivery(phase, { error: phase === "failed" ? "Zeitüberschreitung" : null }));
      const p = row.shadowRoot!.querySelector<HTMLElement>(".detail .reason");
      // a failure uses the shared notice (danger marker, sentence in the text token); the others stay a plain line
      expect(p?.tagName === "AF-NOTICE", phase).toBe(phase === "failed");
      expect(p ? (p.getAttribute("text") ?? p.textContent!.trim()) : null, phase).toBe(reason);
      const status = row.shadowRoot!.querySelector<HTMLElement>(".status");
      expect(status?.getAttribute("style") ?? "", phase).not.toMatch(/color:/);
      const buttons = [...row.shadowRoot!.querySelectorAll<HTMLElement>(".actions af-button")].map((b) => b.textContent!.trim());
      expect(buttons.includes("Erneut senden"), phase).toBe(resend);
      row.remove();
    }
  });

  it("marks a replaced job neutral, not with the panel red", async () => {
    const r = await rig();
    const row = await open(r, delivery("replaced"));
    expect(row.shadowRoot!.querySelector<HTMLElement>(".status")?.getAttribute("style")).not.toContain("--af-accent");
    row.remove();
  });

  it("explains the extra steps of a full frame inline", async () => {
    const r = await rig();
    const row = await open(r, delivery("shown", { timings: { prepare: 2, backup: 3, evict: 4, upload: 5, confirm: 6 } }));
    expect([...row.shadowRoot!.querySelectorAll(".steps")].map((p) => p.textContent!.trim())).toEqual([
      "Sichern: Bilder vom Rahmen in der Bibliothek gesichert",
      "Platz schaffen: altes Bild vom Rahmen gelöscht",
    ]);
    row.remove();
    const plain = await open(r, delivery("shown", { timings: { prepare: 2, upload: 5, confirm: 6 } }));
    // no step sentence: only the closing line that holds the guide link
    const closing = [...plain.shadowRoot!.querySelectorAll(".steps")];
    expect(closing.map((p) => p.textContent!.trim())).toEqual([""]);
    expect(closing[0]!.querySelector("af-help[text]")).not.toBeNull();
  });

  it("is one shared list item: the status line sits in its meta slot under the title", async () => {
    const { AfActivityRow } = await import("../src/views/frames/activity-row");
    const text = [AfActivityRow.styles]
      .flat(3)
      .map((s) => (s as { cssText?: string }).cssText ?? "")
      .join("\n");
    expect(text).not.toMatch(/grid-template-columns: var\(--_col-time\)/);
    const r = await rig();
    const row = document.createElement("af-activity-row") as Row;
    row.delivery = delivery("failed");
    r.host.append(row);
    await row.updateComplete;
    const status = row.shadowRoot!.querySelector<HTMLElement>("[slot=meta] .status")!;
    expect(status.textContent!.trim()).toBe("Fehlgeschlagen");
    expect(status.querySelector(".swatch")).not.toBeNull();
  });
});

describe("frame unit label", () => {
  it("puts the device name first, the picture title under it and the next change as a clock line", async () => {
    const r = await rig();
    const planned = r.store.state.frames.find((f) => f.current_title && f.next_change?.title && f.status?.online !== false) as FrameEntry;
    const unit = document.createElement("af-frame-unit") as HTMLElement & { deviceId: string; updateComplete: Promise<unknown> };
    unit.deviceId = planned.info.device_id;
    r.host.append(unit);
    await unit.updateComplete;
    const label = unit.shadowRoot!.querySelector(".label")!;
    expect(label.querySelector(".art")?.getAttribute("data-title")).toBe(planned.info.name);
    expect(label.querySelector(".sub")?.getAttribute("data-title")).toBe(planned.current_title);
    expect(label.querySelector(".fact.next")?.textContent?.replace(/\s+/g, " ").trim()).toMatch(new RegExp(`\\b\\d{1,2}:\\d\\d\\b.* ${planned.next_change!.title}$`));
  });

  it("is what the kit shows: every frame hangs on the wall as a unit, also in the states table", async () => {
    const r = await rig();
    const kit = document.createElement("af-kit-view") as HTMLElement & { updateComplete: Promise<unknown> };
    r.host.append(kit);
    await kit.updateComplete;
    const root = kit.shadowRoot!;
    expect(root.querySelectorAll(".wall > af-frame-unit")).toHaveLength(r.store.state.frames.length);
    expect(root.querySelectorAll("#states af-frame-unit").length).toBeGreaterThan(0);
    expect(root.querySelector("af-frame-card")).toBeNull();
  });

  it("frame detail names the schedule of the next change in plain text, not as a picture title", async () => {
    const r = await rig();
    const planned = r.store.state.frames.find((f) => f.next_change?.title) as FrameEntry;
    const el = await detail(r, planned);
    // next_change.title is the schedule's name (wire.py), so it never takes the picture title style
    const shows = el.shadowRoot?.querySelector("af-frame-shows")?.shadowRoot;
    expect(shows?.querySelector(".next-title")).toBeNull();
    expect(shows?.querySelector(".sentence")?.textContent).toContain("Abstrakt");
  });
});

describe("offline frame status line", () => {
  it("keeps the old age neutral: red offline is the only alarm colour", async () => {
    const r = await rig();
    const off = r.store.state.frames.find((f) => f.status?.online === false) as FrameEntry;
    expect(off).toBeTruthy();
    const old = new Date(Date.now() - 60 * 60_000).toISOString();
    const entry = { ...off, status: { ...off.status!, observed_at: old } } as FrameEntry;
    r.store.state = { ...r.store.state, frames: r.store.state.frames.map((f) => (f.info.device_id === off.info.device_id ? entry : f)) };
    const el = await detail(r, entry);
    const facts = [...(el.shadowRoot?.querySelectorAll(".facts .fact") ?? [])];
    expect(facts.some((f) => f.classList.contains("bad"))).toBe(true);
    expect(facts.some((f) => f.classList.contains("warn"))).toBe(false);
  });
});

describe("frame detail: history and offline facts", () => {
  it("lists a failed job that still has its ticket instead of claiming nothing was sent", async () => {
    const r = await rig();
    const id = "AA0000000001";
    const failed = delivery("failed", { id: "failed-1", device_id: id, error: "x" });
    r.store.state = { ...r.store.state, deliveries: [failed] };
    expect(r.store.dockDeliveries().some((d) => d.id === "failed-1")).toBe(true);
    const el = await detail(r, r.store.frame(id) as FrameEntry);
    const rows = [...(el.shadowRoot?.querySelectorAll("af-activity-row") ?? [])] as unknown as { delivery: DeliveryEntry }[];
    expect(rows.map((row) => row.delivery.id)).toContain("failed-1");
    expect(el.shadowRoot?.textContent).not.toContain("Noch nichts gesendet");
  });

  it("puts the status facts first and a secondary recheck with its cost in the offline notice, with a neutral battery", async () => {
    const r = await rig();
    const off = r.store.state.frames.find((f) => f.status?.online === false) as FrameEntry;
    const entry = { ...off, status: { ...off.status!, battery: 9 } } as FrameEntry;
    r.store.state = { ...r.store.state, frames: r.store.state.frames.map((f) => (f.info.device_id === off.info.device_id ? entry : f)) };
    const el = await detail(r, entry);
    const root = el.shadowRoot!;
    expect(root.querySelector(".facts af-button")).toBeNull();
    const recheck = root.querySelector('af-notice[tone="danger"] af-button');
    expect(recheck?.textContent?.trim()).toBe("Erneut prüfen");
    expect(recheck?.getAttribute("variant")).toBe("secondary");
    expect(root.querySelector('af-notice[tone="danger"]')?.getAttribute("detail")).toMatch(/^Kostet einen Abruf\. Heute noch \d+ von \d+\.$|Abruf/);
    const facts = [...root.querySelectorAll(".facts .fact")];
    expect(facts.some((f) => f.classList.contains("low") || f.classList.contains("warn"))).toBe(false);
  });
});

describe("offline battery stays neutral", () => {
  it("on the wall plate", async () => {
    const r = await rig();
    const off = r.store.state.frames.find((f) => f.status?.online === false) as FrameEntry;
    const entry = { ...off, status: { ...off.status!, battery: 9 } } as FrameEntry;
    r.store.state = { ...r.store.state, frames: r.store.state.frames.map((f) => (f.info.device_id === off.info.device_id ? entry : f)) };
    const unit = document.createElement("af-frame-unit") as HTMLElement & { deviceId: string; updateComplete: Promise<unknown> };
    unit.deviceId = off.info.device_id;
    r.host.append(unit);
    await unit.updateComplete;
    // offline is the one alarm: the item says new pictures wait, a low battery stays out of it
    expect(unit.shadowRoot?.querySelector(".fact.battery")).toBeNull();
    expect(unit.shadowRoot?.querySelector(".fact.waiting")).toBeTruthy();
  });
});

describe("activity row while the live bar is open", () => {
  it("leaves the status word out, the bar names the phase", async () => {
    const r = await rig();
    const row = document.createElement("af-activity-row") as HTMLElement & { delivery: DeliveryEntry; expandable: boolean; updateComplete: Promise<unknown> };
    row.delivery = delivery("uploading");
    row.expandable = true;
    r.host.append(row);
    await row.updateComplete;
    expect(row.shadowRoot?.querySelector(".status")).toBeNull();
    row.delivery = delivery("shown");
    await row.updateComplete;
    expect(row.shadowRoot?.querySelector(".status")).not.toBeNull();
  });
});

describe("frame detail: control bar on a phone", () => {
  it("keeps the picture position between the stepping buttons at 390 px", async () => {
    const r = await rig();
    const frame = r.store.state.frames.find((f) => f.info.device_id === "AA0000000001") as FrameEntry;
    const el = await detail(r, frame);
    const inner = el as unknown as { width: number; resize: ResizeObserver };
    inner.resize.disconnect();
    inner.width = 390;
    await el.updateComplete;
    await vi.waitFor(() => expect(el.shadowRoot?.querySelector(".pos")?.textContent?.trim()).toMatch(/^\d+ \/ \d+$/));
  });
});
