#!/usr/bin/env node
/**
 * Lab for the library view: every state of the view (viewer, studio, selection, trash, send,
 * import, uploads, drop target, languages) at desktop and mobile in light and dark. Each shot runs
 * the same layout checks as the route lab (overflow, text overlap, images) plus console errors and
 * failed requests, goes into results.json, and any problem fails the run.
 *
 *   npm run build:lab && npm run lab:library -- --port 5183 --out <dir> [--only studio,send]
 */
import { deflateSync } from "node:zlib";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { bundle, inspect, shoot, startServer } from "./lab-common.mjs";
import { failures, inPage as alignment } from "./gates/alignment.mjs";
import { hoverFailures } from "./gates/hover.mjs";
import { fieldFailures } from "./gates/fields.mjs";
import { tipFailures } from "./gates/tooltips.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "1"]] : acc), []),
);
const port = Number(args.port ?? 5183);
const out = resolve(args.out ?? join(here, "../.lab-out/library"));
const only = args.only ? new Set(args.only.split(",")) : null;
if (!existsSync(join(bundle, "artframe-studio.js"))) {
  console.error("No bundle found. Run `npm run build:lab` first.");
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const server = await startServer(port);

/** A small gradient PNG, so upload tiles show a real picture instead of a flat pixel. */
function gradientPng(w, h, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x += 1) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      const t = (x / w + y / h) / 2;
      raw[o] = Math.round(r * (1 - t) + 235 * t);
      raw[o + 1] = Math.round(g * (1 - t) + 225 * t);
      raw[o + 2] = Math.round(b * (1 - t) + 200 * t);
    }
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const files = (names) =>
  names.map((name, i) => ({
    name,
    mimeType: "image/png",
    buffer: gradientPng(
      120,
      160,
      [
        [40, 90, 150],
        [150, 70, 60],
        [60, 120, 80],
        [200, 160, 50],
        [100, 80, 140],
      ][i % 5],
    ),
  }));

const D = { name: "desktop", width: 1440, height: 900 };
const M = { name: "mobile", width: 390, height: 844 };
const T = { name: "tablet", width: 768, height: 1024 };
const L = { name: "laptop", width: 1024, height: 768 };
const X = { name: "wide", width: 1920, height: 1080 };
const ALL = [M, T, L, D, X];
const sleep = (p, ms = 500) => p.waitForTimeout(ms);
const narrow = (p) => p.viewportSize().width < 600;
/** Ctrl or Cmd click on the first `n` tiles: selection without entering a mode first. */
const pick = async (p, n) => {
  for (let i = 0; i < n; i += 1)
    await p
      .locator("lib-grid .cell .tile")
      .nth(i)
      .click({ modifiers: ["ControlOrMeta"] });
  await sleep(p, 400);
};
/** The narrow toolbar actions live in the shell toolbar (views/mobile/chrome.ts). */
const toolbarAction = (p, icon) => p.locator(`af-toolbar af-icon-button[icon=${icon}]`).click();
/** A visible control of the Bildstudio by its exact label. */
const studioText = (p, text) => p.locator("af-studio").getByText(text, { exact: true }).locator("visible=true").first();
/** A visible studio control labelled `text` must show as chosen (aria-checked, -selected or -pressed), or the state was never applied. */
const chosen = async (p, text) => {
  const states = await p
    .locator("af-studio")
    .getByText(text, { exact: true })
    .locator("visible=true")
    // a label inside a component's shadow root (af-tool-item) takes the state from its host
    .evaluateAll((els) =>
      els
        .map((el) => el.closest("[aria-checked], [aria-selected], [aria-pressed]") ?? el.getRootNode().host?.closest("[aria-checked], [aria-selected], [aria-pressed]"))
        .filter(Boolean)
        .map((c) => c.getAttribute("aria-checked") ?? c.getAttribute("aria-selected") ?? c.getAttribute("aria-pressed")),
    );
  if (!states.includes("true")) throw new Error(`studio: no chosen control "${text}" (${states.join(", ") || "none with a state"})`);
};
/** Bounding boxes of two elements must not overlap vertically (b sits above a). */
const above = async (p, upper, lower, what) => {
  const a = await p.locator(upper).first().boundingBox();
  const b = await p.locator(lower).first().boundingBox();
  if (!a || !b) throw new Error(`${what}: missing ${!a ? upper : lower}`);
  if (a.y + a.height > b.y + 0.5) throw new Error(`${what}: ${upper} bottom ${Math.round(a.y + a.height)} overlaps ${lower} top ${Math.round(b.y)}`);
};

