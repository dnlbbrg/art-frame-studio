// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import type { LitElement } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeliveryEntry } from "../src/api/contract";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import "../src/views/frames/activity-row";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function row(phase: DeliveryEntry["phase"] = "shown"): Promise<LitElement & { open: boolean }> {
  const store = new Store();
  await store.start(createMockTransport({ delayScale: 0 }));
  const delivery: DeliveryEntry = { ...store.state.deliveries[0]!, phase };
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  document.body.append(host);
  const el = document.createElement("af-activity-row") as LitElement & { open: boolean; delivery: DeliveryEntry; expandable: boolean };
  el.delivery = delivery;
  el.expandable = true;
  host.append(el);
  await el.updateComplete;
  return el;
}

describe("an activity row that a ticket's Details opens", () => {
  it("scrolls into view once it opens, not while it stays closed", async () => {
    const el = await row();
    const scroll = vi.fn();
    el.scrollIntoView = scroll;
    el.requestUpdate();
    await el.updateComplete;
    expect(scroll).not.toHaveBeenCalled();
    el.open = true;
    await el.updateComplete;
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.calls[0]![0]).toMatchObject({ block: "nearest" });
  });
});

describe("an activity row of a delivery that is still running", () => {
  const item = (el: LitElement): LitElement => el.shadowRoot!.querySelector("af-list-item") as LitElement;

  it("is no button and has no chevron: its bar stays open and a click could not change that", async () => {
    const el = await row("uploading");
    const root = item(el).shadowRoot!;
    expect(root.querySelector("button.row")).toBeNull();
    expect(root.querySelector(".chevron")).toBeNull();
    expect(root.querySelector(".panel")?.hasAttribute("inert")).toBe(false);
  });

  it("is a button with a chevron again once the delivery is done", async () => {
    const el = await row("shown");
    const root = item(el).shadowRoot!;
    expect(root.querySelector("button.row")?.getAttribute("aria-expanded")).toBe("false");
    expect(root.querySelector(".chevron")).not.toBeNull();
  });
});

describe("a failed delivery's help mark", () => {
  it("sits in the notice's sentence, not in its action slot", async () => {
    const el = await row("failed");
    const notice = el.shadowRoot!.querySelector("af-notice") as LitElement;
    await notice.updateComplete;
    expect(notice.shadowRoot!.querySelector(".sentence af-help")).not.toBeNull();
    expect(notice.querySelector("af-help")).toBeNull();
  });
});
