#!/usr/bin/env node
/**
 * Lab: the way back out of a picture. Runs the panel under its own address (harness history mode, as inside Home
 * Assistant) and clicks through it in German on a phone and a desktop: frame, album picture and out again by every
 * exit, the browser's back after each, and the same from a wall. Asserts the address, the words of the way back, the
 * album strip and the scroll position. Writes results.json and screenshots to --out; exits 1 on any failure.
 *
 *   npm run build:lab && node lab/way-back.mjs [--port 5361] [--out .lab-out/way-back]
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { bundle, startServer } from "./lab-common.mjs";

const args = Object.fromEntries(
  [
    ...process.argv
      .slice(2)
      .join(" ")
      .matchAll(/--(\w+) (\S+)/g),
  ].map((m) => [m[1], m[2]]),
);
const port = Number(args.port ?? 5361);
const out = resolve(args.out ?? ".lab-out/way-back");
const ORIGIN = `http://127.0.0.1:${port}`;
const VIEWPORTS = [
  { name: "390", width: 390, height: 844, hasTouch: true },
  { name: "1280", width: 1280, height: 800, hasTouch: false },
];
const FRAME = "/lab/frames/AA0000000003";
const FRAME_NAME = "Sofa";
const WALL = "/lab/wall/place-wohnzimmer";
const WALL_NAME = "Wohnzimmer";

if (!existsSync(join(bundle, "artframe-studio.js"))) {
  console.error("No bundle found. Run `npm run build:lab` first.");
  process.exit(1);
}
mkdirSync(out, { recursive: true });

/** One journey on a fresh page: the steps of a user, and checks that wait for their state and never throw. */
function journey(page, name, record) {
  const layer = page.locator('section.layer[data-state="active"]');
  const path = () => {
    const url = new URL(page.url());
    return url.pathname + url.search;
  };
  const self = {
    page,
    layer,
    path,
    async check(what, read, wanted) {
      const is = (v) => (typeof wanted === "function" ? wanted(v) : JSON.stringify(v) === JSON.stringify(wanted));
      let got;
      for (const end = Date.now() + 8_000; Date.now() < end; await page.waitForTimeout(60)) {
        got = await Promise.resolve(read()).catch((e) => `error: ${e.message.split("\n")[0]}`);
        if (is(got)) break;
      }
      record({ journey: name, what, ok: !!is(got), got, ...(typeof wanted === "function" ? {} : { wanted }) });
    },
    at: (what, wanted) => self.check(`${what}: the address`, path, wanted),
    shot: async (label) => {
      await page.waitForTimeout(500);
      await page.screenshot({ path: join(out, `${name}-${label}.png`), timeout: 60_000 });
    },
    cell: (i) => layer.locator("af-frame-album .cell").nth(i),
    cellClass: (i) => async () => ((await self.cell(i).getAttribute("class")) ?? "").split(/\s+/).includes("trashed"),
    /** The browser's own back, and forward again to where the journey stood. */
    async back(what, wanted) {
      const stood = path();
      await page.evaluate(() => history.back());
      await self.at(`${what}, then the browser's back`, wanted);
      await page.evaluate(() => history.forward());
      await self.at(`${what}, forward again`, stood);
    },
    /** A tap on a touch screen opens the picture's menu, whose first entry leads to the library; a click opens it directly. */
    async openPicture(i) {
      await self.cell(i).click();
      if (self.narrow) await page.getByRole("menuitem", { name: "In der Bibliothek öffnen" }).click();
    },
    viewer: () => layer.locator("lib-viewer"),
    closeButton: () => layer.locator("lib-viewer .close"),
    closeLabel: () => self.closeButton().getAttribute("label"),
    /** The edit button or the more menu: in the bar on a phone, beside the picture on a desktop. */
    async pick(selector) {
      await layer
        .locator(`lib-viewer ${self.narrow ? ".bar" : "aside .actions"}`)
        .locator(selector)
        .first()
        .click();
    },
    async trash() {
      await self.pick("af-menu af-button, af-menu af-icon-button");
      await page.getByText("In den Papierkorb", { exact: true }).last().click();
    },
    async editorClose() {
      await layer.locator("af-studio #btnCancel").click();
    },
    narrow: page.viewportSize().width < 600,
    /** The frame page's own way back: the toolbar's chevron on a phone, the link above the frame on a desktop. */
    wayBack: () => (self.narrow ? page.locator("af-toolbar .back") : layer.locator("af-frame-detail a.back")),
    wayBackName: async () => (self.narrow ? self.wayBack().getAttribute("label") : (await self.wayBack().innerText()).trim()),
    scrollTop: () => layer.evaluate((el) => Math.round(el.scrollTop)),
  };
  return self;
}

