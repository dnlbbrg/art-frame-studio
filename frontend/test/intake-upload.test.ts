// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import type { Store } from "../src/data/store";
import { droppedFiles, uploadFiles } from "../src/data/upload-files";
import { setLanguage } from "../src/i18n";

beforeAll(() => setLanguage("de"));

const jpg = (name: string): File => new File(["x"], name, { type: "image/jpeg" });
const fileEntry = (name: string, type = "image/jpeg"): FileSystemEntry =>
  ({ name, isFile: true, isDirectory: false, file: (ok: (f: File) => void) => ok(new File(["x"], name, { type })) }) as unknown as FileSystemEntry;

/** A folder as the browser reads it: a few entries at a time, then an empty batch. */
function folder(name: string, children: FileSystemEntry[]): FileSystemEntry {
  return {
    name,
    isFile: false,
    isDirectory: true,
    createReader: () => {
      let at = 0;
      return { readEntries: (ok: (e: FileSystemEntry[]) => void) => ok(children.slice(at, (at += 2))) };
    },
  } as unknown as FileSystemEntry;
}

const drop = (entries: FileSystemEntry[], files: File[]): DataTransfer => ({ files, items: entries.map((e) => ({ kind: "file", webkitGetAsEntry: () => e })) }) as unknown as DataTransfer;

describe("a dropped folder", () => {
  it("gives the files inside, nested ones too, without what the file manager keeps there", async () => {
    const inner = folder("Tag 2", [fileEntry("c.jpg")]);
    const outer = folder("Urlaub", [fileEntry("a.jpg"), fileEntry(".DS_Store", ""), fileEntry("b.jpg"), fileEntry("Thumbs.db", ""), inner]);
    const files = await droppedFiles(drop([outer, fileEntry("d.jpg")], [new File([], "Urlaub"), jpg("d.jpg")]));
    expect(files.map((f) => f.name)).toEqual(["a.jpg", "b.jpg", "c.jpg", "d.jpg"]);
  });

  it("leaves a drop without a folder as it is", async () => {
    const files = [jpg("a.jpg"), jpg("b.jpg")];
    expect(await droppedFiles(drop([fileEntry("a.jpg"), fileEntry("b.jpg")], files))).toEqual(files);
  });
});

function fakeStore(refuse: Record<string, string> = {}): { store: Store; said: string[]; sent: string[] } {
  const said: string[] = [];
  const sent: string[] = [];
  const store = {
    toast: (text: string) => void said.push(text),
    actions: {
      upload: async (file: File) => {
        const code = refuse[file.name];
        if (code) throw Object.assign(new Error("x"), { code });
        sent.push(file.name);
      },
    },
  } as unknown as Store;
  return { store, said, sent };
}

describe("an upload outside the library", () => {
  it("says so when no file is a picture", async () => {
    const { store, said, sent } = fakeStore();
    await uploadFiles(store, [new File(["x"], "notes.pdf", { type: "application/pdf" })], undefined);
    expect(said).toEqual(["Nicht hochgeladen: notes.pdf (Dateityp wird nicht unterstützt)"]);
    expect(sent).toEqual([]);
  });

  it("counts and names every file that did not arrive, the first three by name", async () => {
    const { store, said } = fakeStore({ "b.jpg": "too_large", "c.jpg": "invalid_image", "d.jpg": "too_large" });
    await uploadFiles(store, [jpg("a.jpg"), jpg("b.jpg"), jpg("c.jpg"), jpg("d.jpg"), new File(["x"], "e.pdf", { type: "application/pdf" })], undefined);
    expect(said[0]).toBe("1 Bild hochgeladen");
    expect(said[1]).toMatch(/^4 Dateien nicht hochgeladen: e\.pdf \(Dateityp wird nicht unterstützt\), .+, .+ und eine weitere$/);
    expect(said).toHaveLength(2);
  });
});
