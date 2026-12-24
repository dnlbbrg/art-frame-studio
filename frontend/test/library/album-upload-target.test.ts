// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "../../src/i18n";
import { parseRoute } from "../../src/nav";
import { fileEvent, mountLibrary, picture, settle, toasts } from "../support/library-rig";
import "../../src/views/library/strings";

beforeAll(async () => {
  setLanguage("de");
  await import("../../src/views/library/library-view");
});
afterEach(() => document.body.replaceChildren());

const paste = (files: File[]): void => {
  const e = new Event("paste", { cancelable: true });
  Object.defineProperty(e, "clipboardData", { value: { files } });
  window.dispatchEvent(e);
};

describe("the upload button names the open album", () => {
  it("admin, wide: the toolbar icon says where the files go, in the library it stays plain", async () => {
    const { view } = await mountLibrary("/library/album/album-natur");
    expect(view.toolbarSpec()).toMatchObject({ uploadLabel: "In „Natur“ hochladen" });
    document.body.replaceChildren();
    const plain = await mountLibrary("/library");
    expect(plain.view.toolbarSpec()).toBeNull();
  });

  it("admin, phone: the upload action names the album and its sheet title too", async () => {
    const { view } = await mountLibrary("/library/album/album-natur", { size: "narrow" });
    const upload = view.toolbarSpec()!.actions.find((a) => a.id === "upload")!;
    expect(upload.label).toBe("In „Natur“ hochladen");
    upload.onSelect();
    await settle(view, 3);
    expect(view.shadowRoot!.querySelector("af-sheet")!.getAttribute("heading")).toBe("Zu „Natur“ hinzufügen");
  });

  it("member: no upload button anywhere", async () => {
    const { view } = await mountLibrary("/library/album/album-natur", { admin: false });
    expect(view.toolbarSpec()).toBeNull();
    const narrow = await mountLibrary("/library/album/album-natur", { admin: false, size: "narrow" });
    expect(narrow.view.toolbarSpec()!.actions.map((a) => a.id)).not.toContain("upload");
  });

  it("the shell's upload (key U) and a paste go into the open album", async () => {
    const { view, store } = await mountLibrary("/library/album/album-natur");
    const input = view.shadowRoot!.querySelector<HTMLInputElement>("input.files")!;
    let picked = 0;
    input.click = () => void (picked += 1);
    view.dispatchEvent(new CustomEvent("af-upload"));
    expect(picked).toBe(1);
    const before = store.album("album-natur")!.image_ids.length;
    paste([picture("pasted.png")]);
    await settle(view);
    expect(store.album("album-natur")!.image_ids).toHaveLength(before + 1);
  });

  it("member: a paste adds nothing", async () => {
    const { view, store } = await mountLibrary("/library/album/album-natur", { admin: false });
    const before = store.album("album-natur")!.image_ids.length;
    paste([picture("pasted.png")]);
    await settle(view);
    expect(view.jobs).toHaveLength(0);
    expect(store.album("album-natur")!.image_ids).toHaveLength(before);
  });
});

describe("the upload button on a picture opened from an album", () => {
  const open = async (view: Awaited<ReturnType<typeof mountLibrary>>["view"], store: Awaited<ReturnType<typeof mountLibrary>>["store"]) => {
    view.route = parseRoute(`/library/image/${store.album("album-natur")!.image_ids[0]}`);
    await settle(view, 3);
  };

  it("says the same as the page behind it, and the files go to that album", async () => {
    const { view, store } = await mountLibrary("/library/album/album-natur");
    const behind = view.toolbarSpec();
    await open(view, store);
    expect(view.toolbarSpec()).toEqual(behind);
    expect(view.toolbarSpec()).toMatchObject({ uploadLabel: "In „Natur“ hochladen" });
    const before = store.album("album-natur")!.image_ids.length;
    view.addFiles([picture("from-viewer.png")]);
    await settle(view, 25);
    expect(store.album("album-natur")!.image_ids).toHaveLength(before + 1);
  });

  it("stays plain when the page behind is the library, and a phone's viewer has no toolbar of its own", async () => {
    const plain = await mountLibrary("/library");
    plain.view.route = parseRoute(`/library/image/${plain.store.library({ view: "all" })!.images[0]!.id}`);
    await settle(plain.view, 3);
    expect(plain.view.toolbarSpec()).toBeNull();
    document.body.replaceChildren();
    const phone = await mountLibrary("/library/album/album-natur", { size: "narrow" });
    await open(phone.view, phone.store);
    expect(phone.view.toolbarSpec()).toBeNull();
  });
});