/** Frame list, frame, with the album strip scrolled into view. */
async function openFrame(j) {
  await j.page.goto(`${ORIGIN}/lab/frames`);
  await j.layer.locator(`af-frame-unit[device-id="AA0000000003"] a`).first().click();
  await j.at("the frame", FRAME);
  await j.cell(0).waitFor();
}

const pictureOf = async (j, i) => {
  // on a touch screen the cell is a button with a menu and carries no address: it is the one the menu's entry opens
  const href = j.narrow ? `/lab/library/image/img-000${i + 1}?from=${encodeURIComponent(j.path().slice(4))}` : await j.cell(i).getAttribute("href");
  return { href, id: decodeURIComponent(new URL(href, ORIGIN).pathname.split("/").at(-1)) };
};

const JOURNEYS = {
  async close(j) {
    await openFrame(j);
    await j.page.waitForTimeout(400);
    await j.cell(1).scrollIntoViewIfNeeded();
    await j.page.waitForTimeout(200);
    const top = await j.scrollTop();
    const { href } = await pictureOf(j, 1);
    await j.openPicture(1);
    await j.at("the album picture carries the frame", href);
    await j.check("the close button names the frame", j.closeLabel, `Zurück zu ${FRAME_NAME}`);
    await j.shot("picture");
    await j.closeButton().click();
    await j.at("closed", FRAME);
    await j.check("the frame page stands where it was scrolled", j.scrollTop, (v) => Math.abs(v - top) <= 2);
    await j.shot("back-on-frame");
    await j.back("closed", "/lab/frames");
    await j.openPicture(1);
    await j.at("opened again", href);
    await j.viewer().waitFor();
    await j.page.keyboard.press("Escape");
    await j.at("Escape", FRAME);
    await j.page.waitForTimeout(400);
    await j.at("Escape is spent once", FRAME);
    await j.back("Escape", "/lab/frames");
  },

  async edit(j) {
    await openFrame(j);
    const { href, id } = await pictureOf(j, 1);
    await j.openPicture(1);
    await j.viewer().waitFor();
    await j.pick("af-button:has-text('Bearbeiten')");
    await j.at("the editor carries the frame", `/lab/library/image/${id}/studio${new URL(href, ORIGIN).search}`);
    await j.editorClose();
    await j.at("the editor closed on the picture", href);
    await j.check("the picture still names the frame", j.closeLabel, `Zurück zu ${FRAME_NAME}`);
    await j.closeButton().click();
    await j.at("then the frame", FRAME);
    await j.back("edited and closed", "/lab/frames");

    // an unsaved change: the browser's back asks, "Verwerfen" goes on to the picture, its toast reopens the edit
    await j.openPicture(1);
    await j.viewer().waitFor();
    await j.pick("af-button:has-text('Bearbeiten')");
    const studio = j.layer.locator("af-studio");
    await studio.locator("#btnCancel").waitFor();
    await j.page.waitForTimeout(800);
    await j.page.evaluate(() => {
      const find = (root) => {
        for (const el of root.querySelectorAll("*")) {
          if (el.localName === "af-studio") return el;
          const hit = el.shadowRoot && find(el.shadowRoot);
          if (hit) return hit;
        }
        return null;
      };
      find(document).debug.setAngle(2);
    });
    await j.page.evaluate(() => history.back());
    // by role: the editor's hidden draft banner carries a "Verwerfen" button too, which a text match picks as the last one
    const discard = j.page.getByRole("button", { name: "Verwerfen", exact: true });
    await discard.waitFor();
    await j.shot("leave-question");
    await discard.click();
    await j.at("the unsaved edit discarded", href);
    await j.page.getByText("Rückgängig", { exact: true }).last().click();
    await j.at("the discarded edit restored", `/lab/library/image/${id}/studio${new URL(href, ORIGIN).search}`);
    await studio.locator("#btnCancel").waitFor();
    await j.page.waitForTimeout(800);
    await j.editorClose();
    await j.page.getByRole("button", { name: "Verwerfen", exact: true }).click();
    await j.at("closed again", href);
    await j.closeButton().click();
    await j.at("and the frame", FRAME);
    await j.back("discarded", "/lab/frames");
  },

  async delete(j) {
    await openFrame(j);
    const { href } = await pictureOf(j, 0);
    await j.check("the copy is in the library", j.cellClass(0), false);
    await j.openPicture(0);
    await j.viewer().waitFor();
    await j.trash();
    await j.at("deleted", FRAME);
    await j.check("the strip shows the copy in the trash", j.cellClass(0), true);
    await j.shot("deleted");
    await j.page.getByText("Rückgängig", { exact: true }).last().click();
    await j.check("undo: the strip shows it normal again", j.cellClass(0), false);
    await j.page.waitForTimeout(500);
    await j.at("undo stays on the frame", FRAME);
    await j.shot("undone");
    await j.page.evaluate(() => history.back());
    await j.at("deleted and undone, then the browser's back", "/lab/frames");
    await j.page.evaluate(() => history.forward());
    await j.at("forward again", FRAME);

    await j.openPicture(0);
    await j.at("the restored picture opens", href);
    await j.viewer().waitFor();
    await j.trash();
    await j.at("deleted again", FRAME);
    await j.back("deleted", "/lab/frames");
    await j.openPicture(0);
    const text = j.layer.locator("lib-viewer af-empty.trashed af-button");
    await j.check("the trashed picture's button names the frame", async () => (await text.innerText()).trim(), `Zurück zu ${FRAME_NAME}`);
    await j.shot("trashed-picture");
    await j.layer.locator("lib-viewer af-button[icon=restore]:visible").first().click();
    await j.at("restored from its page", FRAME);
    await j.check("the strip shows it normal", j.cellClass(0), false);
  },

  async step(j) {
    await openFrame(j);
    const { href } = await pictureOf(j, 1);
    await j.openPicture(1);
    await j.viewer().waitFor();
    for (const key of ["ArrowRight", "ArrowRight", "ArrowLeft"]) {
      const before = j.path();
      await j.page.keyboard.press(key);
      await j.check(`${key} shows another picture with the same way back`, j.path, (p) => p !== before && p.split("?")[1] === href.split("?")[1]);
      await j.page.waitForTimeout(300);
    }
    await j.closeButton().click();
    await j.at("stepped and closed", FRAME);
    await j.back("stepped and closed", "/lab/frames");
  },

  async wall(j) {
    await j.page.goto(`${ORIGIN}${WALL}`);
    const slot = j.layer.locator("af-view-wall .slot").first();
    await slot.waitFor();
    await j.page.waitForTimeout(800);
    await slot.click();
    await j.layer.locator("af-wall-frame-detail af-button:has-text('Alle Details')").click();
    await j.check("the frame opens with the wall as its way back", j.path, (p) => p.startsWith("/lab/frames/") && p.endsWith(`?from=${encodeURIComponent(WALL.slice(4))}`));
    const frame = j.path();
    await j.check("the way back is the wall", j.wayBackName, j.narrow ? `Zurück zu ${WALL_NAME}` : WALL_NAME);
    await j.shot("frame");
    await j.cell(0).waitFor();
    const { href } = await pictureOf(j, 0);
    await j.openPicture(0);
    await j.at("the picture nests the wall in the frame", href);
    await j.closeButton().click();
    await j.at("closed on the frame, which still knows the wall", frame);
    await j.check("the way back is still the wall", j.wayBackName, j.narrow ? `Zurück zu ${WALL_NAME}` : WALL_NAME);
    await j.wayBack().click();
    await j.at("back on the wall", WALL);
    await j.page.waitForTimeout(500);
    await j.shot("back-on-wall");
    await j.check("the first entry again: nothing piled up", () => j.page.evaluate(() => history.state?.afPrev ?? null), null);
  },

  async editFromFrame(j) {
    await openFrame(j);
    await j.layer.locator("af-frame-detail .edit").first().click();
    await j.check("the editor opens for the frame", j.path, (p) => p.includes("/studio?") && p.includes("return=frame"));
    await j.editorClose();
    await j.at("closed on the frame", FRAME);
    await j.back("edited from the frame", "/lab/frames");
  },
};

