// @vitest-environment happy-dom
/** The own photo editor's width and line length: an emptied field is no entry, never a 0. */
import { afterEach, describe, expect, it } from "vitest";
import type { AfWallPhotos } from "../src/views/wall/wall-photos";
import type { AfViewWall } from "../src/views/wall/wall-view";
import { hosts, mount } from "./helpers/wall-view-rig";

afterEach(() => {
  document.body.innerHTML = "";
  hosts.length = 0;
});

const settle = async (...els: { updateComplete: Promise<unknown> }[]): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await Promise.all(els.map((e) => e.updateComplete));
    await new Promise((ok) => setTimeout(ok, 0));
  }
};

describe("the own photo editor", () => {
  it("ignores an emptied width or length: the figure stays", async () => {
    const { view, store } = await mount("wallscale");
    await settle(view as AfViewWall);
    const photos = view.shadowRoot!.querySelector("af-wall-photos.place-photos") as AfWallPhotos;
    const own = await store.actions.uploadBackground(new File([new Uint8Array([0xff, 0xd8, 1])], "a.jpg", { type: "image/jpeg" }), "Flur");
    photos.edit(own.id);
    await settle(photos);
    const root = photos.shadowRoot!;
    const change = async (sel: string, id: string): Promise<void> => {
      root.querySelector(sel)!.dispatchEvent(new CustomEvent("af-change", { detail: id }));
      await settle(photos);
    };
    const emptied = async (sel: string): Promise<[string, string]> => {
      const field = root.querySelector<HTMLElement & { value: string }>(sel)!;
      const before = field.value;
      const box = field.shadowRoot!.querySelector("input")!;
      box.value = "";
      box.dispatchEvent(new Event("change"));
      await settle(photos);
      return [before, field.value];
    };
    await change("af-segmented.steps", "scale");
    const [width, widthAfter] = await emptied("af-field.width");
    expect([width, widthAfter]).toEqual(["3", "3"]);
    await change("af-segmented:not(.steps)", "line");
    const [length, lengthAfter] = await emptied("af-field.length");
    expect(Number(length)).toBeGreaterThan(0);
    expect(lengthAfter).toBe(length);
  });
});
