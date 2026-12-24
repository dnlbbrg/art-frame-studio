// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, describe, expect, it } from "vitest";
import type { BackgroundEntry } from "../src/api/contract";
import type { AfMenu } from "../src/components/af-menu";
import type { AfThumb } from "../src/components/af-thumb";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { AfWallBackgrounds } from "../src/views/wall/wall-panels";

const walls: BackgroundEntry[] = ["a", "b"].map((id) => ({ id, name: `Wall ${id}`, shipped: true, url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", default_slots: [] }));

afterEach(() => (document.body.innerHTML = ""));

async function mount(value: string): Promise<{ el: AfWallBackgrounds; thumbs: AfThumb[] }> {
  const el = document.createElement("af-wall-backgrounds") as AfWallBackgrounds;
  el.backgrounds = walls;
  el.value = value;
  document.body.append(el);
  await el.updateComplete;
  const thumbs = [...el.shadowRoot!.querySelectorAll<AfThumb>("af-thumb")];
  await Promise.all(thumbs.map((t) => t.updateComplete));
  return { el, thumbs };
}

describe("wall background choice on the shared option tile (af-thumb radio)", () => {
  it.each(["a", "b", ""])("marks only the selected wall (value %j) as checked", async (value) => {
    const { thumbs } = await mount(value);
    expect(thumbs.map((t) => t.getAttribute("role"))).toEqual(["radio", "radio"]);
    expect(thumbs.map((t) => t.getAttribute("aria-checked"))).toEqual(walls.map((w) => String(w.id === value)));
  });

  it("is one radiogroup with one tab stop, and focus does not select", async () => {
    const { el, thumbs } = await mount("b");
    expect(el.shadowRoot!.querySelector('[role="radiogroup"]')).not.toBeNull();
    expect(thumbs.map((t) => t.tabIndex)).toEqual([-1, 0]);
    thumbs[0]!.focus();
    expect(thumbs[0]!.getAttribute("aria-checked")).toBe("false");
  });

  it("fires af-change with the wall id on click and names the wall under the picture", async () => {
    const { el, thumbs } = await mount("a");
    const seen: string[] = [];
    el.addEventListener("af-change", (e) => seen.push((e as CustomEvent<string>).detail));
    thumbs[1]!.click();
    expect(seen).toEqual(["b"]);
    expect(thumbs[1]!.querySelector('[slot="caption"]')?.textContent).toBe("Wall b");
  });

  it("draws no ring, check or hover layer of its own: the tile brings them", async () => {
    const css = ([] as unknown[])
      .concat(AfWallBackgrounds.styles)
      .map((s) => (s as { cssText?: string }).cssText ?? "")
      .join("");
    expect(css).not.toMatch(/\.thumb\b|\.tick/);
  });
});

describe("AfWallBackgrounds upload tile face", () => {
  it("is a raised face with a tonal rule and primary text, so it reads in dark mode", () => {
    const css = ([] as unknown[])
      .concat(AfWallBackgrounds.styles)
      .map((s) => (s as { cssText?: string }).cssText ?? "")
      .join("");
    const face = css.match(/\.add-face\s*\{[^}]*\}/)?.[0] ?? "";
    expect(face).toContain("background: var(--af-surface-raised)");
    expect(face).toContain("var(--af-line-strong)");
    expect(face).toContain("color: var(--af-text)");
    expect(face).not.toContain("surface-sunken");
  });
});

describe("deleting an own photo from the choice", () => {
  it("says what goes on the first render already, naming the walls on it", async () => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
    const [place] = store.state.places;
    const own: BackgroundEntry = { id: place!.background_id, name: "Mine", shipped: false, url: walls[0]!.url, default_slots: [] };
    const unused: BackgroundEntry = { ...own, id: "unused" };
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    const el = document.createElement("af-wall-backgrounds") as AfWallBackgrounds;
    el.manage = true;
    el.backgrounds = [own, unused];
    host.append(el);
    document.body.append(host);
    await el.updateComplete;
    const hints = [...el.shadowRoot!.querySelectorAll<AfMenu>("af-menu.own-menu")].map((m) => m.items.find((i) => i.id === "delete")!.hint);
    expect(hints[0]).toContain(place!.name);
    expect(hints[1]).toBe("The photo is removed. No wall uses it.");
  });
});
