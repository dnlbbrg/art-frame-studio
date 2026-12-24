// @vitest-environment happy-dom
/** The keyboard focus stays with the work: what takes the focused control away hands the focus on. */
import { describe, expect, it, vi } from "vitest";
import { deepActiveElement, deepFocusables } from "../src/styles/focus";
import type { AfViewWall } from "../src/views/wall/wall-view";
import { all, mount, settle } from "./helpers/wall-view-rig";

// happy-dom knows no :focus-visible: the ring is what the test says it is
const ring = vi.hoisted(() => ({ on: true }));
vi.mock("../src/styles/focus", async (original) => ({ ...(await original<object>()), showsFocusRing: () => ring.on }));

type Internals = {
  editing: boolean;
  orderOpen: boolean;
  newPlaceOpen: boolean;
  presenting: boolean;
  nameDraft: string;
  places: { id: string; name: string; placements: unknown[] }[];
  place: { id: string };
  enterEdit: () => Promise<void>;
  openNewPlace: () => Promise<void>;
  submitNewPlace: () => Promise<unknown>;
  deletePlace: (place: unknown) => Promise<void>;
  exitPresent: () => Promise<void>;
};

async function rig(size: "wide" | "narrow" = "wide") {
  const { view, store } = await mount("default", size);
  await settle(view);
  const root = view.shadowRoot!;
  const navigate = (e: Event): void => {
    const id = decodeURIComponent((e as CustomEvent<string>).detail.split("/").pop()!);
    view.route = { section: "wall", params: [id], path: `/wall/${id}`, query: {} };
  };
  view.addEventListener("af-navigate", navigate);
  return { view, store, root, v: view as unknown as Internals };
}

/** The real control inside a component host. */
const control = (root: ParentNode, selector: string): HTMLElement => {
  const host = root.querySelector(selector)!;
  return deepFocusables(host.shadowRoot ?? host)[0] ?? (host as HTMLElement);
};
const rest = async (view: AfViewWall): Promise<void> => {
  for (let i = 0; i < 4; i++) await settle(view);
};
const focusedLabel = (): string | null | undefined => deepActiveElement()?.getAttribute("aria-label") ?? deepActiveElement()?.textContent?.trim();

describe("the keyboard focus on the wall", () => {
  it("returns to the pencil after Done", async () => {
    const { view, root, v } = await rig();
    await v.enterEdit();
    await rest(view);
    const done = [...root.querySelectorAll(".edit-tools > af-button")].at(-1)!;
    await (done as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    const button = done.shadowRoot!.querySelector("button")!;
    button.focus();
    button.click();
    await vi.waitFor(() => expect(focusedLabel()).toBe("Edit wall"));
  });

  it("leaves a pointer alone: no ring, no move, and no keyboard raised for the field", async () => {
    const { view, root, v } = await rig();
    await v.enterEdit();
    await rest(view);
    ring.on = false;
    const button = control(root, ".scale af-button");
    button.focus();
    button.click();
    await rest(view);
    expect(deepActiveElement()?.localName).not.toBe("input");
    ring.on = true;
  });

  it("moves into the width field the estimate opens", async () => {
    const { view, root, v } = await rig();
    await v.enterEdit();
    await rest(view);
    const button = control(root, ".scale af-button");
    button.focus();
    button.click();
    await vi.waitFor(() => expect(deepActiveElement()?.localName).toBe("input"));
  });

  it("returns to the button that started the presentation", async () => {
    const { view, root, v } = await rig();
    const present = control(root, '.tools af-icon-button[icon="fullscreen"]');
    present.focus();
    present.click();
    await rest(view);
    await v.exitPresent();
    await vi.waitFor(() => expect(deepActiveElement()).toBe(present));
  });

  it("goes to the shown wall's tab after that wall was deleted", async () => {
    const { view, root, v } = await rig();
    const second = v.places[1]!.id;
    view.route = { section: "wall", params: [second], path: "", query: {} };
    await vi.waitFor(() => expect(v.place.id).toBe(second));
    // the cross-fade to it has to be over, as it is by the time a person opens the menu
    await vi.waitFor(() => expect((view as unknown as { switching: boolean }).switching).toBe(false));
    await rest(view);
    const doomed = v.place;
    control(root, '.tools af-icon-button[icon="more"]').focus();
    await v.deletePlace(doomed);
    await rest(view);
    await vi.waitFor(() => expect(deepActiveElement()?.getAttribute("role")).toBe("tab"));
    expect(deepActiveElement()!.getAttribute("aria-selected")).toBe("true");
  });

  it("goes to 'add frame' on a new, empty wall, after the dialog has left", async () => {
    const { view, root, v } = await rig();
    const add = control(root, "af-wall-tabs .add-place");
    add.focus();
    await v.openNewPlace();
    await rest(view);
    v.nameDraft = "Zz new";
    await v.submitNewPlace();
    await vi.waitFor(() => expect((deepActiveElement()?.getRootNode() as ShadowRoot).host?.classList.contains("add-trigger")).toBe(true));
  });

  it("stays on the arrow of the wall that moved, so Enter again moves the same wall on", async () => {
    const { view, v } = await rig();
    v.orderOpen = true;
    await rest(view);
    const [first] = v.places;
    const names = (): string[] => v.places.map((p) => p.name);
    const down = () => all(view.shadowRoot!, "af-icon-button").find((b) => b.getAttribute("label") === `Move ${first!.name} down`)!;
    await (down() as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    control(view.shadowRoot!, `af-icon-button[label="Move ${first!.name} down"]`).focus();
    for (let step = 1; step < v.places.length; step++) {
      (deepActiveElement() as HTMLElement).click();
      await vi.waitFor(() => expect(names().indexOf(first!.name)).toBe(step));
      // at the end its "down" is off: the focus takes the other arrow of the same wall
      const want = step === v.places.length - 1 ? "up" : "down";
      await vi.waitFor(() => expect(focusedLabel()).toBe(`Move ${first!.name} ${want}`));
    }
  });
});
