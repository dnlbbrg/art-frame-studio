// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FrameEntry, ImageEntry } from "../../src/api/contract";
import { setLanguage } from "../../src/i18n";
import type { LibViewer } from "../../src/views/library/lib-viewer";
import "../../src/views/library/strings";

beforeAll(async () => {
  setLanguage("de");
  await import("../../src/views/library/lib-viewer");
});
afterEach(() => document.body.replaceChildren());

const image = {
  id: "img-1",
  title: "Lichtung auf Endor",
  albums: [],
  focal: [0.5, 0.5],
  width: 1200,
  height: 1600,
  created_at: "2026-12-01T10:00:00Z",
  image_url: "",
  thumb_url: "",
  avg_color: "#ccc",
  protected: false,
} as unknown as ImageEntry;

async function mount(): Promise<LibViewer> {
  const viewer = document.createElement("lib-viewer") as LibViewer;
  viewer.image = image;
  viewer.narrow = true;
  viewer.admin = true;
  viewer.neighbours = { prev: null, next: null, index: 0, total: 22 };
  document.body.append(viewer);
  await viewer.updateComplete;
  return viewer;
}

describe("lib-viewer: the title's limit", () => {
  const limit = Number(/^TITLE_MAX: Final = (\d+)$/m.exec(readFileSync("../custom_components/artframe_studio/const.py", "utf8"))![1]);

  it("stops at the backend's limit and counts while the title gets close to it", async () => {
    const viewer = await mount();
    const field = viewer.shadowRoot!.querySelector<HTMLElement & { maxlength?: number }>("af-field.title")!;
    expect(field.maxlength).toBe(limit);
    const type = async (length: number): Promise<string> => {
      field.dispatchEvent(new CustomEvent("af-input", { detail: "x".repeat(length) }));
      await viewer.updateComplete;
      return viewer.shadowRoot!.querySelector(".count")!.textContent!.trim();
    };
    expect(await type(limit - 21)).toBe("");
    expect(await type(limit - 20)).toBe(`${limit - 20} von ${limit} Zeichen`);
    expect(await type(limit)).toBe(`${limit} von ${limit} Zeichen`);
    viewer.image = { ...image, id: "img-2" };
    await viewer.updateComplete;
    expect(await type(limit)).not.toBe("");
    field.dispatchEvent(new Event("focusout"));
    await viewer.updateComplete;
    expect(viewer.shadowRoot!.querySelector(".count")!.textContent!.trim()).toBe("");
  });
});

describe("lib-viewer on narrow", () => {
  it("shows the title and the counter in its one header row", async () => {
    const viewer = await mount();
    const head = viewer.shadowRoot!.querySelector(".head")!;
    expect(head.querySelector(".name")?.textContent?.trim()).toBe("Lichtung auf Endor");
    expect(head.querySelector(".counter")?.textContent?.replace(/\s+/g, " ").trim()).toBe("1 / 22");
  });

  it("opens the more menu from the bar's Mehr, not the info sheet", async () => {
    const viewer = await mount();
    const menu = viewer.shadowRoot!.querySelector(".bar af-menu");
    expect(menu).not.toBeNull();
    expect((menu as unknown as { items: { id: string }[] }).items.map((i) => i.id)).toEqual(["download", "trash"]);
    menu!.querySelector("af-icon-button")!.click();
    await viewer.updateComplete;
    expect(viewer.shadowRoot!.querySelector("aside")!.classList.contains("open")).toBe(false);
  });
});