describe("files dragged over the page of an open album", () => {
  it("admin: the whole picture area is the target, framed in the accent, named by the album", async () => {
    const { view } = await mountLibrary("/library/album/album-natur");
    fileEvent("dragenter", window);
    await settle(view, 3);
    const mains = view.shadowRoot!.querySelector(".mains")!;
    expect([...mains.classList].sort()).toEqual(["drop", "album", "mains"].sort());
    expect(view.shadowRoot!.querySelector(".drop-line")!.textContent).toContain("In „Natur“ ablegen");
    fileEvent("dragleave", window);
    await settle(view, 3);
    expect(view.shadowRoot!.querySelector(".mains")!.classList.contains("drop")).toBe(false);
  });

  it("admin: dropping files on the page adds them to the album", async () => {
    const { view, store } = await mountLibrary("/library/album/album-natur");
    const before = store.album("album-natur")!.image_ids.length;
    fileEvent("dragenter", window);
    fileEvent("drop", view, [picture("a.png"), picture("b.png", 2)]);
    await settle(view);
    expect(store.album("album-natur")!.image_ids).toHaveLength(before + 2);
    expect(view.shadowRoot!.querySelector(".mains")!.classList.contains("drop")).toBe(false);
  });

  it("admin: a dropped folder without files is answered, on the page and on an album row", async () => {
    const { view, store } = await mountLibrary("/library/album/album-natur");
    const row = view.shadowRoot!.querySelector("lib-rail")!.shadowRoot!.querySelector<HTMLElement>('.row[data-album="album:album-reisen"]')!;
    for (const target of [view, row]) {
      fileEvent("dragenter", window);
      fileEvent("drop", target, []);
      await settle(view, 3);
    }
    expect(toasts(store).filter((text) => text === "Der Ordner enthält keine Dateien.")).toHaveLength(2);
    expect(view.jobs).toHaveLength(0);
  });

  it("admin: in the library the frame stays the ink frame and the line says to release", async () => {
    const { view } = await mountLibrary("/library");
    fileEvent("dragenter", window);
    await settle(view, 3);
    const mains = view.shadowRoot!.querySelector(".mains")!;
    expect(mains.classList.contains("drop")).toBe(true);
    expect(mains.classList.contains("album")).toBe(false);
    expect(view.shadowRoot!.querySelector(".drop-line")!.textContent).toContain("Loslassen zum Hochladen");
  });

  it("member: a file drag shows no target and a drop adds nothing", async () => {
    const { view } = await mountLibrary("/library/album/album-natur", { admin: false });
    fileEvent("dragenter", window);
    fileEvent("drop", view, [picture("a.png")]);
    await settle(view, 3);
    expect(view.drag.over).toBe(false);
    expect(view.jobs).toHaveLength(0);
  });
});

