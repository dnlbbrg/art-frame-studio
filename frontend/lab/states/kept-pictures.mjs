// Lab states of the pictures kept on a frame: the strip with its count, its menu, the picker's box (free, kept already on its
// way, no place left), and the library tile and its menu. `npm run build:lab && npm run lab -- --state-file kept-pictures --lang de,en`.
// An act that finds nothing throws, so a state that never showed its part is never a green shot.
const ROUTE = "frames/AA0000000001";

const inPage = (name, fn, arg) => async (page) => {
  await page.waitForTimeout(900);
  const ok = await page.evaluate(
    async ([source, input]) => {
      const root = document.querySelector("artframe-studio-panel").shadowRoot;
      const all = (from, out = []) => {
        for (const el of from.querySelectorAll("*")) {
          out.push(el);
          if (el.shadowRoot) all(el.shadowRoot, out);
        }
        return out;
      };
      const find = (sel) => all(root).find((el) => el.matches(sel));
      const pause = (ms) => new Promise((done) => setTimeout(done, ms));
      return await new Function("find", "pause", "input", `return (${source})(find, pause, input)`)(find, pause, input);
    },
    [fn.toString(), arg ?? null],
  );
  if (!ok) throw new Error(`kept-pictures ${name}: the control was not found`);
  await page.waitForTimeout(600);
};

/** Ten pictures, three of them kept: the fill and the kept count stand next to each other. */
const full = inPage("full", async (find) => {
  const detail = find("af-frame-detail");
  const current = detail?.album;
  if (current?.status !== "ready") return false;
  const entries = Array.from({ length: 10 }, (_, i) => ({ ...current.entries[i % current.entries.length], image_index: i + 1, album_id: 2000 + i, kept: i > 1 && i < 5 }));
  detail.album = { ...current, entries, capacity: 10 };
  await detail.updateComplete;
  find("af-frame-album").scrollIntoView({ block: "center" });
  return true;
});

const strip = inPage("strip", (find) => {
  const album = find("af-frame-album");
  album?.scrollIntoView({ block: "center" });
  return !!album?.shadowRoot.querySelector(".mark.pin");
});

const stripMenu = inPage("menu", async (find, pause) => {
  const album = find("af-frame-album");
  album?.scrollIntoView({ block: "center" });
  await pause(300);
  const item = album?.shadowRoot.querySelectorAll(".strip > *")[1];
  const trigger = item?.querySelector("af-icon-button") ?? item?.querySelector("button");
  (trigger?.shadowRoot?.querySelector("button") ?? trigger)?.click();
  return !!trigger;
});

/** The picker with a picture chosen, after the frame said what it keeps. */
const picker = (kind) =>
  inPage(
    `picker ${kind}`,
    async (find, pause, what) => {
      const detail = find("af-frame-detail");
      detail?.shadowRoot.querySelector("af-button[variant=primary]")?.click();
      await pause(900);
      const sheet = find("af-frame-picker[open]");
      if (!sheet) return false;
      const store = detail.store.value;
      const frame = store.frame(detail.deviceId);
      const tile = [...sheet.shadowRoot.querySelectorAll("af-thumb.tile")].find((el) => !frame.kept.image_ids.includes(el.dataset.id));
      if (!tile) return false;
      if (what === "coming") frame.kept = { ...frame.kept, coming: [tile.dataset.id], taken: 2 };
      if (what === "full") frame.kept = { ...frame.kept, taken: 7 };
      tile.click();
      await pause(600);
      const box = sheet.shadowRoot.querySelector("af-checkbox.keep");
      box?.scrollIntoView({ block: "center" });
      return !!box && !!sheet.selected;
    },
    kind,
  );

const tileMenu = async (page) => {
  await page.waitForTimeout(900);
  const cell = page.locator("lib-grid .cell[data-key]").first();
  await cell.hover();
  await cell.locator("af-menu.end af-icon-button").click();
  await page.waitForTimeout(600);
};

export default [
  { name: "strip", fixture: "default", route: ROUTE, act: strip },
  { name: "strip-full", fixture: "default", route: ROUTE, act: full },
  { name: "strip-menu", fixture: "default", route: ROUTE, act: stripMenu },
  { name: "picker-free", fixture: "default", route: ROUTE, act: picker("free") },
  { name: "picker-coming", fixture: "default", route: ROUTE, act: picker("coming") },
  { name: "picker-full", fixture: "default", route: ROUTE, act: picker("full") },
  { name: "library", fixture: "default", route: "library" },
  { name: "library-menu", fixture: "default", route: "library", act: tileMenu },
];