describe("lib-viewer: what the frames show", () => {
  const frame = (name: string, mounting: number) => ({ info: { device_id: name, name, mounting } }) as unknown as FrameEntry;
  const captions = (viewer: LibViewer): string[] =>
    [...viewer.shadowRoot!.querySelectorAll(".crops figcaption")].map((c) =>
      [...c.childNodes]
        .filter((n) => n.nodeType !== Node.COMMENT_NODE)
        .map((n) => n.textContent!.trim())
        .filter(Boolean)
        .join(" / "),
    );

  it("names the frames of each orientation with whether they crop the picture, and offers the editor", async () => {
    const viewer = await mount();
    viewer.frames = [frame("Büro", 0), frame("Flur", 90), frame("Sofa", 0)];
    await viewer.updateComplete;
    expect(viewer.shadowRoot!.textContent).toContain("Auf deinen Rahmen");
    expect(captions(viewer)).toEqual(["Ganz zu sehen / Büro und Sofa", "Beschnitten / Flur"]);
    const edits: string[] = [];
    viewer.addEventListener("lib-edit", (e) => edits.push((e as CustomEvent<string>).detail));
    const adjust = [...viewer.shadowRoot!.querySelectorAll<HTMLElement>("aside af-button")].find((b) => b.textContent?.trim() === "Ausschnitt anpassen")!;
    adjust.click();
    expect(edits).toEqual(["img-1"]);
  });

  it("offers no editor when every frame shows the picture whole", async () => {
    const viewer = await mount();
    viewer.frames = [frame("Büro", 0)];
    await viewer.updateComplete;
    expect(captions(viewer)).toEqual(["Ganz zu sehen / Büro"]);
    expect(viewer.shadowRoot!.textContent).toContain("Auf deinem Rahmen");
    expect(viewer.shadowRoot!.textContent).not.toContain("Ausschnitt anpassen");
  });
});

describe("lib-viewer on a trashed picture", () => {
  it("offers restore to an admin and not to a non-admin (restore is an admin command)", async () => {
    const viewer = await mount();
    viewer.trashed = true;
    await viewer.updateComplete;
    const restores = (): number => viewer.shadowRoot!.querySelectorAll('af-button[icon="restore"]').length;
    expect(restores()).toBeGreaterThan(0);
    viewer.admin = false;
    await viewer.updateComplete;
    expect(restores()).toBe(0);
  });
});

