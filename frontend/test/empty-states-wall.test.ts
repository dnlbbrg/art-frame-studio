// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { setLanguage } from "../src/i18n";
import { all, buttons, headline, label, picker, settle, wall } from "./helpers/empty-states-wall-rig";

describe("wall empty states", () => {
  it("S: the wall copy keeps no dash, no exclamation mark and no ae/oe/ue stand-in", async () => {
    const { WALL_STRINGS } = await import("../src/views/wall/strings");
    for (const lang of [WALL_STRINGS.de, WALL_STRINGS.en]) {
      for (const [key, value] of Object.entries(lang)) {
        expect(value, key).not.toMatch(/[—–!]/);
        expect(value, key).not.toMatch(/,\s+(und|and)\b/);
      }
    }
  });

  it("E1: frames exist, no wall: the first wall picker with its preview", async () => {
    const { view } = await wall("wallNone");
    const first = view.shadowRoot!.querySelector("af-wall-first")!;
    expect(headline(first.shadowRoot!)).toBe("Noch keine Wand");
    expect(all(view.shadowRoot!, "af-empty")).toHaveLength(0);
    const create = all(first.shadowRoot!, "af-button.go")[0] as HTMLElement;
    expect(label(create)).toBe("Wand anlegen");
    expect(create.getAttribute("variant")).toBe("primary");
    // no setup link on this page
    expect(first.shadowRoot!.textContent).not.toContain("Anleitung");
    setLanguage("en", "24");
    await settle(view);
    expect(headline(first.shadowRoot!)).toBe("No wall yet");
    expect(label(all(first.shadowRoot!, "af-button.go")[0] as HTMLElement)).toBe("Create the wall");
  });

  it("E2: no wall, no admin rights", async () => {
    const { view } = await wall("wallNoneNonAdmin");
    expect(headline(view.shadowRoot!)).toBe("Noch keine Wand");
    const text = all(view.shadowRoot!, "af-empty")[0]!.shadowRoot!.querySelector(".text")?.textContent;
    expect(text).toBe("Ein Admin legt Wände an. Bis dahin sendest du Bilder über die Rahmen.");
    const [go] = buttons(view.shadowRoot!);
    expect(label(go)).toBe("Zu den Rahmen");
    expect(go?.getAttribute("variant")).toBe("secondary");
    let href = "";
    view.addEventListener("af-navigate", (e) => (href = (e as CustomEvent<string>).detail));
    go!.click();
    expect(href).toBe("/frames");
    setLanguage("en", "24");
    await settle(view);
    expect(headline(view.shadowRoot!)).toBe("No wall yet");
  });

  it("E3: no frames at all", async () => {
    const { view } = await wall("empty");
    expect(headline(view.shadowRoot!)).toBe("Noch keine Rahmen");
    const [primary] = buttons(view.shadowRoot!);
    expect(label(primary)).toBe("Integration öffnen");
    expect(primary?.getAttribute("variant")).toBe("primary");
    expect(primary?.getAttribute("trailing-icon")).toBe("external");
    // the setup guide is a quiet text link to the guide, no second button
    const guide = view.shadowRoot!.querySelector("af-help[text]");
    expect(guide?.textContent?.trim()).toBe("Anleitung zur Einrichtung");
    expect(guide?.getAttribute("topic")).toBe("help.setup.noFrames");
    setLanguage("en", "24");
    await settle(view);
    expect(headline(view.shadowRoot!)).toBe("No frames yet");
  });

  it("E3: no frames at all, no admin rights: no buttons", async () => {
    const { view } = await wall("wallNoFramesNonAdmin");
    expect(headline(view.shadowRoot!)).toBe("Noch keine Rahmen");
    expect(buttons(view.shadowRoot!)).toHaveLength(0);
  });

  it("E4: a wall without frames states it on the ground, no card", async () => {
    const { view } = await wall("wallBare");
    const bar = (): string | undefined => view.shadowRoot!.querySelector(".place-empty strong")?.textContent?.trim();
    expect(bar()).toBe("Noch kein Rahmen an dieser Wand");
    expect(view.shadowRoot!.querySelector(".slip")).toBeNull();
    const [primary] = buttons(view.shadowRoot!, ".place-empty");
    expect(label(primary)).toBe("Rahmen platzieren");
    expect(primary?.getAttribute("variant")).toBe("primary");
    expect(primary?.getAttribute("icon")).toBe("plus");
    setLanguage("en", "24");
    await settle(view);
    expect(bar()).toBe("No frame on this wall yet");
    primary!.click();
    await settle(view);
    expect((view as unknown as { editing: boolean }).editing).toBe(true);
  });

  it("E5: the wall photo does not load", async () => {
    const { view } = await wall("wallPhotoMissing");
    const stage = all(view.shadowRoot!, "af-wall-stage")[0] as HTMLElement;
    expect(view.shadowRoot!.querySelector("af-notice")).toBeNull();
    stage.shadowRoot!.querySelector(".bg img")!.dispatchEvent(new Event("error"));
    await settle(view);
    expect(stage.shadowRoot!.querySelector(".viewport.missing")).not.toBeNull();
    expect(stage.shadowRoot!.querySelector(".bg img")).toBeNull();
    const notice = view.shadowRoot!.querySelector("af-notice")!;
    expect(notice.getAttribute("text")).toBe("Das Foto dieser Wand fehlt. Die Rahmen hängen so lange auf leerem Grund.");
    const choose = notice.querySelector("af-button")!;
    expect(choose.textContent?.trim()).toBe("Foto wählen");
    expect(choose.getAttribute("variant")).toBe("secondary");
    expect(choose.getAttribute("icon")).toBe("camera");
    (choose as HTMLElement).click();
    await settle(view);
    expect((view as unknown as { backgroundOpen: boolean }).backgroundOpen).toBe(true);
    setLanguage("en", "24");
    await settle(view);
    expect(view.shadowRoot!.querySelector("af-notice")!.getAttribute("text")).toBe("The photo of this wall is missing. The frames hang on a plain ground until then.");
  });

  it("E6: the wall picker has no images", async () => {
    const { el } = await picker("nopictures");
    expect(headline(el.shadowRoot!)).toBe("Noch keine Bilder");
    expect(all(el.shadowRoot!, "af-empty")[0]?.getAttribute("tier")).toBe("section");
    const upload = buttons(el.shadowRoot!)[0]!;
    expect(label(upload)).toBe("Bilder hochladen");
    expect(upload.getAttribute("variant")).toBe("primary");
    expect(upload.getAttribute("icon")).toBe("upload");
    expect(all(el.shadowRoot!, "af-empty")[0]?.getAttribute("text")).toMatch(/^Lade ein Bild hoch, dann sendest du es hier an .+\.$/);
    setLanguage("en", "24");
    await settle(el);
    expect(headline(el.shadowRoot!)).toBe("No images yet");
  });

  it("E6b: the album is empty while the library has images", async () => {
    const { el, store } = await picker("default");
    store.state.albums.push({ id: "album-empty-x", name: "Urlaub" } as never);
    (el as unknown as { album: string }).album = "album-empty-x";
    await settle(el);
    await settle(el);
    expect(headline(el.shadowRoot!)).toBe("Noch nichts in Urlaub");
    const [upload, all_] = buttons(el.shadowRoot!);
    expect(label(upload)).toBe("Bilder hochladen");
    expect(upload!.getAttribute("variant")).toBe("primary");
    expect(label(all_)).toBe("Alle Bilder zeigen");
    all_!.click();
    await settle(el);
    expect((el as unknown as { album: string }).album).not.toBe("album-empty-x");
    expect(all(el.shadowRoot!, "af-empty")).toHaveLength(0);
    (el as unknown as { album: string }).album = "album-empty-x";
    setLanguage("en", "24");
    await settle(el);
    await settle(el);
    expect(headline(el.shadowRoot!)).toBe("Nothing in Urlaub yet");
  });

  it("E6d: a member sees no upload in the empty wall picker, only the sentence", async () => {
    const { el, store } = await picker("nopictures");
    (store as unknown as { set(p: object): void }).set({ isAdmin: false });
    await settle(el);
    expect(headline(el.shadowRoot!)).toBe("Noch keine Bilder");
    expect(buttons(el.shadowRoot!)).toHaveLength(0);
    expect(all(el.shadowRoot!, "input[type=file]")).toHaveLength(0);
    await (el as unknown as { upload(f: File[]): Promise<void> }).upload([new File(["x"], "a.png", { type: "image/png" })]);
    expect((el as unknown as { uploaded: number | null }).uploaded).toBeNull();
  });

  it("E6e: a member keeps only the show-all action in an empty album", async () => {
    const { el, store } = await picker("default");
    store.state.albums.push({ id: "album-empty-x", name: "Urlaub" } as never);
    (store as unknown as { set(p: object): void }).set({ isAdmin: false });
    (el as unknown as { album: string }).album = "album-empty-x";
    await settle(el);
    await settle(el);
    expect(buttons(el.shadowRoot!).map(label)).toEqual(["Alle Bilder zeigen"]);
  });

  it("E6c: the library is empty and an album is chosen: the first-use statement stays", async () => {
    const { el, store } = await picker("nopictures");
    store.state.albums.push({ id: "album-empty-x", name: "Urlaub" } as never);
    (el as unknown as { album: string }).album = "album-empty-x";
    await settle(el);
    await settle(el);
    expect(headline(el.shadowRoot!)).toBe("Noch keine Bilder");
  });

  it("E7: the wall picker search finds nothing", async () => {
    const { el } = await picker("default", (p) => {
      (p as unknown as { query: string }).query = "Qwertz";
    });
    expect(headline(el.shadowRoot!)).toBe("Kein Bild zu „Qwertz“");
    const clear = buttons(el.shadowRoot!)[0]!;
    expect(label(clear)).toBe("Suche löschen");
    expect(clear.getAttribute("variant")).toBe("secondary");
    expect(clear.getAttribute("icon")).toBe("close");
    clear.click();
    await settle(el);
    expect((el as unknown as { query: string }).query).toBe("");
    (el as unknown as { query: string }).query = "Qwertz";
    setLanguage("en", "24");
    await settle(el);
    await settle(el);
    expect(headline(el.shadowRoot!)).toBe("No image matches “Qwertz”");
  });

  it("E8: the wall picker images do not load", async () => {
    const { el } = await picker("default", () => {}, { libraryFails: true });
    const error = all(el.shadowRoot!, "af-inline-error")[0] as HTMLElement;
    expect(error.getAttribute("message")).toBe("Bilder konnten nicht geladen werden");
    expect(error.getAttribute("detail")).toBe("Die Bibliothek hat nicht geantwortet.");
    expect(error.outerHTML).not.toContain("socket closed");
    setLanguage("en", "24");
    await settle(el);
    expect(error.getAttribute("message")).toBe("Images could not be loaded");
  });

  it("E8: in the narrow sheet the load error spans the whole grid, not one tile cell", async () => {
    const { el } = await picker(
      "default",
      (p) => {
        p.layout = "grid";
        p.open = true;
      },
      { libraryFails: true },
    );
    const grid = el.shadowRoot!.querySelector(".grid")!;
    expect(grid.querySelector(":scope > af-inline-error")).not.toBeNull();
    const ctor = customElements.get("af-wall-picker") as unknown as { elementStyles: { cssText: string }[] };
    const css = ctor.elementStyles
      .map((s) => s.cssText)
      .join("\n")
      .replace(/\s+/g, " ");
    expect(css).toMatch(/\.grid > :is\(af-empty, af-inline-error\) \{ grid-column: 1 \/ -1;/);
  });

  it("the narrow picker sheet puts Abbrechen and the send control in the sheet footer slot", async () => {
    const { el } = await picker("default", (p) => {
      p.layout = "grid";
      p.open = true;
    });
    const sheet = el.shadowRoot!.querySelector("af-sheet")!;
    expect(sheet.getAttribute("detent")).toBe("full");
    expect(el.shadowRoot!.querySelector(".footer")).toBeNull();
    const slotted = [...sheet.children].filter((c) => c.getAttribute("slot") === "footer");
    // the reason a send waits for comes first, on its own line above the two buttons
    expect(slotted.map((c) => c.localName)).toEqual(["span", "af-button", "af-send-button"]);
    expect(slotted[0]!.classList.contains("why")).toBe(true);
    const footer = slotted.slice(1);
    expect(label(footer[0] as HTMLElement)).toBe("Abbrechen");
    expect(footer[0]!.getAttribute("variant")).toBe("quiet");
    let closed = 0;
    el.addEventListener("wall-close", () => closed++);
    (footer[0] as HTMLElement).click();
    expect(closed).toBe(1);
    // a menu closing inside the sheet is not the sheet closing
    el.shadowRoot!.querySelector(".grid")!.dispatchEvent(new CustomEvent("af-close", { bubbles: true, composed: true }));
    expect(closed).toBe(1);
    sheet.dispatchEvent(new CustomEvent("af-close", { bubbles: true, composed: true }));
    expect(closed).toBe(2);
    // the send waits for a picture here, so af-send-button wraps its split in a tooltip; the footer host is a
    // column so that wrapper stretches and the disabled button is as wide as Abbrechen beside it
    const send = footer[1] as HTMLElement;
    expect(send.shadowRoot!.querySelector("af-tooltip")?.parentNode).toBe(send.shadowRoot);
    const ctor = customElements.get("af-wall-picker") as unknown as { elementStyles: { cssText: string }[] };
    const css = ctor.elementStyles
      .map((s) => s.cssText)
      .join("\n")
      .replace(/\s+/g, " ");
    expect(css).toMatch(/af-send-button\[slot="footer"\] \{[^}]*flex-direction: column;/);
  });

  it("the narrow picker loads nothing while its sheet is closed", async () => {
    const { el } = await picker("default", (p) => {
      p.layout = "grid";
    });
    expect(el.shadowRoot!.querySelector("af-sheet")!.hasAttribute("open")).toBe(false);
    expect(el.shadowRoot!.querySelector(".grid")).toBeNull();
  });

  it("the picker's skeleton tiles use the shared shimmer, which pulses under reduced motion", async () => {
    const ctor = (await import("../src/views/wall/wall-picker")).AfWallPicker as unknown as { elementStyles: { cssText: string }[] };
    const { shimmerStyles } = await import("../src/styles/base");
    expect(ctor.elementStyles).toContain(shimmerStyles);
    const css = ctor.elementStyles.map((s) => s.cssText).join("\n");
    expect(css).not.toMatch(/@keyframes pulse\b/);
    const source = readFileSync(join(__dirname, "../src/views/wall/wall-picker.ts"), "utf8");
    expect(source).toContain('class="tile skeleton shimmer"');
  });
});
