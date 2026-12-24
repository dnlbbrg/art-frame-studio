// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ImageEntry } from "../../src/api/contract";
import type { LibGrid } from "../../src/views/library/lib-grid";
import { canRetry, canSendToLibrary, UploadQueue, type JobContext, type JobProblem, type JobState, type UploadJob } from "../../src/views/library/uploads";
import { setLanguage } from "../../src/i18n";
import "../../src/views/library/strings";
import { PanelError } from "../../src/data/transport";

const file = (name: string, size = 10, type = "image/jpeg"): File => ({ name, size, type }) as File;
const image = (id: string, created = Date.now()): ImageEntry => ({ id, created_at: new Date(created).toISOString() }) as ImageEntry;

function deferred(): { promise: Promise<ImageEntry>; resolve: (i: ImageEntry) => void; reject: (e: unknown) => void } {
  let resolve!: (i: ImageEntry) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<ImageEntry>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
}

describe("upload queue", () => {
  it("runs at most three uploads at once and starts the next when one ends", async () => {
    const pending = new Map<string, ReturnType<typeof deferred>>();
    const q = new UploadQueue({
      upload: (f) => {
        const d = deferred();
        pending.set(f.name, d);
        return d.promise;
      },
    });
    q.addFiles(
      ["a", "b", "c", "d", "e"].map((n) => file(`${n}.jpg`)),
      null,
    );
    expect(q.jobs.filter((j) => j.state === "uploading")).toHaveLength(3);
    expect(q.takeRun()).toBeNull();
    pending.get("a.jpg")!.resolve(image("a"));
    await new Promise((r) => setTimeout(r, 0));
    expect(q.jobs.filter((j) => j.state === "uploading")).toHaveLength(3);
    expect(q.jobs.filter((j) => j.state === "done")).toHaveLength(1);
  });

  it("moves through uploading, processing and done and flags duplicates", async () => {
    let ctx!: JobContext;
    const d = deferred();
    const q = new UploadQueue({ upload: (_f, c) => ((ctx = c), d.promise) });
    const [job] = q.addFiles([file("x.jpg")], "album");
    expect(job!.albumId).toBe("album");
    ctx.onProgress(0.4);
    expect(q.jobs[0]).toMatchObject({ state: "uploading", progress: 0.4 });
    ctx.onProgress(1);
    expect(q.jobs[0]!.state).toBe("processing");
    d.resolve({ ...image("old", 1_000_000 - 60_000), existing: true } as ImageEntry);
    await new Promise((r) => setTimeout(r, 0));
    expect(q.jobs[0]!.state).toBe("duplicate");
  });

  it("reports a run once when it ends, counting finished jobs that already left the list", async () => {
    const settled: ReturnType<UploadQueue["takeRun"]>[] = [];
    let n = 0;
    const q: UploadQueue = new UploadQueue({
      upload: async () => {
        n += 1;
        if (n === 2) throw Object.assign(new Error("x"), { code: "invalid_image" });
        return image(`i${n}`);
      },
      onSettled: (job) => {
        if (job.state === "done") q.remove(job.id);
        settled.push(q.takeRun());
      },
    });
    q.addFiles([file("a.jpg"), file("b.jpg"), file("c.jpg"), file("d.txt", 10, "text/plain")], null);
    await new Promise((r) => setTimeout(r, 0));
    expect(settled.filter(Boolean)).toEqual([{ uploaded: 2, failed: 2, albums: {} }]);
    expect(q.takeRun()).toBeNull();
  });

  it("starts a fresh run after an idle queue, so older failures stay out of the next count", async () => {
    let fail = true;
    const runs: ReturnType<UploadQueue["takeRun"]>[] = [];
    const q: UploadQueue = new UploadQueue({
      upload: async (_f, ctx) => {
        if (fail || ctx.albumId) throw Object.assign(new Error("x"), { code: ctx.albumId ? "unknown_album" : "no_file" });
        return image("ok");
      },
      onSettled: (job) => {
        if (job.state === "done") q.remove(job.id);
        runs.push(q.takeRun());
      },
    });
    q.addFiles([file("empty.jpg")], null);
    await new Promise((r) => setTimeout(r, 0));
    q.addFiles([file("gone.jpg")], "album");
    await new Promise((r) => setTimeout(r, 0));
    expect(runs).toEqual([
      { uploaded: 0, failed: 1, albums: {} },
      { uploaded: 0, failed: 1, albums: {} },
    ]);
    fail = false;
    q.toLibrary(q.jobs.find((j) => j.problem?.code === "unknown_album")!.id);
    await new Promise((r) => setTimeout(r, 0));
    expect(runs[2]).toEqual({ uploaded: 1, failed: 0, albums: {} });
    expect(q.jobs.map((j) => j.problem?.code)).toEqual(["no_file"]);
  });

  it("reports a cancelled run once, without the cancelled jobs", async () => {
    const runs: ReturnType<UploadQueue["takeRun"]>[] = [];
    const q: UploadQueue = new UploadQueue({
      upload: (_f, ctx) => new Promise((_ok, no) => ctx.signal.addEventListener("abort", () => no(Object.assign(new Error("x"), { code: "aborted" })))),
      onSettled: () => runs.push(q.takeRun()),
    });
    q.addFiles(
      ["a", "b", "c", "d"].map((n) => file(`${n}.jpg`)),
      null,
    );
    q.cancelAll();
    await new Promise((r) => setTimeout(r, 0));
    expect(runs.filter(Boolean)).toEqual([{ uploaded: 0, failed: 0, albums: {} }]);
  });

  it("hands a file of any size to the transport, which scales it", async () => {
    const sent: string[] = [];
    const q = new UploadQueue({ upload: async (f) => (sent.push(f.name), image("big")) });
    q.addFiles([file("huge.png", 50_000_000, "image/png")], null);
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toEqual(["huge.png"]);
    expect(q.jobs[0]!.state).toBe("done");
  });

  it("keeps the numbers of a size answer", async () => {
    const q = new UploadQueue({
      upload: async () => Promise.reject(Object.assign(new Error("x"), { code: "too_many_pixels", details: { filename: "a.png", error: "too_many_pixels", megapixels: 196 } })),
    });
    q.addFiles([file("a.png")], null);
    await new Promise((r) => setTimeout(r, 0));
    expect(q.jobs[0]!.problem).toEqual({ code: "too_many_pixels", mp: 196 });
  });

  it("keeps every upload error code the server answers with", async () => {
    const codes = ["too_large", "no_file", "unknown_album", "invalid_image", "disk_full", "unsupported_format", "too_many_pixels"];
    let n = 0;
    const q = new UploadQueue({ upload: async () => Promise.reject(Object.assign(new Error("x"), { code: codes[n++] })) });
    q.addFiles(
      codes.map((c) => file(`${c}.jpg`)),
      null,
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(q.jobs.map((j) => j.problem?.code).sort()).toEqual([...codes].sort());
  });

  it("reports client errors without uploading and retries server errors", async () => {
    let calls = 0;
    const q = new UploadQueue({
      upload: async () => {
        calls += 1;
        if (calls === 1) throw new PanelError("offline", "network");
        return image("ok");
      },
    });
    q.addFiles([file("doc.pdf", 10, "application/pdf")], null);
    expect(q.jobs.map((j) => j.problem?.code)).toEqual(["type"]);
    expect(calls).toBe(0);
    q.retry(q.jobs[0]!.id);
    expect(q.jobs[0]!.state).toBe("error"); // a type error cannot be retried
    q.addFiles([file("a.jpg")], null);
    await new Promise((r) => setTimeout(r, 0));
    const failed = q.jobs[0]!;
    expect(failed.problem).toEqual({ code: "other", message: "offline" });
    q.retry(failed.id);
    await new Promise((r) => setTimeout(r, 0));
    expect(q.jobs[0]!.state).toBe("done");
  });

  for (const code of ["invalid_image", "too_large", "too_many_pixels", "unreadable", "heic", "unsupported_format", "disk_full", "size", "no_file", "unknown_album"]) {
    it(`fails a file the server rejects as ${code} after one attempt and offers no retry`, async () => {
      let calls = 0;
      const q = new UploadQueue({
        upload: async () => {
          calls += 1;
          throw Object.assign(new Error("bad"), { code });
        },
      });
      q.addFiles([file("broken.jpg")], null);
      await new Promise((r) => setTimeout(r, 0));
      expect(q.jobs[0]).toMatchObject({ state: "error", problem: { code } });
      q.retry(q.jobs[0]!.id);
      await new Promise((r) => setTimeout(r, 0));
      expect(q.jobs[0]!.state).toBe("error");
      expect(calls).toBe(1);
    });
  }

  it("offers a retry for every problem a second try can fix", () => {
    const cases: [JobProblem | null, boolean][] = [
      [null, false],
      [{ code: "type" }, false],
      [{ code: "size" }, false],
      [{ code: "heic" }, false],
      [{ code: "unsupported_format", format: "TIFF" }, false],
      [{ code: "disk_full" }, false],
      [{ code: "invalid_image" }, false],
      [{ code: "too_large" }, false],
      [{ code: "too_many_pixels" }, false],
      [{ code: "unreadable" }, false],
      [{ code: "no_file" }, false],
      [{ code: "unknown_album" }, false],
      [{ code: "aborted" }, true],
      [{ code: "other", message: "offline" }, true],
    ];
    for (const [problem, expected] of cases) expect([problem?.code, canRetry(problem)]).toEqual([problem?.code, expected]);
  });

  it("offers the library only for a failed upload whose album is gone", () => {
    const cases: [JobState, JobProblem | null, string | null, boolean][] = [
      ["error", { code: "unknown_album" }, "gone", true],
      ["error", { code: "unknown_album" }, null, false],
      ["error", { code: "no_file" }, "gone", false],
      ["error", { code: "other" }, "gone", false],
      ["uploading", null, "gone", false],
      ["done", null, "gone", false],
    ];
    for (const [state, problem, albumId, expected] of cases) expect([state, problem?.code, albumId, canSendToLibrary({ state, problem, albumId })]).toEqual([state, problem?.code, albumId, expected]);
  });

  it("uploads a file whose album is gone into the library without an album", async () => {
    const albums: (string | null)[] = [];
    const q = new UploadQueue({
      upload: async (_f, c) => {
        albums.push(c.albumId);
        if (c.albumId) throw Object.assign(new Error("x"), { code: "unknown_album" });
        return image("ok");
      },
    });
    q.addFiles([file("a.jpg")], "gone");
    await new Promise((r) => setTimeout(r, 0));
    expect(q.jobs[0]).toMatchObject({ state: "error", problem: { code: "unknown_album" }, albumId: "gone" });
    q.retry(q.jobs[0]!.id);
    expect(q.jobs[0]!.state).toBe("error");
    q.toLibrary(q.jobs[0]!.id);
    await new Promise((r) => setTimeout(r, 0));
    expect(q.jobs[0]).toMatchObject({ state: "done", albumId: null, problem: null });
    expect(albums).toEqual(["gone", null]);
    q.toLibrary(q.jobs[0]!.id); // a finished job stays put
    expect(albums).toEqual(["gone", null]);
  });

  it("cancels queued and running jobs", async () => {
    const settled: string[] = [];
    const q = new UploadQueue({
      upload: (_f, c) => new Promise<ImageEntry>((_ok, fail) => c.signal.addEventListener("abort", () => fail(Object.assign(new Error("x"), { code: "aborted" })))),
      onSettled: (j) => settled.push(j.title),
    });
    q.addFiles(
      ["a", "b", "c", "d"].map((n) => file(`${n}.jpg`)),
      null,
    );
    q.cancelAll();
    await new Promise((r) => setTimeout(r, 0));
    expect(q.jobs.every((j) => j.state === "cancelled")).toBe(true);
    expect(settled).toHaveLength(4);
    q.remove(q.jobs[0]!.id);
    expect(q.jobs).toHaveLength(3);
  });
});

describe("upload tiles: progress stays neutral, red only for a failed upload", () => {
  let styles = "";
  beforeAll(async () => {
    // happy-dom has no layout: a no-op observer keeps the grid on its fallback width.
    globalThis.ResizeObserver ??= class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    };
    setLanguage("de");
    const { LibGrid } = await import("../../src/views/library/lib-grid");
    styles = ([LibGrid.styles].flat(Infinity) as { cssText?: string }[])
      .map((x) => x.cssText ?? "")
      .join("\n")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\s+/g, " ");
  });
  afterEach(() => document.body.replaceChildren());

  const decl = (selector: string): string =>
    [...styles.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) =>
        m[1]!
          .split(",")
          .map((x) => x.trim())
          .includes(selector),
      )
      .map((m) => m[2]!)
      .join(";");

  const job = (state: JobState, progress = 0): UploadJob => ({
    id: 1,
    kind: "upload",
    title: "Foto 1",
    fileName: "Foto 1.png",
    state,
    progress,
    preview: "",
    problem: state === "error" ? { code: "too_large" } : null,
    image: null,
    albumId: null,
  });

  async function tile(state: JobState, progress = 0): Promise<HTMLElement> {
    const grid = document.createElement("lib-grid") as LibGrid;
    grid.items = [{ kind: "job", key: "job-1", job: job(state, progress) }];
    document.body.append(grid);
    await grid.updateComplete;
    return grid.shadowRoot!.querySelector<HTMLElement>('.cell[data-key="job-1"]')!;
  }

  it("the progress line, its track and the checking band are neutral on the scrim, never the accent", () => {
    expect(decl(".bar i")).toMatch(/background: var\(--af-picture-progress, var\(--af-on-image\)\)/);
    expect(decl(".bar")).toMatch(/background: color-mix\(in srgb, var\(--af-on-image\) var\(--af-sweep-track-share\), transparent\)/);
    expect(decl(".bar.processing i")).toMatch(/var\(--af-picture-progress, var\(--af-on-image\)\)/);
    for (const sel of [".bar", ".bar i", ".bar.processing i", ".bar.done i"]) expect(decl(sel), sel).not.toMatch(/--af-accent|--af-danger/);
  });

  it("a failed upload alone carries the danger colour", () => {
    expect(decl(".fail af-icon")).toMatch(/color: var\(--af-danger-text\)/);
  });

  it.each([
    ["queued", 0, "", "Wartet"],
    ["uploading", 0.42, "", "42 %"],
    ["processing", 1, "processing", "Wird geprüft"],
    ["done", 1, "done", ""],
  ] as const)("%s shows the bar (%s) with its own state and no failure panel", async (state, progress, cls, status) => {
    const cell = await tile(state, progress);
    const bar = cell.querySelector<HTMLElement>(".bar")!;
    expect(bar).not.toBeNull();
    expect([...bar.classList].filter((c) => c !== "bar").join(" ")).toBe(cls);
    expect(bar.getAttribute("aria-valuenow")).toBe(String(Math.round(progress * 100)));
    expect(cell.querySelector(".status")?.textContent ?? "").toBe(status);
    expect(cell.querySelector(".fail")).toBeNull();
  });

  it("error shows the failure panel and no progress", async () => {
    const cell = await tile("error");
    expect(cell.querySelector(".bar")).toBeNull();
    expect(cell.querySelector(".fail")).not.toBeNull();
    expect(cell.classList.contains("errored")).toBe(true);
  });

  it.each(["cancelled", "duplicate"] as const)("%s shows neither progress nor a failure", async (state) => {
    const cell = await tile(state);
    expect(cell.querySelector(".bar")).toBeNull();
    expect(cell.querySelector(".fail")).toBeNull();
  });
});

describe("a run of refused files only", () => {
  it("settles each refused file and ends the run, so the view can name them", () => {
    const runs: ReturnType<UploadQueue["takeRun"]>[] = [];
    const settled: JobState[] = [];
    const q: UploadQueue = new UploadQueue({
      upload: async () => image("never"),
      onSettled: (job) => {
        settled.push(job.state);
        runs.push(q.takeRun());
      },
    });
    q.addFiles([file("Rechnung.pdf", 10, "application/pdf")], null);
    expect(settled).toEqual(["error"]);
    expect(runs).toEqual([{ uploaded: 0, failed: 1, albums: {} }]);
  });
});
