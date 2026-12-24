// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Rotation } from "../src/api/contract";
import type { Store } from "../src/data/store";
import { focusButton } from "../src/styles/focus";
import type { AfObFrameSetup } from "../src/views/onboarding/ob-frame-setup";
import type { AfViewOnboarding } from "../src/views/onboarding/onboarding-view";
import { rig, view } from "./helpers/onboarding-rig";

afterEach(() => document.body.replaceChildren());

const wait = async (el: AfViewOnboarding, rounds = 10): Promise<void> => {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise((r) => setTimeout(r, 5));
    await el.updateComplete;
  }
};
const root = (el: Element): ShadowRoot => el.shadowRoot!;
const storeOf = (el: AfViewOnboarding): Store => (el as unknown as { store: { value: Store } }).store.value;
const css = (tag: string): string => (customElements.get(tag) as unknown as { styles: { cssText: string }[] }).styles.map((s) => s.cssText).join("");

describe("frames chapter: the cards stay under the hands", () => {
  it("keeps every card where it is when a new name sorts elsewhere", async () => {
    const el = await view("default", "frames");
    await wait(el);
    const cards = (): AfObFrameSetup[] => [...root(el).querySelectorAll("af-ob-frame-setup")];
    const before = cards();
    const ids = before.map((c) => c.entry.info.device_id);
    // every first card of a room with a neighbour gets a name that sorts last
    for (const card of before) await storeOf(el).actions.updateFrame(card.entry.info.device_id, { name: `Z ${100 - ids.indexOf(card.entry.info.device_id)}` });
    await wait(el);
    expect(cards().map((c) => c.entry.info.device_id)).toEqual(ids);
    expect(cards().every((c, i) => c === before[i])).toBe(true);
  });

  it.each(["", "   "])("puts the old name back when the field is left holding %j", async (blank) => {
    const { store, host } = await rig("default");
    const card = document.createElement("af-ob-frame-setup") as AfObFrameSetup;
    card.entry = store.state.frames[0]!;
    host.append(card);
    await card.updateComplete;
    const field = root(card).querySelector("af-field")! as HTMLElement & { value: string };
    field.dispatchEvent(new CustomEvent("af-input", { detail: blank }));
    await card.updateComplete;
    field.dispatchEvent(new FocusEvent("focusout"));
    await card.updateComplete;
    expect(field.value).toBe(card.entry.info.name);
  });
});

describe("automation chapter: one slideshow, told as created", () => {
  const create = (el: AfViewOnboarding): HTMLElement => root(el).querySelector<HTMLElement>(".card-foot af-button")!;

  it("locks the hour, the target and the album once the slideshow exists", async () => {
    const el = await view("default", "automation");
    await wait(el);
    create(el).click();
    await wait(el);
    expect(root(el).querySelector(".card-foot af-notice")).not.toBeNull();
    const hours = root(el).querySelector("af-segmented") as HTMLElement & { value: string; options: { id: string; disabled?: boolean }[] };
    expect(hours.options.filter((o) => !o.disabled).map((o) => o.id)).toEqual([hours.value]);
    const radios = [...root(el).querySelectorAll<HTMLElement & { selected: boolean; disabled: boolean }>(".controls af-list-item")];
    expect(radios.length).toBeGreaterThan(1);
    expect(radios.every((r) => r.disabled !== r.selected)).toBe(true);
  });

  it("creates one slideshow when asked twice before the first answer", async () => {
    const el = await view("default", "automation");
    await wait(el);
    const upsert = vi.spyOn(storeOf(el).actions, "upsertRotation").mockReturnValue(new Promise<Rotation>(() => undefined));
    create(el).click();
    create(el).click();
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it("creates one album of all pictures when asked twice before the first answer", async () => {
    const el = await view("obNoAlbums", "automation");
    await wait(el);
    const album = vi.spyOn(storeOf(el).actions, "createAlbum").mockReturnValue(new Promise(() => undefined));
    const inside = el as unknown as { createAllAlbum(): Promise<unknown> };
    void inside.createAllAlbum();
    void inside.createAllAlbum();
    await wait(el);
    expect(album).toHaveBeenCalledTimes(1);
  });
});

describe("chapters that replace the pressed button", () => {
  it("moves the focus from 'create wall' to the chapter's heading", async () => {
    const el = await view("firstrun", "walls");
    const storeState = storeOf(el);
    (storeState as unknown as { set(p: object): void }).set({ places: [] });
    await wait(el);
    const button = root(el).querySelector<HTMLElement>("af-empty af-button")!;
    focusButton(button);
    expect(root(el).activeElement).toBe(button);
    button.click();
    await wait(el, 30);
    expect(root(el).activeElement?.localName).toBe("h1");
  });
});

describe("onboarding layout on a phone", () => {
  it("holds the automation card to the page width", () => {
    expect(css("af-view-onboarding")).toMatch(/\.auto \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  });

  it("wraps the footer instead of cutting the next button off", () => {
    expect(css("af-view-onboarding")).toMatch(/:host\(\[narrow\]\) \.foot \{[^}]*flex-wrap: wrap/);
    expect(css("af-view-onboarding")).toMatch(/:host\(\[narrow\]\) \.foot af-button\.next \{[^}]*flex: 1 0 auto/);
  });
});