const results = { generatedAt: new Date().toISOString(), checks: [], failures: [] };
const server = await startServer(port);
let browser;
try {
  browser = await chromium.launch();
  for (const { name: viewport, hasTouch, ...size } of VIEWPORTS) {
    for (const [name, run] of Object.entries(JOURNEYS)) {
      const context = await browser.newContext({ viewport: size, hasTouch, locale: "de-DE", reducedMotion: "reduce" });
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      const record = (check) => {
        results.checks.push({ viewport, ...check });
        console.log(check.ok ? "ok  " : "FAIL", viewport, check.journey, "|", check.what, check.ok ? "" : JSON.stringify(check.got));
      };
      page.on("pageerror", (e) => record({ journey: name, what: "no page error", ok: false, got: String(e) }));
      const j = journey(page, `${viewport}-${name}`, record);
      try {
        await run(j);
      } catch (e) {
        record({ journey: name, what: "ran to its end", ok: false, got: String(e.message).split("\n").slice(0, 3).join(" ") });
        await page.screenshot({ path: join(out, `${viewport}-${name}-stuck.png`) }).catch(() => undefined);
      }
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server.close();
}
results.failures = results.checks.filter((c) => !c.ok);
writeFileSync(join(out, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
console.log(`${results.checks.length - results.failures.length} of ${results.checks.length} checks passed, results in ${join(out, "results.json")}`);
process.exit(results.failures.length ? 1 : 0);
