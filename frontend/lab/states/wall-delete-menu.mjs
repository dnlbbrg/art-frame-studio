// The held delete in a wall's menu: what goes with the wall is named under it (`npm run lab -- --state-file wall-delete-menu --lang de,en`).
// An act that finds nothing throws, so a state that never opened the menu is never a green shot.

/** Opens the "…" menu of the shown wall, a sheet on a phone, and waits for the consequence beside the held action. */
const openMenu = async (page) => {
  await page.waitForTimeout(900);
  const trigger = page.locator("af-view-wall af-menu af-icon-button[slot=trigger], af-app-bar af-icon-button[icon=more], af-icon-button[icon=more]").locator("visible=true").first();
  await trigger.click();
  await page.locator(".item.hold .hint, af-m-actions .final p").locator("visible=true").first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(500);
};

export default [
  { name: "wall-delete-show-de", fixture: "default", route: "wall", lang: "de", act: openMenu },
  { name: "wall-delete-show-and-sleep-de", fixture: "sleepnie", route: "wall", lang: "de", act: openMenu },
  { name: "wall-delete-show-and-sleep-en", fixture: "sleepnie", route: "wall", lang: "en", act: openMenu },
];