describe("lib-viewer title", () => {
  // trunk renames the title where it stands: an in-place field in the picture font, never an accent link button
  it("draws the picture title as the in-place field in the picture font, a missing one as the common untitled placeholder", async () => {
    const viewer = await mount();
    const css = (viewer.constructor as unknown as { styles: { cssText: string }[] }).styles.map((s) => s.cssText).join("\n");
    const rule = (selector: string): string => css.match(new RegExp(`${selector.replace(/\./g, "\\.")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
    expect(rule("af-field.title")).toContain("font: var(--af-type-picture-lg);");
    expect(viewer.shadowRoot!.querySelector("af-button.title")).toBeNull();
    const field = viewer.shadowRoot!.querySelector("af-field.title") as HTMLElement & { value: string; variant: string; placeholder: string };
    expect([field.variant, field.value, field.placeholder]).toEqual(["inline", "Lichtung auf Endor", "Bild ohne Titel"]);
  });
});

describe("lib-viewer rename", () => {
  const renames = (viewer: LibViewer): { id: string; title: string | null }[] => {
    const got: { id: string; title: string | null }[] = [];
    viewer.addEventListener("lib-rename", (e) => got.push((e as CustomEvent<{ id: string; title: string | null }>).detail));
    return got;
  };
  // the title is the in-place field at rest (trunk), so typing needs no click first and the field stays after commit
  async function type(viewer: LibViewer, value: string): Promise<void> {
    const field = viewer.shadowRoot!.querySelector("af-field.title") as HTMLElement & { value: string };
    field.value = value;
    field.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }));
    await viewer.updateComplete;
  }

  it("sends the trimmed new title when the in-place field loses focus", async () => {
    const viewer = await mount();
    const got = renames(viewer);
    await type(viewer, "  Am Seeufer ");
    expect(got).toEqual([{ id: "img-1", title: "Am Seeufer" }]);
    expect(viewer.shadowRoot!.querySelector("af-field.title")).not.toBeNull();
  });

  it("sends no rename for the same title and clears the title when the field is emptied", async () => {
    const viewer = await mount();
    const got = renames(viewer);
    await type(viewer, "Lichtung auf Endor");
    expect(got).toEqual([]);
    await type(viewer, "  ");
    expect(got).toEqual([{ id: "img-1", title: null }]);
  });
});

describe("lib-viewer crops", () => {
  it("shows what a portrait and a landscape frame cut from the picture, around its focal point", async () => {
    const viewer = await mount();
    viewer.image = { ...image, width: 1600, height: 1200, focal: [0.8, 0.5] } as ImageEntry;
    await viewer.updateComplete;
    const figures = [...viewer.shadowRoot!.querySelectorAll(".crops figure")];
    expect(figures.map((f) => f.querySelector("figcaption")?.textContent)).toEqual(["Hoch", "Quer"]);
    const box = (f: Element): { aspect: string | undefined; img: string | null } => ({
      aspect: f
        .querySelector(".crop")!
        .getAttribute("style")!
        .match(/aspect-ratio:([\d.]+)/)?.[1],
      img: f.querySelector("img")!.getAttribute("style"),
    });
    // a 4:3 photo in a 3:4 frame: the frame shows 0.5625 of its width, from the focal point clamped to the right edge
    expect(box(figures[0]!)).toEqual({ aspect: "0.75", img: "width:177.778%;height:100.000%;left:-77.778%;top:0.000%" });
    // the same photo in a 4:3 frame shows all of it
    expect(box(figures[1]!).aspect).toBe("1.3333333333333333");
    expect(box(figures[1]!).img).toBe("width:100.000%;height:100.000%;left:0.000%;top:0.000%");
  });
});

describe("lib-viewer info sheet peek", () => {
  it("lets the handle shrink so the label Bildinformationen fits in the peek above the bar", async () => {
    const viewer = await mount();
    const css = (viewer.constructor as unknown as { styles: { cssText: string }[] }).styles.map((s) => s.cssText).join("\n");
    const rule = (selector: string): string => css.match(new RegExp(`${selector.replace(/[.()[\]]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
    expect(rule(":host([narrow]) .grabber")).toMatch(/display: flex;[\s\S]*flex-direction: column;/);
    expect(rule(".grabber af-resize-handle")).toMatch(/flex: 1 1 0;[\s\S]*min-height: 0;/);
    expect(viewer.shadowRoot!.querySelector(".grabber span")?.textContent).toBe("Bildinformationen");
  });
});

describe("lib-viewer send action: the tile's words", () => {
  const frame = (name: string, upload = "supported") => ({ info: { device_id: name, name, mounting: 0, capabilities: { upload } } }) as unknown as FrameEntry;
  const labels = (viewer: LibViewer): string[] => [...viewer.shadowRoot!.querySelectorAll<HTMLElement>('af-button[icon="send"]')].map((b) => b.textContent!.trim());

  it("names the one frame, asks with several, and keeps the dialog's words without one", async () => {
    const viewer = await mount();
    viewer.narrow = false;
    viewer.frames = [frame("Büro")];
    await viewer.updateComplete;
    expect(labels(viewer)).toEqual(["An Büro senden", "An Büro senden"]);
    viewer.frames = [frame("Büro"), frame("Flur")];
    await viewer.updateComplete;
    expect(labels(viewer)).toEqual(["Senden an …", "Senden an …"]);
    viewer.frames = [frame("Alt", "unsupported")];
    await viewer.updateComplete;
    expect(labels(viewer)).toEqual(["Senden an …", "Senden"]);
  });
});

describe("lib-viewer: a protected frame copy", () => {
  it("offers the editor and the trash", async () => {
    const viewer = await mount();
    viewer.image = { ...image, protected: true, source: "frame_import" } as unknown as ImageEntry;
    viewer.narrow = false;
    await viewer.updateComplete;
    const edits: string[] = [];
    viewer.addEventListener("lib-edit", (e) => edits.push((e as CustomEvent<string>).detail));
    const edit = [...viewer.shadowRoot!.querySelectorAll<HTMLElement>("af-button")].find((b) => b.textContent?.trim() === "Bearbeiten")!;
    expect(edit.hasAttribute("disabled")).toBe(false);
    edit.click();
    expect(edits).toEqual(["img-1"]);
    const items = (viewer.shadowRoot!.querySelector("af-menu") as unknown as { items: { id: string }[] }).items.map((i) => i.id);
    expect(items).toEqual(["download", "trash"]);
  });
});

type Field = HTMLElement & { value: string; updateComplete: Promise<unknown> };

const picture = (id: string, title: string): ImageEntry => ({ ...image, id, title });

/** The viewer with the person in the title field, typing `text`. */
async function typing(text: string) {
  const viewer = await mount();
  const renamed: unknown[] = [];
  viewer.addEventListener("lib-rename", (e) => renamed.push((e as CustomEvent).detail));
  const field = viewer.shadowRoot!.querySelector<Field>("af-field.title")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  const show = async (next: ImageEntry) => {
    viewer.image = next;
    await viewer.updateComplete;
    await field.updateComplete;
  };
  const type = async (value: string) => {
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await viewer.updateComplete;
  };
  input.focus();
  if (text) await type(text);
  const leave = async () => {
    input.blur();
    await viewer.updateComplete;
    await field.updateComplete;
  };
  return { viewer, renamed, input, show, type, leave };
}

describe("lib-viewer: the title while something else changes it", () => {
  it("keeps what is being typed when the picture is renamed elsewhere, and saves it", async () => {
    const t = await typing("Mein getippter Titel");
    await t.show(picture("img-1", "Anderswo benannt"));
    expect(t.input.value).toBe("Mein getippter Titel");
    await t.leave();
    expect(t.renamed).toEqual([{ id: "img-1", title: "Mein getippter Titel" }]);
  });

  it("follows a rename from elsewhere in an untouched focused field and writes nothing back", async () => {
    const t = await typing("");
    await t.show(picture("img-1", "Anderswo benannt"));
    expect(t.input.value).toBe("Anderswo benannt");
    await t.leave();
    expect(t.renamed).toEqual([]);
  });

  it("writes nothing back on Escape after a rename elsewhere", async () => {
    const t = await typing("Halb");
    await t.show(picture("img-1", "Anderswo benannt"));
    t.input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    await t.viewer.updateComplete;
    expect(t.renamed).toEqual([]);
    expect(t.input.value).toBe("Anderswo benannt");
  });

  it("leaves the title being typed for the next picture when an earlier save fails", async () => {
    const t = await typing("");
    await t.show(picture("img-2", "Beta"));
    await t.type("Neu für Beta");
    t.viewer.revertTitle("img-1");
    t.viewer.revertTitle("img-2");
    await t.show(t.viewer.image!);
    expect(t.input.value).toBe("Neu für Beta");
  });

  it("shows the next picture's own title after stepping, also when both stored titles are equal", async () => {
    const t = await typing("Nur für das erste");
    await t.show(picture("img-2", image.title!));
    expect(t.input.value).toBe(image.title);
  });
});

describe("lib-viewer: two fingers", () => {
  const events: string[] = [];
  async function stage() {
    const viewer = await mount();
    viewer.neighbours = { prev: image, next: image, index: 1, total: 3 };
    await viewer.updateComplete;
    events.length = 0;
    for (const type of ["lib-step", "lib-close"]) viewer.addEventListener(type, () => events.push(type));
    const el = viewer.shadowRoot!.querySelector<HTMLElement>(".stage")!;
    el.setPointerCapture = () => {};
    return (type: string, pointerId: number, clientX: number, clientY: number) => el.dispatchEvent(new PointerEvent(type, { pointerId, clientX, clientY, pointerType: "touch" }));
  }

  it.each([
    ["sideways", [50, 300], [350, 300], [150, 300], [250, 300]],
    ["up and down", [200, 440], [200, 160], [200, 340], [200, 260]],
  ])("a pinch %s neither turns the page nor closes, whichever finger lifts first", async (_, a, b, a2, b2) => {
    for (const firstUp of [1, 2]) {
      const fire = await stage();
      fire("pointerdown", 1, a[0]!, a[1]!);
      fire("pointerdown", 2, b[0]!, b[1]!);
      fire("pointermove", 1, a2[0]!, a2[1]!);
      fire("pointermove", 2, b2[0]!, b2[1]!);
      const ups =
        firstUp === 1
          ? [
              [1, a2],
              [2, b2],
            ]
          : [
              [2, b2],
              [1, a2],
            ];
      for (const [id, at] of ups as [number, number[]][]) fire("pointerup", id, at[0]!, at[1]!);
      expect(events).toEqual([]);
      document.body.replaceChildren();
    }
  });

  it("still swipes with one finger after a pinch", async () => {
    const fire = await stage();
    fire("pointerdown", 1, 50, 300);
    fire("pointerdown", 2, 350, 300);
    fire("pointerup", 1, 50, 300);
    fire("pointerup", 2, 350, 300);
    fire("pointerdown", 3, 300, 300);
    fire("pointerup", 3, 100, 300);
    expect(events).toEqual(["lib-step"]);
  });
});