/** Every grid cell on screen must be fully opaque (an exit fade must not stick to a reused node). */
const opaque = async (p, what) => {
  const faded = await p.locator("lib-grid .cell[data-key]").evaluateAll((cells) =>
    cells
      .filter((c) => {
        const r = c.getBoundingClientRect();
        return r.bottom > 0 && r.top < innerHeight && r.width > 0;
      })
      .filter((c) => getComputedStyle(c).opacity !== "1")
      .map((c) => `${c.dataset.key} opacity ${getComputedStyle(c).opacity}`),
  );
  if (faded.length) throw new Error(`${what}: ${faded.slice(0, 3).join(", ")}`);
};

/** No child of a shown selection bar may reach past the bar's edges (a long album label once ran over the grid). */
const selbarContained = async (p) => {
  const bar = p.locator(".selbar");
  if (!(await bar.count()) || !(await bar.first().isVisible())) return;
  const outside = await bar.first().evaluate((el) => {
    const b = el.getBoundingClientRect();
    return [...el.children]
      .map((c) => ({ c, r: c.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && (r.left < b.left - 0.5 || r.right > b.right + 0.5))
      .map(({ c, r }) => `${c.dataset.action ?? c.className} ${Math.round(r.left)}..${Math.round(r.right)} outside ${Math.round(b.left)}..${Math.round(b.right)}`);
  });
  if (outside.length) throw new Error(`selection bar child outside the bar: ${outside.join(", ")}`);
};

/** [name, path, viewports, themes, lang, act(page), fixture?] */
const S = [
  ["viewer", "/library/image/img-0001", [D, M], ["light", "dark"], "de", async () => {}],
  [
    "viewer-info",
    "/library/image/img-0001",
    [M],
    ["light"],
    "de",
    async (p) => {
      await p.locator("lib-viewer .grabber").click();
      await sleep(p, 500);
    },
  ],
  [
    "viewer-more",
    "/library/image/img-0001",
    [M],
    ["light"],
    "de",
    async (p) => {
      await p.locator("lib-viewer .bar af-menu af-icon-button").click();
      await sleep(p, 600);
    },
  ],
  ["viewer-mid", "/library/image/img-0003", [L, X], ["light"], "de", async () => {}],
  ["viewer-en", "/library/image/img-0002", [D], ["light"], "en", async () => {}],
  ["studio", "/library/image/img-0001/studio", [D, M], ["light", "dark"], "de", async () => {}],
  ["studio-en", "/library/image/img-0002/studio", [D], ["light"], "en", async () => {}],
  ["studio-landscape", "/library/image/img-0005/studio", [D], ["light"], "de", async () => {}],
  [
    "studio-proof",
    "/library/image/img-0003/studio",
    [D],
    ["light", "dark"],
    "de",
    async (p) => {
      await studioText(p, "Rahmen").click();
      await sleep(p, 1800);
    },
  ],
  [
    "studio-contain",
    "/library/image/img-0003/studio",
    [D],
    ["light"],
    "de",
    async (p) => {
      await studioText(p, "Rahmung").click();
      await sleep(p, 300);
      await studioText(p, "Einpassung").click();
      await sleep(p, 300);
      await studioText(p, "Einpassen").click();
      await sleep(p, 600);
      await chosen(p, "Einpassen");
    },
  ],
  // Rahmung opens on the mat width (Breite); a tap on the selected item would fold the control away
  [
    "studio-mat",
    "/library/image/img-0004/studio",
    [D],
    ["light"],
    "de",
    async (p) => {
      await studioText(p, "Rahmung").click();
      await sleep(p, 400);
      await chosen(p, "Breite");
    },
  ],
  [
    "studio-m-mat",
    "/library/image/img-0001/studio",
    [M],
    ["light"],
    "de",
    async (p) => {
      await studioText(p, "Rahmung").click();
      await sleep(p, 400);
      await chosen(p, "Breite");
    },
  ],
  [
    "studio-m-adjust",
    "/library/image/img-0001/studio",
    [M],
    ["light"],
    "de",
    async (p) => {
      await studioText(p, "Licht und Farbe").click();
      await sleep(p, 400);
    },
  ],
  [
    "studio-m-preview",
    "/library/image/img-0001/studio",
    [M],
    ["light"],
    "de",
    async (p) => {
      await studioText(p, "Rahmen").click();
      await sleep(p, 1800);
    },
  ],
  ["list", "/library", ALL, ["light"], "de", async () => {}],
  [
    "list-select",
    "/library",
    ALL,
    ["light", "dark"],
    "de",
    async (p) => {
      await p.keyboard.press("Control+a");
      await sleep(p, 500);
      if (await p.locator("af-dock").isVisible()) await above(p, "af-dock", ".selbar", "dock above the selection bar");
    },
  ],
  [
    "select-mode",
    "/library",
    [M],
    ["light"],
    "de",
    async (p) => {
      await toolbarAction(p, "select");
      await sleep(p, 500);
    },
  ],
  [
    "select-two",
    "/library",
    [M, D],
    ["light"],
    "de",
    async (p) => {
      await pick(p, 2);
    },
  ],
  [
    "trash-toast",
    "/library",
    [M],
    ["light"],
    "de",
    async (p) => {
      await toolbarAction(p, "select");
      await sleep(p, 300);
      await pick(p, 2);
      await p.locator(".selbar [data-action=trash]").click();
      await sleep(p, 900);
      await above(p, "af-toast", ".selbar", "toast above the selection bar");
      await opaque(p, "cells after trash");
    },
  ],
  [
    "trash-undo",
    "/library",
    [M, D],
    ["light"],
    "de",
    async (p) => {
      await pick(p, 2);
      await p.locator(".selbar [data-action=trash]").click();
      await sleep(p, 900);
      await opaque(p, "cells after trash");
      await p.locator("af-toast af-button").click();
      await sleep(p, 900);
      await opaque(p, "cells after undo");
    },
  ],
  ["list-en", "/library", [D], ["light"], "en", async () => {}],
  ["trash", "/library/trash", [D, M], ["light", "dark"], "de", async () => {}],
  ["album", "/library/album/album-urlaub", ALL, ["light"], "de", async () => {}],
  ["album-en", "/library/album/album-urlaub", [D, M], ["dark"], "en", async () => {}],
  [
    "album-fill-start",
    "/library/album/album-urlaub",
    [D, M],
    ["light", "dark"],
    "de",
    async (p) => {
      await p.locator("af-empty af-button[data-action=fill]").click();
      await sleep(p, 900);
    },
  ],
  [
    "album-fill",
    "/library/album/album-urlaub",
    [D, M, T],
    ["light"],
    "de",
    async (p) => {
      await p.locator("af-empty af-button[data-action=fill]").click();
      await sleep(p, 900);
      await pick(p, 2);
    },
  ],
  [
    "album-fill-en",
    "/library/album/album-urlaub",
    [D, M],
    ["light"],
    "en",
    async (p) => {
      await p.locator("af-empty af-button[data-action=fill]").click();
      await sleep(p, 900);
      await pick(p, 2);
    },
  ],
  [
    "album-fill-cancel",
    "/library/album/album-urlaub",
    [D],
    ["light"],
    "de",
    async (p) => {
      await p.locator("af-empty af-button[data-action=fill]").click();
      await sleep(p, 900);
      await pick(p, 1);
      await p.locator(".selbar [data-action=cancel]").click();
      await sleep(p, 900);
      if (!(await p.locator("af-empty af-button[data-action=fill]").isVisible())) throw new Error("cancel did not return to the empty album");
    },
  ],
  [
    "album-filled",
    "/library/album/album-urlaub",
    [D, M],
    ["light"],
    "de",
    async (p) => {
      await p.locator("af-empty af-button[data-action=fill]").click();
      await sleep(p, 900);
      await pick(p, 2);
      await p.locator(".selbar [data-action=album]").click();
      await sleep(p, 1200);
    },
  ],
  // justified rows: mixed formats, landscape only, panoramas, a format filter and the fit chip
  ["grid-mixed", "/library", ALL, ["light", "dark"], "de", async () => {}, "libMixed"],
  ["grid-landscape", "/library", [D, M], ["light", "dark"], "de", async () => {}, "libLandscape"],
  ["grid-pano", "/library", [D, M], ["light", "dark"], "de", async () => {}, "libPano"],
  [
    "grid-fit",
    "/library",
    [D],
    ["light", "dark"],
    "de",
    async (p) => {
      await p.locator("lib-grid .cell").nth(1).hover();
      await sleep(p, 500);
    },
    "libMixed",
  ],
  [
    "grid-select-mix",
    "/library",
    [D, M],
    ["light", "dark"],
    "de",
    async (p) => {
      await p.keyboard.press("Control+a");
      await sleep(p, 500);
    },
    "libMixed",
  ],
  ["imports", "/library/imports", [D], ["light"], "de", async () => {}],
  // the frames' pictures: copies of what each frame shows, the first pass running, one frame failing, one frame's scope
  ["framepics", "/library", [D, M], ["light", "dark"], "de", async () => {}, "framepics"],
  ["framepics-en", "/library", [D, M], ["light", "dark"], "en", async () => {}, "framepics"],
  ["framepics-imports", "/library/imports", [D, M], ["light", "dark"], "de", async () => {}, "framepics"],
  ["framepics-imports-en", "/library/imports", [D, M], ["light", "dark"], "en", async () => {}, "framepics"],
  ["framesync", "/library", [D, M], ["light", "dark"], "de", async () => {}, "framesync"],
  ["framesync-imports", "/library/imports", [D, M], ["light", "dark"], "de", async () => {}, "framesync"],
  ["framesync-imports-en", "/library/imports", [D, M], ["light"], "en", async () => {}, "framesync"],
  ["framefailed-imports", "/library/imports", [D, M], ["light", "dark"], "de", async () => {}, "framefailed"],
  ["framefailed-imports-en", "/library/imports", [D, M], ["light"], "en", async () => {}, "framefailed"],
  ["frame-scope", "/library/imports/AA0000000002", [D, M], ["light", "dark"], "de", async () => {}],
  [
    "search-empty",
    "/library",
    [D, M],
    ["light"],
    "de",
    async (p) => {
      if (narrow(p)) {
        await toolbarAction(p, "search");
        await sleep(p, 300);
      }
      await p.locator("af-field.search input").fill("zzzxx");
      await sleep(p, 2500);
    },
  ],
  [
    "send",
    "/library",
    [D, M, T],
    ["light", "dark"],
    "de",
    async (p) => {
      await pick(p, 1);
      await p.locator(".selbar [data-action=send]").click();
      await sleep(p, 900);
    },
  ],
  [
    "send-pick",
    "/library",
    [D, M],
    ["light"],
    "de",
    async (p) => {
      await pick(p, 2);
      await p.locator(".selbar [data-action=send]").click();
      await sleep(p, 900);
      await p.locator("lib-send af-list-item[checkable]").nth(0).click();
      await p.locator("lib-send af-list-item[checkable]").nth(2).click();
      await sleep(p, 500);
    },
  ],
  [
    "send-asleep",
    "/library",
    [D, M],
    ["light", "dark"],
    "de",
    async (p) => {
      await pick(p, 1);
      await p.locator(".selbar [data-action=send]").click();
      await sleep(p, 900);
      await p.locator("lib-send af-list-item[checkable]").nth(0).click();
      await sleep(p, 500);
    },
    "sleepaway",
  ],
  [
    "send-many",
    "/library",
    [D, M],
    ["light"],
    "de",
    async (p) => {
      await p.keyboard.press("Control+a");
      await sleep(p, 600);
      await p.locator(".selbar [data-action=send]").click();
      await sleep(p, 900);
    },
  ],
  [
    "import",
    "/library",
    [D, M],
    ["light", "dark"],
    "de",
    async (p) => {
      if (narrow(p)) {
        await toolbarAction(p, "upload");
        await sleep(p, 500);
        await p.getByText("Aus Medien").click({ force: true });
      } else await p.getByText("Aus Medien importieren").first().click({ force: true });
      await sleep(p, 1000);
      const box = await p.locator("af-button.confirm").boundingBox();
      const sheet = await p.locator("af-dialog .panel").boundingBox();
      if (!box || !sheet || box.x < sheet.x - 0.5 || box.x + box.width > sheet.x + sheet.width + 0.5) throw new Error(`import confirm button outside the sheet: ${JSON.stringify({ box, sheet })}`);
    },
  ],
  [
    "import-pick",
    "/library",
    [D, M],
    ["light", "dark"],
    "de",
    async (p) => {
      if (narrow(p)) {
        await toolbarAction(p, "upload");
        await sleep(p, 500);
        await p.getByText("Aus Medien").click({ force: true });
      } else await p.getByText("Aus Medien importieren").first().click({ force: true });
      await sleep(p, 900);
      await p.getByText("Meine Medien").first().click({ force: true });
      await sleep(p, 900);
      await p.locator("af-dialog af-thumb").nth(1).click({ force: true });
      await sleep(p, 500);
    },
  ],
  [
    "add-sheet",
    "/library",
    [M],
    ["light"],
    "de",
    async (p) => {
      await toolbarAction(p, "upload");
      await sleep(p, 600);
    },
  ],
  [
    "drop",
    "/library",
    [D],
    ["light"],
    "de",
    async (p) => {
      await p.evaluate(() => {
        const dt = new DataTransfer();
        dt.items.add(new File(["x"], "a.png", { type: "image/png" }));
        window.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true }));
      });
      await sleep(p, 500);
    },
  ],
  [
    "upload",
    "/library",
    [D, M],
    ["light"],
    "de",
    async (p) => {
      await p
        .locator("input.files")
        .setInputFiles(files(["Foto 1.png", "Foto 2.png", "Foto 3.png", "Foto 4.png", "Foto 5.png"]).concat([{ name: "doc.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") }]));
      await sleep(p, 120);
    },
  ],
  [
    "upload-error",
    "/library",
    [D, M],
    ["light"],
    "de",
    async (p) => {
      await p.locator("input.files").setInputFiles([{ name: "doc.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") }]);
      await sleep(p, 300);
    },
  ],
  [
    "upload-queued",
    "/library",
    [D],
    ["light", "dark"],
    "de",
    async (p) => {
      await p.locator("input.files").setInputFiles(files(["Foto 1.png", "Foto 2.png", "Foto 3.png", "Foto 4.png", "Foto 5.png"]));
      await sleep(p, 60);
    },
  ],
  [
    "trash-emptied",
    "/library/trash",
    [D, M],
    ["light", "dark"],
    "de",
    async (p) => {
      await p.getByText("Papierkorb leeren").first().click({ force: true });
      await sleep(p, 600);
      await p.locator("af-confirm af-hold-button").first().click({ force: true, delay: 1600 });
      await sleep(p, 900);
      if (await p.locator("lib-grid .cell").count()) throw new Error("trash still shows pictures after emptying");
    },
  ],
  [
    "confirm-empty",
    "/library/trash",
    [D, M],
    ["light", "dark"],
    "de",
    async (p) => {
      await p.getByText("Papierkorb leeren").first().click({ force: true });
      await sleep(p, 600);
    },
  ],
];

