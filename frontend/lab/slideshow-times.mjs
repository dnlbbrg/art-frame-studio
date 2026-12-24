#!/usr/bin/env node
/**
 * Lab: the slideshow times journey in German on a phone and a desktop, against the mock fixture `slideshowTimes`. It walks the
 * Diashows list, the editor (Wie oft?, Wann?, a rule card with its month view, Nur wenn), the frame page and the "Niemand zu
 * Hause" setting in 17 steps, under /lab like inside Home Assistant. The clock is pinned to Tuesday 15 December 2026, 10:40
 * (Berlin), so the weekday words repeat on every run: the fixture's weekend rule starts on a Friday, its second rule runs on
 * a Tuesday. Every check names its step and the part of the app that owns it. Writes results.json (pass, expected, actual,
 * owner) and the screenshots (suffix -390 or -1280) to --out; exits 1 on any failure.
 *
 *   npm run build:lab && node lab/slideshow-times.mjs [--port 5362] [--out .lab-out/slideshow-times] [--viewport 390|1280]
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { bundle, startServer } from "./lab-common.mjs";
import { COND, CARD, ED, FIRST, FRIDAY, EMPTY_FRIDAY, OFTEN, ROW, SATURDAY, SHOWS, SUNDAY, WHEN, atLeast, has, lab, lacks, noSideScroll, whole, wholeAll } from "./slideshow-times-kit.mjs";

const args = Object.fromEntries(
  [
    ...process.argv
      .slice(2)
      .join(" ")
      .matchAll(/--(\w+) (\S+)/g),
  ].map((m) => [m[1], m[2]]),
);
const port = Number(args.port ?? 5362);
const out = resolve(args.out ?? ".lab-out/slideshow-times");
const VIEWPORTS = [
  { name: "390", width: 390, height: 844, hasTouch: true },
  { name: "1280", width: 1280, height: 800, hasTouch: false },
];
const NOW = "2026-12-15T09:40:00Z";
const WEEKEND_ROW = "Wechselt stündlich, jede 2. Woche von Freitag 16:00 bis Sonntag 18:00 und jeden Dienstag von 14:00 bis 18:00";
if (!existsSync(join(bundle, "artframe-studio.js"))) {
  console.error("No bundle found. Run `npm run build:lab` first (or point LAB_BUNDLE at a lab build).");
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const STEPS = [
  async function list(j) {
    j.begin(1, "list");
    await j.open("schedules");
    const [kinder, run] = [ROW("rot-kinderzimmer"), j.narrow ? ".run-inline" : ".run"];
    await j.check("Kinderzimmer says its whole times sentence", WEEKEND_ROW, j.text(`${kinder} .sum`));
    await j.ask("the sentence is not cut off", true, `${kinder} .sum`, whole);
    await j.check("the right column starts with the next change or a wait", /^(Nächster Wechsel|Wartet)/, j.text(`${kinder} ${run}`));
    await j.all("no row's right column is a bare clock time", false, `af-view-schedules .row[data-id] ${run}`, (all) => all.some((e) => /^\d{1,2}:\d\d$/.test(e.textContent.trim())));
    await j.says("Gästezimmer shows „Bedingung fehlt“ and its note", ROW("rot-gaestezimmer"), "Bedingung fehlt", "fehlt in Home Assistant");
    await j.check("Flur shows no „fehlt“", lacks("fehlt"), j.text(ROW("rot-flur")));
    await j.says("Sommer shows „Abgelaufen“ and „Alle Zeitpläne sind vorbei.“", ROW("rot-sommer"), "Abgelaufen", "Alle Zeitpläne sind vorbei.");
    await j.shot("list");
  },

  async function editorTop(j) {
    j.begin(2, "editor");
    await j.openRow("rot-kinderzimmer");
    await j.count("no segmented control", 0, "af-segmented");
    await j.count("one album chooser outside „Wann?“", 1, `${ED} .albumbtn`);
    await j.says("the first line is the whole slideshow sentence", `${ED} .sentence`, "Wechselt stündlich", "jede 2. Woche von Freitag 16:00 bis Sonntag 18:00", "jeden Dienstag von 14:00 bis 18:00");
    await j.ask("„Nach Zeitplan“ is chosen", true, `${WHEN} af-list-item[data-key=rules]`, (el) => el.hasAttribute("selected"));
    await j.all("two collapsed rule cards", [false, false], CARD, (cards) => cards.map((c) => c.hasAttribute("expanded")));
    await j.all("the card heads say their whole sentences", [true, true], `${CARD} af-list-item.head`, wholeAll);
    await j.check("the heads are the two rules' sentences", /Freitag 16:00 bis Sonntag 18:00.*Dienstag/, async () => `${await j.phrase(0)} | ${await j.phrase(1)}`);
    await j.shot("editor-top");
  },

  async function editorWhen(j) {
    j.begin(3, "editor");
    await j.scrollTo(WHEN);
    const lines = () => j.at(WHEN).evaluate((w) => [...w.shadowRoot.querySelectorAll(".next li")].map((e) => e.textContent.trim()));
    await j.check("„Die nächsten Male“ lists a line of each rule, none empty", /^[^|]+(\|[^|]+)+$/, async () => (await lines()).join("|"));
    await j.check("the weekend line reads „… bis Sonntag, …, 18:00“", /bis Sonntag, .*, 18:00/, async () => (await lines()).join("|"));
    const outside = `${WHEN} .group[aria-label="Außerhalb dieser Zeiten"]`;
    await j.says("„Außerhalb dieser Zeiten“ is shown", outside, "Bild bleibt stehen", "Bilder aus dem Album „Kinderzimmer“");
    await j.ask("its second option is disabled and says what it needs", [true, true], `${outside} af-list-item[data-key=source]`, (el) => [
      el.hasAttribute("disabled"),
      el.textContent.includes("Album in dieser Zeit"),
    ]);
    await j.scrollTo(`${WHEN} .sub`, "center");
    await j.shot("editor-when");
  },

  async function ruleCard(j) {
    j.begin(4, "editor");
    await j.at(`${CARD} af-list-item.head`).click();
    await j.at(`${FIRST} af-month [data-date="${SUNDAY}"]`).waitFor();
    await j.page.waitForTimeout(900);
    const [card, field] = [j.card(0), (label) => j.card(0).locator("af-field", { has: j.page.getByText(label, { exact: true }) })];
    const inside = async () => {
      const [top, footer] = await j.sheet();
      const [h, f] = [await card.locator("af-list-item.head").boundingBox(), await card.locator("af-field").first().boundingBox()];
      return h.y >= top - 1 && f.y + f.height <= footer + 1;
    };
    await j.check("the card head and „Abstand“ are inside the sheet body, above the footer", true, inside);
    await j.check("„Wiederholen“ is 2 Wochen", "2 Wochen", () =>
      card
        .locator("af-field")
        .first()
        .evaluate((el) => `${el.value} ${el.unit}`),
    );
    await j.check("„An“ is Freitag only", [4], () => card.locator("af-weekdays").evaluate((el) => [...el.days]));
    await j.check("„Von“ is 16:00", "16:00", () => field("Von").locator("input").inputValue());
    await j.check("„Bis“ is Sonntag 18:00", "Sonntag 18:00", () =>
      card.evaluate((c) => `${c.shadowRoot.querySelector("af-menu.until").textContent.trim()} ${c.shadowRoot.querySelectorAll('af-field[type="time"]')[1].value}`),
    );
    await j.says("„Ab“ counts weeks and names the first time", `${FIRST} af-list-item.head`, "Gezählt wird ab der Woche vom", "Erster Termin:");
    await j.shot("rule-card");
    await j.scrollTo(`${FIRST} af-month`);
    await j.ask("the month view shows bars and its legend", [true, true], `${FIRST} af-month`, (m) => [
      m.shadowRoot.querySelectorAll(".track i").length > 0,
      m.shadowRoot.querySelectorAll(".legend li").length > 0,
    ]);
    await j.shot("rule-month");
    if (!j.narrow) return;
    j.begin(17, "editor");
    await j.all("390: every month day button is at least the target minimum (44 px)", atLeast(44), `${FIRST} af-month .day`, (days) =>
      Math.min(...days.map((d) => Math.min(d.getBoundingClientRect().width, d.getBoundingClientRect().height))),
    );
    await j.ask("390: no horizontal overflow in the sheet (month open)", true, `${ED} af-sheet`, noSideScroll);
  },

  async function exceptions(j) {
    j.begin(5, "editor");
    await j.expandWeekend();
    const lines = () => j.at(WHEN).evaluate((w) => [...w.shadowRoot.querySelectorAll(".next li")].map((e) => e.textContent.trim()).join("|"));
    const [sentence, said] = [j.text(`${ED} .sentence`), () => j.at(`${FIRST} .month-wrap .helper[aria-live]`).evaluate((el) => el.textContent)];
    const struck = (what, wanted) => j.all(what, wanted, `${CARD} af-month .day.struck`, (days) => days.map((d) => d.dataset.date));
    await j.day(SUNDAY).click();
    await struck("the three days of that weekend are struck through", [FRIDAY, SATURDAY, SUNDAY]);
    await j.check("the live region says „… ausgelassen.“", has("ausgelassen."), said);
    await j.check("the card sentence says „außer am“", has("außer am"), () => j.phrase(0));
    await j.check("the slideshow sentence says „mit Ausnahmen“", has("mit Ausnahmen"), sentence);
    await j.check("„Die nächsten Male“ no longer lists that weekend", /^(?!.*(18|20)\. Dezember).+$/, lines);
    await j.shot("month-skip");
    await j.day(SUNDAY).click();
    await struck("tapped again: every day is back", []);
    await j.check("the live region says „… wieder dabei.“", has("wieder dabei."), said);
    await j.check("the sentences lose the exception", lacks("außer am"), async () => `${await j.phrase(0)} ${await sentence()}`);
    await j.check("the weekend is listed again", /20\. Dezember/, lines);
  },

  async function extraDay(j) {
    j.begin(6, "editor");
    await j.expandWeekend();
    await j.scrollTo(`${FIRST} af-month`);
    await j.day(EMPTY_FRIDAY).click();
    await j.check("the tapped Friday carries a +", true, () => j.day(EMPTY_FRIDAY).evaluate((d) => d.querySelector(".plus") !== null));
    await j.check("the card sentence says „zusätzlich am“", has("zusätzlich am"), () => j.phrase(0));
    await j.shot("month-add");
    await j.day(EMPTY_FRIDAY).click();
    await j.count("the second tap takes the extra time away again, none is left", 0, `${CARD} af-month .plus`);
    await j.check("no extra time is left in the sentence", lacks("zusätzlich"), () => j.phrase(0));
  },

  async function startDate(j) {
    j.begin(7, "editor");
    await j.expandWeekend();
    await j.type(
      j
        .card(0)
        .locator("af-field", { has: j.page.getByText("Ab", { exact: true }) })
        .locator("input")
        .first(),
      SATURDAY,
    );
    await j.says("„Erster Termin“ is the clipped weekend", `${FIRST} af-list-item.head`, "Erster Termin: Samstag, 19. Dezember, 0:00 bis Sonntag, 20. Dezember, 18:00.");
    await j.says("„Vor dem Startdatum läuft nichts.“ is shown", `${FIRST} af-list-item.head`, "Vor dem Startdatum läuft nichts.");
    await j.scrollTo(`${FIRST} af-field[type=date]`, "center");
    await j.shot("rule-start");
  },

  async function ruleAlbum(j) {
    j.begin(8, "editor");
    await j.expandWeekend();
    await j.card(0).locator("af-button.change").click();
    await j.card(0).locator("af-menu.album .item", { hasText: "Kim" }).first().click();
    await j.page.waitForTimeout(500);
    await j.scrollTo(`${WHEN} .sub`, "center");
    await j.ask("„Bilder aus dem Album Kinderzimmer“ is enabled", [true, true], `${WHEN} af-list-item[data-key=source]`, (el) => [
      !el.hasAttribute("disabled"),
      el.textContent.includes("Bilder aus dem Album „Kinderzimmer“"),
    ]);
    await j.says("the head meta says „Album: Kim“", `${FIRST} af-list-item.head`, "Album: Kim");
    await j.shot("rule-album");
  },

  async function often(j) {
    j.begin(9, "editor");
    await j.scrollTo(OFTEN);
    await j.at(`${OFTEN} [data-key="custom"]`).click();
    await j.at(`${OFTEN} af-field.interval button.menu`).click();
    await j.at(`${OFTEN} af-menu .item:has-text("Tage")`).click();
    await j.type(j.at(`${OFTEN} af-field.interval input`), "8");
    await j.ask("typing 8 Tage stops at 7 Tage, as the frame page's field does", "7 Tage", `${OFTEN} af-field.interval`, (f) => `${f.value} ${f.unit}`);
    // a stored interval past seven days (the migration keeps it) shows its error: put one into the draft
    await j.at(ED).evaluate((e) => e.patch({ interval_minutes: 20160 }));
    await j.says("the error is shown for a stored interval past 7 Tage", OFTEN, "Mehr als 7 Tage geht nicht. Für seltener lege unter „Wann?“ einen Zeitplan an.");
    await j.check("Save is disabled with that reason", /^true,.*7 Tage/, async () => String(await j.saveState()));
    await j.scrollTo(`${OFTEN} legend`);
    await j.shot("editor-often");
  },

  async function discard(j) {
    j.begin(10, "editor");
    await j.page.keyboard.press("Escape");
    await j.check("„Änderungen verwerfen?“ is asked", true, () => j.page.getByText("Änderungen verwerfen?", { exact: true }).last().isVisible());
    await j.shot("discard");
    await j.page.getByText("Weiter bearbeiten", { exact: true }).last().click();
    await j.ask("„Weiter bearbeiten“ keeps the editor open", true, ED, (e) => e.open);
    await j.says("„Weiter bearbeiten“ keeps the draft", OFTEN, "Mehr als 7 Tage geht nicht");
    await j.page.keyboard.press("Escape");
    await j.page.getByText("Verwerfen", { exact: true }).last().click();
    await j.check("„Verwerfen“ closes the editor on the schedules route", "/schedules", j.path);
  },

  async function newRule(j) {
    j.begin(11, "editor");
    await j.openRow("rot-kinderzimmer");
    await j.scrollTo(`${WHEN} af-button[variant=quiet]`, "center");
    await j.at(`${WHEN} af-button[variant=quiet]`).click();
    await j.page.waitForTimeout(900);
    const [card, third] = [j.card(2), `${CARD}:nth-of-type(3)`];
    const time = (i) => card.locator('af-field[type="time"]').nth(i);
    await j.ask("the new card is expanded", true, third, (c) => c.hasAttribute("expanded"));
    await j.check("its head is at the top of the sheet body", true, async () => {
      const [[top], head] = [await j.sheet(), await card.locator("af-list-item.head").boundingBox()];
      return head.y >= top - 1 && head.y < top + 80;
    });
    await j.check("„Abstand“ holds the cursor", /af-field/, async () => String(await j.focused()));
    await j.type(time(0).locator("input"), "22:00");
    await j.type(time(1).locator("input"), "06:00");
    await j.says("„Endet am nächsten Tag.“ is shown", third, "Endet am nächsten Tag.");
    await j.check("the card sentence reads „… von 22:00 bis 6:00“", has("von 22:00 bis 6:00"), () => j.phrase(2));
    const wrapped = async () => {
      const [menu, field, own] = [await card.locator("af-menu.until").boundingBox(), await time(1).boundingBox(), await card.boundingBox()];
      return (field.x >= menu.x + menu.width - 1 || field.y >= menu.y + menu.height - 1) && field.x + field.width <= own.x + own.width && menu.x >= own.x;
    };
    await j.check("„Bis“: the day menu and the time field neither overlap nor leave the card (the row wraps when too narrow)", true, wrapped);
    if (j.narrow) {
      j.begin(17, "editor");
      await j.ask("390: no horizontal overflow in the sheet (new rule)", true, `${ED} af-sheet`, noSideScroll);
    }
    await j.scrollTo(third);
    await j.shot("rule-new");
  },

  async function conditions(j) {
    j.begin(12, "editor");
    await j.scrollTo(COND);
    await j.at(`${COND} af-button.add`).click();
    await j.at(`${COND} af-menu .item:has-text("Je nachdem, wer zu Hause ist")`).click();
    await j.page.waitForTimeout(600);
    await j.says("the card is shown with the all-must-hold sentence", COND, "Die Diashow läuft nur, wenn alles zutrifft.");
    await j.count("there is one condition card", 1, `${COND} .card`);
    await j.shot("conditions");
    await j.at(`${COND} .cond-head af-icon-button`).click();
    await j.count("the card is gone", 0, `${COND} .card`);
    await j.check("the cursor is on „Bedingung hinzufügen“", /af-button\.add/, async () => String(await j.focused()));
  },

  async function framePage(j) {
    j.begin(13, "frame-page");
    await j.open("frames/AA0000000001");
    await j.at("af-frame-shows af-button.more-link").click();
    const title = (what, wanted) => j.ask(what, wanted, `${SHOWS} af-sheet`, (s) => s.getAttribute("heading"));
    await title("the Diashow editor names the frame", "Diashow auf Büro links");
    await j.ask("the editor is docked at 1280 and a sheet at 390", j.narrow ? "dialog" : "complementary", `${SHOWS} af-sheet section.panel`, (p) => p.getAttribute("role"));
    await j.scrollTo(`${SHOWS} fieldset.when`, "center");
    await j.says("the „Wann“ row says the times and where to change them", `${SHOWS} fieldset.when`, "Wann", "Immer", "Im Diashow-Editor ändern");
    await j.shot("frame-when");
    if (j.narrow) {
      // the switcher lies under the sheet's scrim: only the router (the browser's back, a link) can switch frames now
      await j.page.evaluate(() => {
        history.pushState(null, "", "/lab/frames/AA0000000002");
        window.dispatchEvent(new CustomEvent("location-changed"));
      });
    } else {
      await j.at('nav.switcher a[href$="AA0000000002"]').click();
    }
    await j.count("a clean editor follows the switch without a toast", 0, "af-toast");
    await title("the editor title names the new frame", "Diashow auf Flur");
    await j.check("the address is the new frame's", "/frames/AA0000000002", j.path);
    await j.shot("frame-switch");
    await j.at(`${SHOWS} [data-key="custom"]`).click();
    await j.page.locator(`${SHOWS} af-segmented`).getByText("Std.", { exact: true }).click();
    await j.type(j.at(`${SHOWS} af-field.interval input`), "200");
    await j.ask("the interval stepper does not go above 168 Std.", "168", `${SHOWS} af-field.interval`, (f) => f.value);
  },

  async function brokenCondition(j) {
    j.begin(14, "editor");
    await j.open("schedules/rot-gaestezimmer");
    await j.scrollTo(COND);
    await j.says("the card says the switch is missing and what to do", COND, "fehlt in Home Assistant. Wähle etwas anderes oder entferne die Bedingung.");
    await j.check("Save is disabled, its reason names the missing condition", [true, "Eine Bedingung fehlt in Home Assistant."], j.saveState);
    await j.shot("editor-broken");
    await j.at(`${COND} af-entity-picker .trigger`).click();
    await j.page.waitForTimeout(700);
    const picker = `${COND} af-entity-picker af-choice-panel`;
    await j.says("the picker lists Gästemodus, Fenster Küche and Wochenende", picker, "Gästemodus", "Fenster Küche", "Wochenende");
    await j.check("the picker has no „Suchen“", lacks("Suchen"), j.text(picker));
    await j.shot("entity-picker");
  },

  async function migrated(j) {
    j.begin(15, "editor");
    await j.open("schedules/rot-flur");
    await j.scrollTo(COND);
    await j.says("the switch card shows „Flur“", COND, "Flur");
    await j.check("the switch card does not say „Fehlt in Home Assistant“", /^(?!.*fehlt).*$/i, j.text(COND));
    await j.check("Save is enabled", [false, ""], j.saveState);
    await j.check("the rule reads „Werktags von 7:00 bis 9:00“", has("Werktags von 7:00 bis 9:00"), () => j.phrase(0));
    await j.shot("editor-migrated");
  },

  async function nobodyHome(j) {
    j.begin(16, "nobody-home-panel");
    await j.open("frames/AA0000000001");
    await j.at("af-frame-detail af-menu af-icon-button[slot=trigger]:visible").click();
    await j.at('af-frame-detail af-menu .item:has-text("Rahmeneinstellungen")').click();
    const row = 'af-frame-settings af-switch[label="Pausieren, wenn niemand zu Hause ist"]';
    await j.ask("„Pausieren, wenn niemand zu Hause ist“ is there and off", false, row, (s) => s.checked);
    await j.scrollTo(row, "center");
    await j.at(row).click();
    await j.says("on: „Zählt: alle Personen.“ and „Ändern“", "af-frame-settings", "Zählt: alle Personen.", "Ändern");
    await j.shot("frame-nobody-home");
    await j.at('af-frame-settings af-button:has-text("Ändern")').click();
    await j.page.waitForTimeout(800);
    await j.check("„Wer zählt?“ lists Alex zu Hause and Kim unterwegs", /Alex zu Hause.*Kim unterwegs/, j.text("af-who-counts"));
    await j.shot("who-counts");
  },
];

const results = { generatedAt: new Date().toISOString(), checks: [], failures: [] };
const server = await startServer(port);
let browser;
try {
  browser = await chromium.launch();
  for (const { name: viewport, hasTouch, ...size } of VIEWPORTS.filter((v) => !args.viewport || v.name === args.viewport)) {
    const context = await browser.newContext({ viewport: size, hasTouch, locale: "de-DE", colorScheme: "light", reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.clock.install({ time: new Date(NOW) });
    const j = lab(page, viewport, results, { out, port });
    page.on("pageerror", (e) => results.checks.push({ viewport, step: 0, owner: "panel", what: "no page error", pass: false, expected: "none", actual: String(e) }));
    for (const run of STEPS) {
      try {
        await run(j);
      } catch (e) {
        const actual = String(e.message).split("\n").slice(0, 3).join(" ");
        results.checks.push({ viewport, step: -1, owner: run.name, what: `${run.name} ran to its end`, pass: false, expected: "no error", actual });
        console.log("FAIL", viewport, run.name, actual);
        await page.screenshot({ path: join(out, `stuck-${run.name}-${viewport}.png`) }).catch(() => undefined);
      }
    }
    await context.close();
  }
} finally {
  await browser?.close();
  server.close();
}
results.failures = results.checks.filter((c) => !c.pass);
writeFileSync(join(out, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
console.log(`${results.checks.length - results.failures.length} of ${results.checks.length} checks passed, results in ${join(out, "results.json")}`);
process.exit(results.failures.length ? 1 : 0);
