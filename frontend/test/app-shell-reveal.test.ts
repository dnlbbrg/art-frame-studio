// @vitest-environment happy-dom
// A ticket's Details must show its job: whatever filter the activity page has, and also when the address stays the same.
import { ContextProvider } from "@lit/context";
import type { LitElement } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FINAL_PHASES } from "../src/api/contract";
import { ArtframeStudioPanel } from "../src/app-shell";
import { sizeContext } from "../src/data/layout";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { parseRoute } from "../src/nav";
import { deepActiveElement } from "../src/styles/focus";
import "../src/views/frames/activity-view";

afterEach(() => document.body.replaceChildren());

type Row = HTMLElement & { open: boolean; dataset: { id: string } };

async function log() {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0, fixture: "phases" }));
  const job = store.state.deliveries.find((d) => d.phase === "failed")!;
  const host = document.createElement("div");
  document.body.append(host);
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const view = document.createElement("af-view-activity") as LitElement & { route: unknown };
  view.route = parseRoute("/activity");
  host.append(view);
  await view.updateComplete;
  const row = (): Row | undefined => [...view.shadowRoot!.querySelectorAll<Row>("af-activity-row")].find((r) => r.dataset.id === job.id);
  const search = async (text: string): Promise<void> => {
    view.shadowRoot!.querySelector("af-field.search")!.dispatchEvent(new CustomEvent("af-input", { detail: text }));
    await view.updateComplete;
  };
  const address = `/activity/${job.device_id}?delivery=${job.id}`;
  return { store, job, view, row, search, address };
}

describe("activity: the job the address names", () => {
  it("clears a search that would hide it", async () => {
    const s = await log();
    await s.search("no picture is called this");
    expect(s.row()).toBeUndefined();
    s.view.route = parseRoute(s.address);
    await s.view.updateComplete;
    expect(s.row()?.open).toBe(true);
  });

  it("comes back, opened, when Details is pressed again on the same address", async () => {
    const s = await log();
    s.view.route = parseRoute(s.address);
    await s.view.updateComplete;
    s.row()!.open = false;
    await s.search("no picture is called this");
    s.view.dispatchEvent(new CustomEvent("af-reveal"));
    await vi.waitFor(() => expect(s.row()?.open).toBe(true));
  });

  it("puts the keyboard focus on the revealed row", async () => {
    const s = await log();
    s.view.route = parseRoute(s.address);
    await s.view.updateComplete;
    s.view.dispatchEvent(new CustomEvent("af-reveal"));
    await vi.waitFor(() => {
      const item = s.row()!.shadowRoot!.querySelector("af-list-item")!;
      expect(deepActiveElement()).toBe(item.shadowRoot!.querySelector("button.row"));
    });
  });

  it("puts the focus on the row of a delivery still under way, which has no button", async () => {
    const s = await log();
    const live = s.store.state.deliveries.find((d) => !FINAL_PHASES.has(d.phase))!;
    s.view.route = parseRoute(`/activity/${live.device_id}?delivery=${live.id}`);
    await s.view.updateComplete;
    s.view.dispatchEvent(new CustomEvent("af-reveal"));
    await vi.waitFor(() => expect((deepActiveElement() as HTMLElement | null)?.dataset.id).toBe(live.id));
  });

  it("keeps a filter that already shows it", async () => {
    const s = await log();
    await s.search(s.job.image_title ?? "");
    s.view.route = parseRoute(s.address);
    await s.view.updateComplete;
    expect((s.view.shadowRoot!.querySelector("af-field.search") as unknown as { value: string }).value).toBe(s.job.image_title ?? "");
  });
});

describe("app shell: a ticket's Details", () => {
  it("tells the shown page to reveal the job when the address is already open", async () => {
    const panel = new ArtframeStudioPanel();
    await panel.store.start(createMockTransport({ delayScale: 0, fixture: "phases" }));
    const job = panel.store.state.deliveries[0]!;
    const view = document.createElement("div");
    const heard = vi.fn();
    view.addEventListener("af-reveal", heard);
    const scrolled = vi.fn();
    Object.defineProperty(panel, "outlet", { get: () => ({ activeView: view, scrollActiveToTop: scrolled }) });
    const details = (): void => (panel as unknown as { onDeliveryDetails(e: CustomEvent): void }).onDeliveryDetails(new CustomEvent("af-delivery-details", { detail: { id: job.id } }));
    details(); // goes to the page
    details(); // already there
    expect(heard).toHaveBeenCalledTimes(1);
    expect(scrolled).not.toHaveBeenCalled();
    // choosing the same address without a Details request still scrolls to the top
    panel.navigate(`/artframe-studio/activity/${job.device_id}?delivery=${job.id}`);
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it("forgets the request when the shown view keeps the person on its page", async () => {
    const panel = new ArtframeStudioPanel();
    await panel.store.start(createMockTransport({ delayScale: 0, fixture: "phases" }));
    const job = panel.store.state.deliveries[0]!;
    const heard = vi.fn();
    const view = document.createElement("div") as HTMLElement & { leaveGuard?: () => Promise<boolean> | null };
    view.addEventListener("af-reveal", heard);
    view.leaveGuard = () => Promise.resolve(false);
    const scrolled = vi.fn();
    Object.defineProperty(panel, "outlet", { get: () => ({ activeView: view, scrollActiveToTop: scrolled }) });
    (panel as unknown as { onDeliveryDetails(e: CustomEvent): void }).onDeliveryDetails(new CustomEvent("af-delivery-details", { detail: { id: job.id } }));
    await Promise.resolve();
    // later, with nothing to guard, choosing the page on screen scrolls to the top again
    view.leaveGuard = () => null;
    panel.navigate("/artframe-studio/wall");
    panel.navigate("/artframe-studio/wall");
    expect(heard).not.toHaveBeenCalled();
    expect(scrolled).toHaveBeenCalled();
  });
});