const results = {
  generatedAt: new Date().toISOString(),
  shots: [],
  totals: { actErrors: 0, consoleErrors: 0, failedRequests: 0, overflow: 0, overlap: 0, images: 0, alignment: 0, hover: 0, fields: 0, tooltips: 0 },
};
// The browser and the server are released even when a shot throws.
const browser = await chromium.launch();
try {
  for (const [name, path, vps, themes, lang, act, fixture = "default"] of S) {
    if (only && !only.has(name)) continue;
    for (const vp of vps) {
      for (const theme of themes) {
        const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: theme, reducedMotion: "reduce", locale: lang === "de" ? "de-DE" : "en-US" });
        const page = await ctx.newPage();
        page.setDefaultTimeout(6000);
        const consoleErrors = [];
        const failedRequests = [];
        const actErrors = [];
        page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
        page.on("pageerror", (e) => consoleErrors.push(String(e)));
        page.on("requestfailed", (r) => failedRequests.push(`${r.url()} ${r.failure()?.errorText ?? ""}`));
        page.on("response", (r) => r.status() >= 400 && failedRequests.push(`${r.status()} ${r.url()}`));
        const q = new URLSearchParams({ mock: "1", fixture, dark: theme === "dark" ? "1" : "0", path, kit: "1", lang });
        await page.goto(`http://127.0.0.1:${port}/?${q}`, { waitUntil: "networkidle" });
        await page.evaluate(() => document.fonts.ready);
        await sleep(page, 1500);
        try {
          await act(page);
          await selbarContained(page);
        } catch (e) {
          actErrors.push(String(e).slice(0, 160));
        }
        await sleep(page, 400);
        const { problems } = await page.evaluate(inspect);
        problems.alignment = failures(await page.evaluate(`(${alignment})()`));
        const file = `${name}-${vp.name}-${theme}.png`;
        await shoot(page, join(out, file));
        // the interaction gates move the mouse and the focus, so they run after the shot
        problems.hover = await hoverFailures(page);
        problems.fields = await fieldFailures(page);
        problems.tooltips = await tipFailures(page);
        results.shots.push({ file, name, viewport: vp.name, theme, lang, actErrors, consoleErrors, failedRequests, ...problems });
        results.totals.actErrors += actErrors.length;
        results.totals.consoleErrors += consoleErrors.length;
        results.totals.failedRequests += failedRequests.length;
        results.totals.overflow += problems.overflow.length;
        results.totals.overlap += problems.overlap.length;
        results.totals.images += problems.images.length;
        results.totals.alignment += problems.alignment.length;
        results.totals.hover += problems.hover.length;
        results.totals.fields += problems.fields.length;
        results.totals.tooltips += problems.tooltips.length;
        const bad =
          actErrors.length +
          consoleErrors.length +
          failedRequests.length +
          problems.overflow.length +
          problems.overlap.length +
          problems.images.length +
          problems.alignment.length +
          problems.hover.length +
          problems.fields.length +
          problems.tooltips.length;
        if (bad)
          console.log(
            file,
            JSON.stringify({
              actErrors,
              consoleErrors: consoleErrors.slice(0, 2),
              failedRequests: failedRequests.slice(0, 2),
              overflow: problems.overflow.slice(0, 3),
              overlap: problems.overlap.slice(0, 3),
              images: problems.images.slice(0, 2),
              alignment: problems.alignment.slice(0, 3),
              hover: problems.hover.slice(0, 3),
              fields: problems.fields.slice(0, 3),
              tooltips: problems.tooltips.slice(0, 3),
            }),
          );
        await ctx.close();
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}
writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results.totals));
// an act error means the state was never reached: its shot shows something else, so it fails the run like any other problem
if (results.totals.actErrors)
  console.log(
    `FAIL ${results.totals.actErrors} act errors: ${results.shots
      .filter((r) => r.actErrors.length)
      .map((r) => r.file)
      .join(", ")}`,
  );
console.log(`${results.shots.length} screenshots and results.json in ${out}`);
process.exit(Object.values(results.totals).some((n) => n > 0) ? 1 : 0);