describe("files dragged onto an album of the rail", () => {
  const rowOf = (view: HTMLElement, album: string): HTMLElement => view.shadowRoot!.querySelector("lib-rail")!.shadowRoot!.querySelector<HTMLElement>(`.row[data-album="album:${album}"]`)!;

  it("admin: the row under the files is marked and named, the page is not framed", async () => {
    const { view } = await mountLibrary("/library/album/album-natur");
    fileEvent("dragenter", rowOf(view, "album-reisen"));
    await settle(view, 3);
    expect(view.drag.album).toBe("album-reisen");
    expect(rowOf(view, "album-reisen").dataset.drop).toBe("over");
    expect(view.shadowRoot!.querySelector(".mains")!.classList.contains("drop")).toBe(false);
    expect(view.shadowRoot!.querySelector(".drop-line")!.textContent).toContain("In „Reisen“ ablegen");
    // moving on to another row, and off the rail again
    fileEvent("dragover", rowOf(view, "album-familie"));
    await settle(view, 3);
    expect(rowOf(view, "album-reisen").dataset.drop).toBe("");
    expect(rowOf(view, "album-familie").dataset.drop).toBe("over");
    fileEvent("dragover", view.shadowRoot!.querySelector(".mains")!);
    await settle(view, 3);
    expect(rowOf(view, "album-familie").dataset.drop).toBe("");
    expect(view.shadowRoot!.querySelector(".mains")!.classList.contains("album")).toBe(true);
  });

  it("admin: a drop goes into that album, whichever one is open, and its row shows the work", async () => {
    const { view, store } = await mountLibrary("/library/album/album-natur");
    const open = store.album("album-natur")!.image_ids.length;
    const target = store.album("album-reisen")!.image_ids.length;
    fileEvent("dragenter", rowOf(view, "album-reisen"));
    fileEvent("drop", rowOf(view, "album-reisen"), [picture("onto-row.png")]);
    await settle(view);
    expect(store.album("album-reisen")!.image_ids).toHaveLength(target + 1);
    expect(store.album("album-natur")!.image_ids).toHaveLength(open);
    expect(rowOf(view, "album-reisen").dataset.drop).toBe("");
    expect(toasts(store)).toContain("1 Bild zu „Reisen“ hinzugefügt");
  });

  it("admin: the row of the album shows a spinner while its files travel", async () => {
    const { view } = await mountLibrary("/library/album/album-natur");
    let finish!: () => void;
    view.queue.options.upload = (file) => new Promise((ok) => (finish = () => ok({ id: file.name, title: file.name, created_at: new Date().toISOString(), albums: ["album-reisen"] } as never)));
    fileEvent("dragenter", rowOf(view, "album-reisen"));
    fileEvent("drop", rowOf(view, "album-reisen"), [picture("slow.png")]);
    await settle(view, 3);
    const spinners = () => view.shadowRoot!.querySelector("lib-rail")!.shadowRoot!.querySelectorAll("af-spinner").length;
    expect(spinners()).toBe(1);
    finish();
    await settle(view, 3);
    expect(spinners()).toBe(0);
  });

  it("member: the rail takes no files", async () => {
    const { view, store } = await mountLibrary("/library/album/album-natur", { admin: false });
    const target = store.album("album-reisen")!.image_ids.length;
    fileEvent("dragenter", rowOf(view, "album-reisen"));
    fileEvent("drop", rowOf(view, "album-reisen"), [picture("onto-row.png")]);
    await settle(view);
    expect(store.album("album-reisen")!.image_ids).toHaveLength(target);
  });
});

describe("the toolbar's upload icon", () => {
  it("takes the page's name for its target as accessible name and tooltip, and says plain Hochladen without one", async () => {
    await import("../../src/components/af-toolbar");
    const toolbar = document.createElement("af-toolbar") as HTMLElement & { uploadLabel: string; updateComplete: Promise<boolean> };
    toolbar.setAttribute("size", "wide");
    document.body.append(toolbar);
    const label = async (): Promise<string | null> => {
      await toolbar.updateComplete;
      return toolbar.shadowRoot!.querySelector('af-icon-button[icon="upload"]')!.getAttribute("label");
    };
    expect(await label()).toBe("Hochladen");
    toolbar.uploadLabel = "In „Natur“ hochladen";
    expect(await label()).toBe("In „Natur“ hochladen");
  });
});
