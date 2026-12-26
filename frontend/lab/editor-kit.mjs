/** What the labs of the photo editor share. */

/** Runs in the page: the editor's shadow root. */
export const EDITOR_ROOT = `(() => {
  const deep = (root, sel) => { const hit = root.querySelector(sel); if (hit) return hit; for (const el of root.querySelectorAll("*")) { const inner = el.shadowRoot && deep(el.shadowRoot, sel); if (inner) return inner; } return null; };
  const s = deep(document, "af-studio");
  return s && s.shadowRoot;
})()`;

/** Loads the open editor again while its picture file is missing. Returns whether the editor says so. */
export async function openWithoutPicture(page) {
  const src = await page.evaluate((root) => new URL(eval(root).host.image.image_url, location.href).pathname, EDITOR_ROOT);
  const missing = (url) => url.pathname === src;
  await page.route(missing, (route) => route.fulfill({ status: 404, body: "" }));
  await page.reload({ waitUntil: "networkidle" });
  const said = await page
    .waitForFunction(
      (root) => {
        const message = eval(root)?.querySelector("#stageErr");
        return message && !message.hidden;
      },
      EDITOR_ROOT,
      { timeout: 15000 },
    )
    .catch(() => null);
  await page.unroute(missing);
  return !!said;
}
