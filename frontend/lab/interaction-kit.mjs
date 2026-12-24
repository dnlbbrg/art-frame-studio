#!/usr/bin/env node
/**
 * Lab: the six interaction components in a real browser, on the kit page (`kit-interactions`) at 390 px (touch) and
 * 1440 px, light and dark: hold to confirm (tap, letting go, both lengths, keys), the button that tells its work (no
 * sign below 300 ms, constant width, focus stays), the skeleton handover (none for a short wait, no jump), the one
 * gliding mark over wrapped lines, the switch, and the choice panel (grows from its field, a sheet on a phone).
 * Writes results.json and screenshots to --out; exits 1 on a failed check.
 *
 *   npm run build:lab && node lab/interaction-kit.mjs [--port 5371] [--browser chromium|webkit] [--out .lab-out/interaction-kit]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, webkit } from "playwright";
import { startServer } from "./lab-common.mjs";
import { stateUrl } from "./state-url.mjs";

const arg = (name, fallback) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : fallback);
const port = Number(arg("port", 5371));
const engine = arg("browser", "chromium");
const out = resolve(arg("out", ".lab-out/interaction-kit"));
mkdirSync(out, { recursive: true });

const results = [];
const VIEWS = [
  { name: "390-light", width: 390, height: 844, dark: false, phone: true },
  { name: "1440-dark", width: 1440, height: 900, dark: true, phone: false },
];

async function run(browser, view) {
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, hasTouch: view.phone, deviceScaleFactor: 2, colorScheme: view.dark ? "dark" : "light" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const check = (what, ok, got) => results.push({ view: view.name, what, ok: !!ok, got });
  const shot = (name, selector) =>
    page
      .locator(selector)
      .first()
      .screenshot({ path: join(out, `${view.name}-${name}.png`) });
  try {
    await page.goto(stateUrl(port, { fixture: "default", route: "kit", dark: view.dark }));
    await page.locator("af-kit-interactions #hold").waitFor({ timeout: 15_000 });
    await page.waitForTimeout(400);
    // the gallery's demo banner stands far down the page and would push every sheet below itself
    await page.evaluate(() => {
      const find = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? find(e.shadowRoot) : [])]);
      for (const e of find(document)) if (e.localName === "af-banner") e.open = false;
    });
    const status = page.locator("#hold p[role=status]");
    const width = (l) => l.evaluate((el) => el.getBoundingClientRect().width);
    const press = async (l, ms, mid) => {
      await l.scrollIntoViewIfNeeded();
      const b = await l.boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(ms);
      if (mid) await mid();
      await page.mouse.up();
      await page.waitForTimeout(120);
    };

    // hold to confirm
    const album = page.locator("af-hold-button", { hasText: "Album löschen" });
    const photo = page.locator("af-hold-button", { hasText: "Endgültig löschen" }).first();
    const rest = await width(album);
    await press(album, 80);
    check("hold: a short tap deletes nothing", (await status.textContent()).startsWith("Ein kurzer Tipp"), await status.textContent());
    check("hold: a short tap says what to do", (await album.evaluate((el) => el.shadowRoot.textContent)).includes("Gedrückt halten"));
    await shot("hold-hint", "#hold");
    check("hold: the hint keeps the width", Math.abs((await width(album)) - rest) < 0.6, [rest, await width(album)]);
    await press(album, 450, () => shot("hold-mid", "#hold"));
    check("hold: letting go early deletes nothing", (await status.textContent()).startsWith("Ein kurzer Tipp"));
    await page.waitForTimeout(700);
    await press(album, 300, async () => {
      await page.keyboard.press("Escape");
      await page.waitForTimeout(1100);
    });
    check("hold: Escape takes it back", (await status.textContent()).startsWith("Ein kurzer Tipp"), await status.textContent());
    if (view.phone && engine === "chromium") {
      // a real touch: only the browser itself can say whether a finger that slides off still holds
      const cdp = await context.newCDPSession(page);
      const b = await album.boundingBox();
      const touch = (type, dx) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: dx === null ? [] : [{ x: b.x + 20 + dx, y: b.y + b.height / 2 }] });
      await touch("touchStart", 0);
      await page.waitForTimeout(300);
      for (const dx of [40, 90, 140, 200, 260]) await touch("touchMove", dx);
      await page.waitForTimeout(1100);
      await touch("touchEnd", null);
      check("hold: a finger that slides off takes it back", (await status.textContent()).startsWith("Ein kurzer Tipp"), await status.textContent());
      await page.waitForTimeout(700);
    }
    await press(album, 1100);
    check("hold: held to the end deletes", (await status.textContent()) === "Album gelöscht", await status.textContent());
    await press(photo, 1050);
    check("hold: what is lost for good takes longer than 1050 ms", (await status.textContent()) === "Album gelöscht", await status.textContent());
    await page.waitForTimeout(800);
    await press(photo, 1600);
    check("hold: and is done after 1400 ms", (await status.textContent()) === "Foto gelöscht", await status.textContent());
    const wall = page.locator("af-hold-button", { hasText: "Wand löschen" });
    await wall.evaluate((el) => el.shadowRoot.querySelector("button").focus());
    await page.keyboard.down("Space");
    await page.waitForTimeout(1150);
    await page.keyboard.up("Space");
    check("hold: Space held confirms", (await status.textContent()) === "Wand gelöscht", await status.textContent());

    // the held row of a menu
    await page.locator("#hold af-menu af-button").click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(out, `${view.name}-menu.png`) });
    const row = page.getByRole("menuitem", { name: /Löschen/ }).first();
    const before = await status.textContent();
    if (!view.phone) {
      await press(row, 300, async () => {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(1100);
      });
      check("menu: closing it during the hold deletes nothing", (await status.textContent()) === before, await status.textContent());
      // Safari moves the focus off a pressed button, so there the first Escape only ends the hold
      if (await row.isVisible()) await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
      check("menu: Escape closes it after an early release", !(await row.isVisible()));
      await page.locator("#hold af-menu af-button").click();
      await page.waitForTimeout(400);
    }
    await press(row, 1100);
    check("menu: a held row acts", (await status.textContent()) === "Über das Menü gelöscht", await status.textContent());
    await page.waitForTimeout(400);

    // the button that tells its work
    const face = (l) =>
      l.evaluate((el) => ({ line: !!el.shadowRoot.querySelector(".run"), text: el.shadowRoot.querySelector("[role=status]")?.textContent ?? "", focus: el.shadowRoot.activeElement?.tagName ?? "" }));
    const save = page.locator("#work af-button", { hasText: "Speichern" });
    const saveWidth = await width(save);
    // Safari gives a clicked button no focus: the keyboard brings it
    await save.evaluate((el) => el.shadowRoot.querySelector("button").focus());
    await page.keyboard.press("Enter");
    await page.waitForTimeout(120);
    check("button: no sign of work below 300 ms", !(await face(save)).line);
    await page.waitForTimeout(420);
    const busy = await face(save);
    check("button: a line after 300 ms, the focus stays", busy.line && busy.focus === "BUTTON", busy);
    check("button: working keeps the width", Math.abs((await width(save)) - saveWidth) < 0.6, [saveWidth, await width(save)]);
    await shot("work-busy", "#work");
    await page.waitForFunction(() => {
      const find = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? find(e.shadowRoot) : [])]);
      return find(document).some((e) => e.matches("#work af-button") && e.shadowRoot?.querySelector("[role=status]")?.textContent === "Fertig");
    });
    await shot("work-done", "#work");
    check("button: done keeps the width", Math.abs((await width(save)) - saveWidth) < 0.6, [saveWidth, await width(save)]);
    const wrong = page.locator("#work af-button", { hasText: "Geht schief" });
    await wrong.click();
    await page.waitForTimeout(1050);
    check("button: a failure is told", (await face(wrong)).text === "Nicht geklappt", await face(wrong));
    await page.locator("#work af-button", { hasText: "Hochladen" }).click();
    await page.waitForTimeout(1100);
    await shot("work-progress", "#work");

    // skeleton handover
    const gate = page.locator("#wait af-skeleton-gate");
    const height = await gate.evaluate((el) => el.getBoundingClientRect().height);
    const skeleton = () => gate.evaluate((el) => !!el.shadowRoot.querySelector(".skeleton"));
    await page.locator("#wait af-button", { hasText: "Kurz laden" }).click();
    let flashed = false;
    for (let i = 0; i < 6; i++) {
      flashed ||= await skeleton();
      await page.waitForTimeout(50);
    }
    check("skeleton: none for a wait of 200 ms", !flashed);
    await page.locator("#wait af-button", { hasText: "Lange laden" }).click();
    await page.waitForTimeout(600);
    check("skeleton: there after 300 ms", await skeleton());
    const during = await gate.evaluate((el) => el.getBoundingClientRect().height);
    check("skeleton: the place keeps its height", Math.abs(during - height) < 1, [height, during]);
    await shot("wait", "#wait");
    await page.waitForTimeout(1400);
    check("skeleton: gone after the handover", !(await skeleton()));

    // one mark for the whole group, also over wrapped lines
    const mark = () =>
      page.locator("#glide af-filter-register").evaluate((el) => {
        const marks = [...el.shadowRoot.querySelectorAll("*")].filter((e) => /translate/.test(e.style?.transform ?? "") && getComputedStyle(e).opacity === "1");
        const on = el.shadowRoot.querySelector('[aria-checked="true"]')?.getBoundingClientRect();
        const m = marks[0]?.getBoundingClientRect();
        return { n: marks.length, moving: !!marks[0]?.getAnimations().length, dy: m && on ? m.bottom - on.bottom : null, left: m?.left, right: m?.right, on: on && [on.left, on.right] };
      });
    if (!view.phone) {
      const first = await mark();
      await page.locator("#glide af-filter-register").getByText("Schlafzimmer").click();
      await page.waitForTimeout(80);
      const mid = await mark();
      await page.waitForTimeout(500);
      const last = await mark();
      check("mark: one per group, on its way after a choice", first.n === 1 && mid.n === 1 && mid.moving, [first, mid]);
      check("mark: ends at the chosen option", last.n === 1 && Math.abs(last.dy) < 4 && last.left >= last.on[0] - 1 && last.right <= last.on[1] + 1, last);
    }
    const sw = page.locator("#glide af-switch");
    await sw.click();
    await page.waitForTimeout(90);
    await shot("switch-mid", "#glide");
    check("switch: flips", await sw.evaluate((el) => el.checked));

    // the panel out of its field
    await page.locator("#field").click();
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(out, `${view.name}-panel-mid.png`) });
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(out, `${view.name}-panel.png`) });
    const panel = await page.locator("af-choice-panel").evaluate((el) => {
      const find = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? find(e.shadowRoot) : [])]);
      const d = find(el.shadowRoot).find((e) => e.matches("dialog, section.panel") && e.getBoundingClientRect().height > 0);
      const b = d?.getBoundingClientRect();
      return { tag: d?.tagName ?? "", box: b && [b.left, b.top, b.right, b.bottom], vh: innerHeight, vw: innerWidth };
    });
    check(
      view.phone ? "panel: a sheet at the bottom edge" : "panel: a dialog at its field",
      panel.box && (view.phone ? Math.abs(panel.box[3] - panel.vh) < 2 && panel.box[2] - panel.box[0] >= panel.vw - 2 : panel.tag === "DIALOG"),
      panel,
    );
    const focused = await page.evaluate(() => {
      let a = document.activeElement;
      while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
      return `${a?.localName} ${a?.getAttribute("aria-checked")}`;
    });
    if (!view.phone) check("panel: the focus is on the chosen option", focused === "button true", focused);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    check("panel: Escape closes it", !(await page.locator("af-choice-panel").evaluate((el) => el.open)));
  } catch (e) {
    check("the journey runs to its end", false, e.message.split("\n").slice(0, 3).join(" "));
  } finally {
    check("no page errors", errors.length === 0, errors);
    await context.close();
  }
}

const server = await startServer(port);
const browser = await (engine === "webkit" ? webkit : chromium).launch();
try {
  await Promise.all(VIEWS.map((v) => run(browser, v)));
} finally {
  await browser.close();
  server.close();
}
writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 2));
const bad = results.filter((r) => !r.ok);
for (const r of bad) console.log(`FAIL ${r.view}: ${r.what} ${JSON.stringify(r.got)}`);
console.log(`interaction-kit (${engine}): ${results.length - bad.length} of ${results.length} checks ok`);
process.exit(bad.length ? 1 : 0);
