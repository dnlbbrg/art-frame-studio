/** The one upload loop of the pickers and the tray: what it takes, and the progress its button shows. */
import { describe, expect, it, vi } from "vitest";
import type { Store } from "../src/data/store";
import { uploadable, uploadAll } from "../src/views/frames/upload-all";

const file = (name: string, type = "image/jpeg"): File => new File(["x"], name, { type });

/** A store whose upload reports half, then all of a file; a file named "bad" is refused. */
function fake(): { store: Store; toasts: string[] } {
  const toasts: string[] = [];
  const upload = vi.fn(async (f: File, o: { onProgress?: (share: number) => void }) => {
    o.onProgress?.(0.5);
    if (f.name.startsWith("bad")) throw new Error("refused");
    o.onProgress?.(1);
    return { id: f.name };
  });
  return { store: { actions: { upload }, toast: (text: string) => toasts.push(text) } as unknown as Store, toasts };
}

describe("uploadAll", () => {
  it("takes images and HEIC photos, nothing else", () => {
    expect(uploadable([file("a.jpg"), new File(["x"], "b.HEIC"), file("c.pdf", "application/pdf")]).map((f) => f.name)).toEqual(["a.jpg", "b.HEIC"]);
  });

  it("reports one share over all files, that never runs back", async () => {
    const shares: number[] = [];
    const done = await uploadAll(fake().store, [file("a.jpg"), file("c.pdf", "application/pdf"), file("b.jpg")], null, (s) => shares.push(s));
    expect(shares).toEqual([0.25, 0.5, 0.75, 1]);
    expect(done.map((i) => i.id)).toEqual(["a.jpg", "b.jpg"]);
  });

  it("goes on after a refused file and tells both outcomes", async () => {
    const { store, toasts } = fake();
    const done = await uploadAll(store, [file("bad.jpg"), file("b.jpg")], "album-1");
    expect(done.map((i) => i.id)).toEqual(["b.jpg"]);
    expect(toasts).toHaveLength(2);
  });
});
