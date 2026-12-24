// States of the Frames and Activity screens for `npm run lab -- --states frames`.
// Every state runs at desktop and mobile, light and dark; results.json lists them all.
// The dock floats over the page and can cover a target, so most clicks go to the element itself.
// a missing control throws (an act error that fails the run), so a state that never opened is never a green shot
const press = (locator) => locator.first().evaluate((el) => el.click(), null, { timeout: 5000 });
const click = (selector) => async (page) => press(page.locator(selector));
// The ⋯ menu is about clickability: it opens and picks with the real mouse at the target's centre.
const mouse = async (page, locator) => {
  const box = await locator.first().boundingBox({ timeout: 5000 });
  if (!box) throw new Error(`${locator} has no box`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
};
// On every width: the desktop popover and the narrow "Mehr" sheet.
const menu = async (page) => mouse(page, page.locator("af-frame-detail af-menu af-icon-button"));
const menuItem = (text) => async (page) => {
  await menu(page);
  await page.waitForTimeout(400);
  await mouse(page, page.locator("af-frame-detail af-menu .item").filter({ hasText: text }));
};
// The album strip sits below the fold: bring a part of it into view, then use the real mouse (the menu shows on hover).
const album = (selector) => async (page) => {
  const target = page.locator(selector).first();
  await target.scrollIntoViewIfNeeded({ timeout: 5000 });
  await page.waitForTimeout(300);
};
const albumMenu = (n) => async (page) => {
  await album("af-frame-album .strip")(page);
  await mouse(page, page.locator(`af-frame-album .item:nth-child(${n}) af-menu af-icon-button`));
  await page.waitForTimeout(400);
};
const albumDelete = (n) => async (page) => {
  await albumMenu(n)(page);
  await mouse(page, page.locator("af-frame-album af-menu .item:visible").filter({ hasText: "Vom Rahmen löschen" }).first());
  await page.waitForTimeout(500);
};
const detail = (id, extra = {}) => ({ route: `frames/${id}`, fixture: "default", ...extra });

export default [
  { name: "list", fixture: "default", route: "frames" },
  { name: "list-empty", fixture: "empty", route: "frames" },
  { name: "list-en", fixture: "default", route: "frames", lang: "en" },
  { name: "detail-gen1", ...detail("AA0000000001") },
  { name: "detail-gen1-landscape", ...detail("AA0000000002") },
  { name: "detail-gen2-temp", ...detail("AA0000000003") },
  { name: "detail-offline", ...detail("AA0000000004") },
  { name: "detail-stuck", ...detail("AA0000000004", { fixture: "phases" }) },
  { name: "detail-nonadmin", ...detail("AA0000000003", { fixture: "nonadmin" }) },
  { name: "detail-unknown", ...detail("AA0000000001", { fixture: "unknown" }) },
  // unknown fixture: Anrichte (unknown model, no picture) and Treppenhaus (Gen 1, picture from the app,
  // no position in its list). Jobs hanging for hours (stuck on card, dock and ticket) are in every fixture.
  { name: "list-unknown", fixture: "unknown", route: "frames" },
  { name: "list-unknown-en", fixture: "unknown", route: "frames", lang: "en" },
  { name: "detail-app-picture", ...detail("AA0000000006", { fixture: "unknown" }) },
  { name: "detail-app-picture-en", ...detail("AA0000000006", { fixture: "unknown", lang: "en" }) },
  { name: "detail-anrichte", ...detail("AA0000000005", { fixture: "unknown" }) },
  { name: "detail-anrichte-en", ...detail("AA0000000005", { fixture: "unknown", lang: "en" }) },
  { name: "detail-missing", ...detail("NOPE") },
  { name: "detail-en", ...detail("AA0000000003", { lang: "en" }) },
  { name: "menu", ...detail("AA0000000003", { act: menu }) },
  { name: "confirm", ...detail("AA0000000003", { act: menuItem("Ältestes Bild vom Rahmen löschen") }) },
  { name: "picker", ...detail("AA0000000003", { act: click("af-frame-detail af-button[variant=primary]") }) },
  { name: "settings", ...detail("AA0000000003", { act: menuItem("Rahmeneinstellungen") }) },
  { name: "data", ...detail("AA0000000001", { act: async (page) => press(page.getByText("Gerätedaten")) }) },
  {
    name: "orientation",
    ...detail("AA0000000001", {
      act: async (page) => {
        await press(page.locator("af-frame-detail .orient af-segmented button[role=radio]").nth(1));
        await page.waitForTimeout(900);
      },
    }),
  },
  // the album strip: its menu, the picture on display, a picture that waits for the frame, the trashed ones, the unknown ones
  { name: "album", ...detail("AA0000000003", { act: album("af-frame-album .strip") }) },
  { name: "album-menu", ...detail("AA0000000003", { act: albumMenu(2) }) },
  { name: "album-menu-on-display", ...detail("AA0000000003", { act: albumMenu(1) }) },
  { name: "album-confirm", ...detail("AA0000000003", { act: albumDelete(2) }) },
  { name: "album-pending", ...detail("AA0000000001", { act: albumMenu(5) }) },
  { name: "album-trash-notice", ...detail("AA0000000003", { act: album("af-frame-album af-notice.trash-note") }) },
  {
    name: "album-trash-confirm",
    ...detail("AA0000000001", {
      act: async (page) => {
        await album("af-frame-album af-notice.trash-note")(page);
        await press(page.locator("af-frame-album af-notice.trash-note af-button"));
        await page.waitForTimeout(500);
      },
    }),
  },
  {
    name: "album-trash-progress",
    ...detail("AA0000000001", {
      act: async (page) => {
        await album("af-frame-album af-notice.trash-note")(page);
        await press(page.locator("af-frame-album af-notice.trash-note af-button"));
        await page.waitForTimeout(500);
        await page.locator("af-frame-album af-confirm af-hold-button").first().click({ force: true, delay: 1600 }); // held, not clicked
        await page.waitForTimeout(700);
      },
    }),
  },
  { name: "album-unknown", ...detail("AA0000000001", { fixture: "unknown", act: album("af-frame-album af-notice.unknown-note") }) },
  { name: "album-nonadmin", ...detail("AA0000000003", { fixture: "nonadmin", act: album("af-frame-album .strip") }) },
  { name: "album-en", ...detail("AA0000000001", { lang: "en", act: albumMenu(5) }) },
  {
    // the dialog that trashes the library's copy of a frame picture offers to delete it from the frame too
    name: "trash-copy-dialog",
    route: "library/image/img-0007",
    fixture: "default",
    act: async (page) => {
      await mouse(page, page.locator("lib-viewer af-menu [slot=trigger]:visible").first());
      await page.waitForTimeout(400);
      await mouse(page, page.locator("lib-viewer af-menu .item:visible").filter({ hasText: "In den Papierkorb" }).first());
      await page.waitForTimeout(500);
    },
  },
  { name: "activity", fixture: "default", route: "activity" },
  { name: "activity-phases", fixture: "phases", route: "activity" },
  { name: "activity-failed", fixture: "failed", route: "activity" },
  { name: "activity-empty", fixture: "empty", route: "activity" },
  { name: "activity-en", fixture: "default", route: "activity", lang: "en" },
  { name: "act-open", fixture: "phases", route: "activity", act: click("af-view-activity af-activity-row[expandable]:nth-of-type(3) button.row") },
  {
    name: "act-sheet",
    fixture: "phases",
    route: "activity",
    // the filter sheet exists on a phone only; wide shows the registers in the page, so the shot is the page itself
    act: async (page, vp) => {
      if (vp.width < 600) await press(page.locator("af-view-activity .tools af-icon-button[icon=sliders]"));
    },
  },
];
