// @vitest-environment happy-dom
// The attached shell with its real outlet and pages: what only shows up once a page has been left and come back to,
// and what the shortcut overview reads off the page on screen.
import type { LitElement } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ArtframeStudioPanel } from "../src/app-shell";
import { createMockTransport } from "../src/data/mock";

(HTMLElement.prototype as { animate?: unknown }).animate = undefined;

afterEach(() => document.body.replaceChildren());

type Row = HTMLElement & { open: boolean; dataset: { id: string } };
type Dialog = LitElement & { open: boolean };

async function panelOn(path: string, fixture: string) {
  const panel = new ArtframeStudioPanel();
  panel.route = { prefix: "/artframe-studio", path };
  await panel.store.start(createMockTransport({ delayScale: 0, fixture }));
  document.body.append(panel);
  const view = (tag: string): Promise<LitElement> =>
    vi.waitFor(async () => {
      panel.requestUpdate();
      await panel.updateComplete;
      const active = (panel as unknown as { outlet?: { activeView: LitElement | null } }).outlet?.activeView;
      if (active?.localName !== tag) throw new Error(`${tag} is not shown yet`);
      await active.updateComplete;
      return active;
    });
  const go = (href: string): void => panel.navigate(`/artframe-studio${href}`);
  /** The keys the overview lists for the page on screen. */
  const keys = async (): Promise<string[]> => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "?" }));
    await panel.updateComplete;
    const dialog = panel.shadowRoot!.querySelector<Dialog>("af-dialog-shortcuts")!;
    await dialog.updateComplete;
    expect(dialog.open).toBe(true);
    return [...dialog.shadowRoot!.querySelectorAll("kbd")].map((k) => k.textContent!.trim());
  };
  return { panel, view, go, keys };
}

describe("app shell: a ticket's Details", () => {
  it("brings the job forward on a page that was left and is come back to", async () => {
    const s = await panelOn("/wall", "phases");
    const job = s.panel.store.state.deliveries.find((d) => d.phase === "failed")!;
    const details = (): boolean => s.panel.dispatchEvent(new CustomEvent("af-delivery-details", { detail: { id: job.id } }));
    details();
    const log = await s.view("af-view-activity");
    const row = (): Row | undefined => [...log.shadowRoot!.querySelectorAll<Row>("af-activity-row")].find((r) => r.dataset.id === job.id);
    await vi.waitFor(() => expect(row()?.open).toBe(true));
    log.shadowRoot!.querySelector("af-field.search")!.dispatchEvent(new CustomEvent("af-input", { detail: "no picture is called this" }));
    await log.updateComplete;
    expect(row()).toBeUndefined();
    s.go("/wall");
    await s.view("af-view-wall");
    details(); // the kept page gets the address it already had
    await vi.waitFor(() => expect(row()?.open).toBe(true));
  });
});

describe("app shell: the shortcut overview follows what the page offers", () => {
  it.each([
    ["/activity", "af-view-activity", "phases", true],
    ["/activity", "af-view-activity", "empty", false],
    ["/wall", "af-view-wall", "default", true],
    ["/library", "af-view-library", "default", true],
  ])("lists '/' on %s (%s, fixture %s): %s", async (path, tag, fixture, listed) => {
    const s = await panelOn(path, fixture);
    const page = await s.view(tag);
    await vi.waitFor(() => expect(!!page.shadowRoot!.querySelector("af-field.search, af-wall-picker.tray")).toBe(listed));
    expect((await s.keys()).includes("/")).toBe(listed);
  });

  it("lists no search on a wall without frames, where a sentence stands in the tray's place", async () => {
    const s = await panelOn("/wall", "default");
    const wall = await s.view("af-view-wall");
    const place = s.panel.store.state.places[0]!;
    (s.panel.store as unknown as { set(p: object): void }).set({ places: [{ ...place, placements: [] }] });
    await vi.waitFor(() => expect(wall.shadowRoot!.querySelector(".place-empty")).not.toBeNull());
    const keys = await s.keys();
    expect(keys).not.toContain("/");
    expect(keys).toContain("F");
  });

  it("lists no search while the wall is edited: the tray is folded away", async () => {
    const s = await panelOn("/wall", "default");
    const wall = await s.view("af-view-wall");
    await vi.waitFor(() => expect(wall.shadowRoot!.querySelector("af-wall-picker.tray")).not.toBeNull());
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "e" }));
    await vi.waitFor(() => expect(wall.shadowRoot!.querySelector(".tray-wrap.folded")).not.toBeNull());
    const keys = await s.keys();
    expect(keys).not.toContain("/");
    expect(keys).toContain("E");
  });

  it("lists neither wall editing nor presenting while there is no wall", async () => {
    const s = await panelOn("/wall", "default");
    await s.view("af-view-wall");
    (s.panel.store as unknown as { set(p: object): void }).set({ places: [] });
    const keys = await s.keys();
    expect(keys).not.toContain("E");
    expect(keys).not.toContain("F");
  });
});
