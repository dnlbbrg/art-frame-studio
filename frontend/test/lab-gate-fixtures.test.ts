// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
// @ts-expect-error plain ESM lab modules without types
import { inspect } from "../lab/lab-common.mjs";
// @ts-expect-error plain ESM lab modules without types
import { inPage as gridGate } from "../lab/gates/library-grid.mjs";
// @ts-expect-error plain ESM lab modules without types
import { inPage as edgesInPage } from "../lab/edges-rows.mjs";
// @ts-expect-error plain ESM lab modules without types
import { checkMeasured, checkSheet } from "../lab/edges-check.mjs";
// @ts-expect-error plain ESM lab modules without types
import { hoverRun } from "../lab/gates/hover.mjs";
// @ts-expect-error plain ESM lab modules without types
import { underLayer } from "../lab/accessibility-layer.mjs";
// @ts-expect-error plain ESM lab modules without types
import { failures as rhythmFailures, inPage as rhythmInPage } from "../lab/gates/rhythm.mjs";

/**
 * The lab gates run in Chromium on small pages: each one passes the page that is fine and still fails the page that is
 * broken, so a gate relaxed to stop crying wolf cannot go blind unseen. The pages are built like the panel (custom
 * elements with shadow roots, written as declarative shadow DOM). Without a Chromium the suite fails on purpose (run
 * `npx playwright install chromium`).
 *
 * Each case was seen failing once by undoing its gate rule: the inline link, the dock summary, the card menu, the
 * wrapped chip name, the toolbar, the help mark and the thumbnail rule in lab/lab-common.mjs, lab/gates/library-grid.mjs,
 * lab/edges-rows.mjs and lab/edges-ink.mjs.
 */
let browser: Browser;
let page: Page;
beforeAll(async () => {
  try {
    browser = await chromium.launch();
  } catch (e) {
    throw new Error(`Chromium is required for the lab gate fixtures, install it with "npx playwright install chromium": ${String(e)}`, { cause: e });
  }
  page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
}, 60_000);
afterAll(async () => {
  await browser?.close();
}, 60_000);

const panelPage = (inner: string, head = ""): string =>
  `<!doctype html><html><head><style>body{margin:0;font:16px/20px sans-serif}</style></head><body><artframe-studio-panel><template shadowrootmode="open"><style>*{box-sizing:border-box}${head}</style><main>${inner}</main></template></artframe-studio-panel></body></html>`;
const shadow = (host: string, inner: string, attrs = ""): string => `<${host} ${attrs}><template shadowrootmode="open">${inner}</template></${host}>`;

async function problems(html: string): Promise<{ overflow: string[]; overlap: string[] }> {
  await page.setContent(html);
  const found = (await page.evaluate(inspect)) as { problems: { overflow: string[]; overlap: string[] } };
  return found.problems;
}

describe("overlap gate", () => {
  const paragraph = (link: string): string => `<p style="margin:0;width:400px;position:absolute;top:20px;left:20px">Der Rahmen holt das Bild ab. ${link}</p>`;

  it("lets an inline link inside its paragraph stand in the line, across the shadow root", async () => {
    const link = shadow("x-link", `<a href="#">Mehr dazu</a>`, 'style="display:inline"');
    expect((await problems(panelPage(paragraph(link)))).overlap).toEqual([]);
  });

  it("lets a link follow a headline that wraps: the headline's lines, not their union box, are measured", async () => {
    const link = shadow("x-link", `<a href="#">Mehr dazu</a>`, 'style="display:inline"');
    const sentence = `<div style="position:absolute;top:20px;left:20px;width:150px;font:16px/22px sans-serif"><h2 style="display:inline;font:inherit;margin:0">Alle Diashows sind pausiert.</h2> ${link}</div>`;
    expect((await problems(panelPage(sentence))).overlap).toEqual([]);
  });

  it("lets a toast or popover of the image studio float over the canvas, a plain text over the canvas still fails", async () => {
    const ruler = `<span style="position:absolute;top:30px;left:30px">25</span>`;
    const over = (cls: string): string => `<div ${cls ? `class="${cls}"` : ""} style="position:absolute;top:24px;left:20px"><span>Nicht gesendet</span></div>`;
    for (const cls of ["toast", "popover"]) expect((await problems(panelPage(ruler + over(cls)))).overlap).toEqual([]);
    expect((await problems(panelPage(ruler + over("")))).overlap).toHaveLength(1);
  });

  it("still fails two texts on top of each other", async () => {
    const other = `<p style="margin:0;width:400px;position:absolute;top:22px;left:60px">Ein anderer Absatz</p>`;
    expect((await problems(panelPage(paragraph("") + other))).overlap).toHaveLength(1);
  });

  const dock = (body: string): string =>
    shadow(
      "af-dock",
      `<div style="position:fixed;right:20px;bottom:20px;width:300px;height:48px"><div class="pop" style="position:absolute;bottom:60px;width:300px;height:100px"><af-ticket style="display:block">Ticket</af-ticket></div><button class="summary" style="width:300px;height:48px">Weiße Häuserzeile</button></div>${body}`,
    );

  it("measures the resting dock bar against page text, not the popover of tickets", async () => {
    const under = `<p style="margin:0;position:absolute;left:700px;top:660px;width:200px">Text unter der Leiste</p>`;
    const aboveBar = `<p style="margin:0;position:absolute;left:700px;top:560px;width:200px">Text unter den Tickets</p>`;
    const found = (await problems(panelPage(dock("") + under + aboveBar))).overlap;
    expect(found).toEqual(['p "Text unter der Leiste" covered by the dock']);
  });

  it("keeps a button under the dock bar a finding and the page layer (a tabindex) none", async () => {
    const button = `<button style="position:absolute;left:700px;top:660px;width:100px;height:30px">Senden</button>`;
    const layer = `<section class="layer" tabindex="-1" style="position:absolute;inset:0"></section>`;
    const found = (await problems(panelPage(dock("") + layer + button))).overlap;
    // the page layer (a tabindex over everything) is no control under the dock; the button is, and its words are covered too
    expect(found).toEqual(['button "Senden" covered by the dock', "button under the delivery dock"]);
  });
});

describe("card overflow gate", () => {
  const card = (inner: string): string => `<div class="group" style="position:absolute;left:20px;top:20px;width:200px;height:60px;border:1px solid #000">${inner}</div>`;

  it("fails text that runs past its card", async () => {
    const found = (await problems(panelPage(card(`<span class="label" style="white-space:nowrap">Ein sehr langer Name ohne Umbruch</span>`)))).overflow;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/span\.label .* px past its card div\.group/);
  });

  it("lets an open menu inside the card hang past it like a menu does", async () => {
    const menu = shadow(
      "af-menu",
      `<div class="panel" style="position:absolute;top:40px;left:0;width:160px;height:120px;background:#fff"><span class="label" style="display:block;margin-top:70px">Abstrakt (4)</span></div>`,
      'style="display:block;position:relative"',
    );
    expect((await problems(panelPage(card(menu)))).overflow).toEqual([]);
  });
});

describe("library grid gate", () => {
  // like the frame chip of a tile: a flex box that clips, its name a flex item that clips its own words
  const chip = (name: string): string =>
    shadow(
      "af-view-library",
      `<div class="chip" style="position:absolute;left:20px;top:20px;width:80px;display:flex;overflow:hidden;background:#222;color:#fff"><span class="name" style="min-width:0;${name}">auf Büro links</span></div>`,
    );
  const run = async (html: string): Promise<string[]> => {
    await page.setContent(html);
    return page.evaluate(`(${gridGate})()`);
  };

  it("fails a frame name cut by an ellipsis", async () => {
    const found = await run(panelPage(chip("overflow:hidden;text-overflow:ellipsis;white-space:nowrap")));
    expect(found).toEqual(['text outside its surface: span.name "auf Büro links"']);
  });

  it("passes a name that wraps into a second line", async () => {
    expect(await run(panelPage(chip("white-space:normal")))).toEqual([]);
  });
});

describe("edges gate", () => {
  /** The app bar (brand mark left, icon button right, 32 px edges) and one active page layer holding `rows`. */
  const edges = (rows: string): string => {
    const bar = shadow(
      "af-toolbar",
      `<header style="display:flex;justify-content:space-between;padding:0 32px"><af-brand-mark style="display:block;width:24px;height:24px;background:#000"></af-brand-mark><af-icon-button style="display:block;width:24px;height:24px;background:#000"></af-icon-button></header>`,
    );
    const outlet = shadow("af-router-outlet", `<section class="layer" data-state="active" style="padding:0 32px">${rows}</section>`);
    return `<!doctype html><html><body style="margin:0;font:16px/20px sans-serif"><artframe-studio-panel><template shadowrootmode="open">${bar}${outlet}</template></artframe-studio-panel></body></html>`;
  };
  const full = `<h1 style="margin:0;height:40px;border-bottom:1px solid #000">Titel</h1>`;
  const gate = async (rows: string): Promise<string[]> => {
    await page.setContent(edges(full + rows));
    return checkMeasured(await page.evaluate(`(${edgesInPage})()`)).filter((f: string) => /^row at y/.test(f));
  };
  const box = (tag: string, w: number, extra = ""): string => `<${tag} style="display:block;width:${w}px;border:1px solid #000;${extra}">x</${tag}>`;
  const row = (items: string): string => `<div style="display:flex;gap:16px;margin-top:20px">${items}</div>`;

  it("reads a search field beside selects as a toolbar at its own width", async () => {
    expect(await gate(row(box("af-field", 360) + box("af-filter-select", 110) + box("af-filter-select", 110)))).toEqual([]);
  });

  it("still fails a row of identical buttons that stops far before the right edge", async () => {
    const found = await gate(row(box("af-button", 100) + box("af-button", 100) + box("af-button", 100)));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/3 blocks run 32\.\.\d+ .* and stop \d+ px before the right edge 968/);
  });

  it("lets a line of facts end in its help mark a few px inside the edge, a line that ends in another icon still fails", async () => {
    const icon = `<svg width="16" height="16" viewBox="0 0 16 16" style="display:block"><circle cx="8" cy="8" r="6" fill="none" stroke="#000"/></svg>`;
    const line = (end: string): string => `<div style="display:flex;justify-content:space-between;align-items:center;width:915px;margin-top:20px"><span>Online</span>${end}</div>`;
    expect(await gate(line(shadow("af-help", icon, 'style="display:block"')))).toEqual([]);
    const found = await gate(line(`<span style="display:block">${icon}</span>`));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/ends 21 px inside the right edge 968/);
  });

  it("counts the hit box of a thumbnail as it counts a quiet button's: it stands on the edge, a strip held in from it fails", async () => {
    const mini = `<a class="mini" href="#" style="display:grid;place-items:center;width:44px;height:44px"><span style="display:block;width:20px;height:30px;border:1px solid #000"></span></a>`;
    const strip = (margin: number): string => `<nav style="display:flex;justify-content:flex-end;margin:20px ${margin}px 0 0">${mini}${mini}</nav>`;
    expect(await gate(strip(0))).toEqual([]);
    expect((await gate(strip(20))).join("\n")).toMatch(/ends 20 px inside the right edge 968/);
  });
});

describe("edges gate, empty state in a sheet", () => {
  /** An open dialog 720 px wide (140..860) whose body holds one block: a statement, centred or hung at the left. */
  const dialog = (body: string): string => {
    const panel = `<div class="panel" style="position:absolute;left:140px;top:20px;width:720px;background:#fff"><header style="padding:16px 24px"><h2 style="margin:0">Bild wählen</h2></header><div style="padding:0 24px 24px">${body}</div></div>`;
    const sheet = `<af-dialog open style="display:block"><template shadowrootmode="open">${panel}</template></af-dialog>`;
    const bar = shadow(
      "af-toolbar",
      `<header style="display:flex;justify-content:space-between;padding:0 32px"><af-brand-mark style="display:block;width:24px;height:24px;background:#000"></af-brand-mark><af-icon-button style="display:block;width:24px;height:24px;background:#000"></af-icon-button></header>`,
    );
    const outlet = shadow("af-router-outlet", `<section class="layer" data-state="active" style="padding:0 32px"></section>`);
    return `<!doctype html><html><body style="margin:0;font:16px/20px sans-serif"><artframe-studio-panel><template shadowrootmode="open">${bar}${outlet}${sheet}</template></artframe-studio-panel></body></html>`;
  };
  const statement = (align: string): string => {
    const empty = shadow("af-empty", `<h3 style="margin:0;text-align:center">Noch keine Bilder</h3>`, 'style="display:block;width:300px;margin:0 auto"');
    return shadow("af-picker-upload", `${empty}<p style="margin:12px 0 0;${align}">Oder Bilder hierher ziehen.</p>`, 'style="display:block"');
  };
  const sheetFails = async (body: string): Promise<string[]> => {
    await page.setContent(dialog(body));
    return checkSheet(await page.evaluate(`(${edgesInPage})()`)).filter((f: string) => /stands on neither content edge/.test(f));
  };

  it("lets the centred statement of an empty state stand between the content edges", async () => {
    expect(await sheetFails(statement("text-align:center"))).toEqual([]);
  });

  it("still fails a block of loose words that floats between the content edges", async () => {
    const found = await sheetFails(`<p style="width:300px;margin:0 auto">Noch keine Bilder</p>`);
    expect(found).toHaveLength(1);
  });

  it("still fails an empty state statement that is not centred", async () => {
    const empty = shadow("af-empty", `<h3 style="margin:0">Noch keine Bilder</h3>`, 'style="display:block;width:300px;margin:0 0 0 100px"');
    expect(await sheetFails(shadow("af-picker-upload", empty, 'style="display:block"'))).toHaveLength(1);
  });
});

describe("rhythm gate", () => {
  /** Three sections of one column, each 24 px from its last content to the next divider; the middle one ends in `last`. */
  const column = (last: string, extraBottom = 0): string => {
    const sec = (body: string, bottom = 24): string =>
      `<section class="sec" style="border-top:1px solid #000;padding-top:24px;margin-bottom:${bottom}px;--af-info-gap:24px"><h2 class="section-heading" style="margin:0 0 12px;font:600 20px/28px sans-serif">Titel</h2>${body}</section>`;
    const text = `<p style="margin:0;font:16px/24px sans-serif">Ein Satz.</p>`;
    return `<!doctype html><html><body style="margin:0"><artframe-studio-panel><template shadowrootmode="open"><div class="side" style="width:400px">${sec(text)}${sec(last, 24 + extraBottom)}${sec(text)}</div></template></artframe-studio-panel></body></html>`;
  };
  const found = async (html: string): Promise<string[]> => {
    await page.setContent(html);
    return rhythmFailures(await page.evaluate(`(${rhythmInPage})()`));
  };
  const sentence = `<div style="font:16px/24px sans-serif"><h2 style="display:inline;margin:0;font:inherit">Noch nichts gesendet.</h2></div>`;

  it("measures a headline that runs inline into its sentence by its line, not by the shorter content area", async () => {
    expect(await found(column(sentence))).toEqual([]);
  });

  it("still fails a section whose last content stands 2 px further from the divider", async () => {
    const out = await found(column(sentence, 2));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/last content to divider is 24 px, but .* 26 px/);
  });
});

describe("accessibility lab, target size under a layer", () => {
  const covered = async (over: string): Promise<boolean> => {
    await page.setContent(panelPage(`<button id="day" style="position:absolute;left:100px;top:100px;width:22px;height:38px">Di</button>${over}`));
    return (await page.evaluate(`(${underLayer})(["artframe-studio-panel", "#day"])`)) as boolean;
  };
  const box = "left:90px;top:90px;width:200px;height:30px;background:#fff";

  it("leaves a control under a fixed bar or an open menu unjudged", async () => {
    expect(await covered(`<div style="position:fixed;${box}">Leiste</div>`)).toBe(true);
    expect(await covered(`<div style="position:fixed;${box}"><span style="display:block">Leiste</span></div>`)).toBe(true);
  });

  it("still judges a small control that stands free, or under another part of the page", async () => {
    expect(await covered("")).toBe(false);
    expect(await covered(`<button style="position:absolute;${box}">Nachbar</button>`)).toBe(false);
  });
});

describe("hover gate", () => {
  const fixture = (css: string): string =>
    `<!doctype html><html><body style="margin:0;font:16px/20px sans-serif"><artframe-studio-panel><template shadowrootmode="open"><style>:host{display:block;height:400px} article{position:relative;margin:20px;padding:10px;width:300px;display:block} a{color:#000;text-decoration:none;display:inline-block;transition:none} ${css}</style><article><a href="#x">Büro links</a></article></template></artframe-studio-panel></body></html>`;
  const run = async (html: string): Promise<string[]> => {
    await page.setContent(html);
    return (await hoverRun(page)).fails;
  };

  it("passes over a button the view took away when the mouse went elsewhere, and still names one that stays without a cue", async () => {
    const tile = `<div id="Zweiter" style="position:absolute;top:80px;left:20px;width:200px;height:40px"><button>Zweiter</button></div>`;
    await page.setContent(panelPage(`<button style="position:absolute;top:20px;left:20px">Erster</button>${tile}`, "button{background:none;border:0}"));
    expect(((await hoverRun(page)) as { fails: string[] }).fails.join(" ")).toMatch(/Erster[^]*Zweiter/);
    // like a tile of the grid: its button is built when the mouse comes and taken away when another control has the mouse
    await page.evaluate(() => {
      const root = document.querySelector("artframe-studio-panel")!.shadowRoot!;
      const second = root.querySelector("#Zweiter")!;
      root.querySelector("button")!.addEventListener("pointerenter", () => second.replaceChildren());
      second.addEventListener("pointerenter", () => {
        if (second.firstChild) return;
        const button = document.createElement("button");
        button.textContent = "Zweiter";
        second.append(button);
      });
    });
    const after = ((await hoverRun(page)) as { fails: string[] }).fails.join(" ");
    expect(after).toContain("Erster");
    expect(after).not.toContain("Zweiter");
  });

  it("credits the row's hover layer to a link that has none of its own", async () => {
    expect(await run(fixture("article::before{content:'';position:absolute;inset:0;background:transparent} article:hover::before{background:#ddd}"))).toEqual([]);
  });

  it("hovers an expanded row on its button, not on the detail below it", async () => {
    const row = (css: string): string =>
      `<!doctype html><html><body style="margin:0;font:16px/20px sans-serif"><artframe-studio-panel><template shadowrootmode="open"><style>:host{display:block;height:600px}</style><af-list-item style="display:block;width:400px;margin:20px"><template shadowrootmode="open"><style>button.row{display:block;width:100%;height:40px;border:0;background:transparent;font:inherit;text-align:left} ${css}</style><button class="row">Büro links</button><div class="panel" style="height:300px">Details</div></template></af-list-item></template></artframe-studio-panel></body></html>`;
    await page.setContent(row("button.row:hover{background:#ddd}"));
    expect((await hoverRun(page)).fails).toEqual([]);
    await page.setContent(row(""));
    expect((await hoverRun(page)).fails).toEqual(['artframe-studio-panel af-list-item "af-list-item" shows no hover cue']);
  });

  it("hovers a field on its box: a field whose label alone shows above the fold is left out, a whole field without a cue still fails", async () => {
    const field = (css: string, visible: number): string =>
      `<!doctype html><html><body style="margin:0;font:16px/20px sans-serif"><artframe-studio-panel><template shadowrootmode="open"><style>:host{display:block;height:600px}</style><div style="height:${visible}px;margin:20px;overflow:hidden"><af-field label="Endet am" style="display:block;width:300px"><template shadowrootmode="open"><style>label{display:block}.box{height:40px;border:1px solid #888} ${css}</style><label>Endet am</label><div class="box"><input style="width:100%;height:100%;border:0;padding:0"></div><div style="height:90px">Leer lassen</div></template></af-field></div></template></artframe-studio-panel></body></html>`;
    const hover = ".box:hover{border-color:#222}";
    const missing = ['artframe-studio-panel af-field "Endet am" shows no hover cue'];
    await page.setContent(field(hover, 18));
    expect((await hoverRun(page)).fails).toEqual([]);
    // the helper line is the middle of the host: the mouse still goes to the box
    await page.setContent(field(hover, 200));
    expect(await hoverRun(page)).toEqual({ fails: [], measured: 1 });
    await page.setContent(field("", 200));
    expect((await hoverRun(page)).fails).toEqual(missing);
  });

  it("fails a link with no cue in a row without a layer", async () => {
    expect(await run(fixture(""))).toEqual(['artframe-studio-panel a "Büro links" shows no hover cue']);
  });

  it("reads a hover cue next to a bar that grows by itself as one cue, the bar is no second one", async () => {
    const grow =
      "a{position:relative} a::after{content:'';position:absolute;left:0;bottom:0;width:100%;height:2px;background:#00f;transform-origin:left;animation:grow 400ms linear infinite alternate} @keyframes grow{from{transform:scaleX(0.1)}to{transform:scaleX(1)}}";
    expect(await run(fixture(`${grow} a:hover{text-decoration:underline}`))).toEqual([]);
    expect(await run(fixture(grow))).toEqual(['artframe-studio-panel a "Büro links" shows no hover cue']);
  });

  it("measures a missing cue again on a settled page: a link moved from under the mouse by a late layout shift is no finding, a link with no cue still is", async () => {
    // the first mouse move (the gate parking the mouse) lays the page out again, like a view that renders late on a loaded machine
    const shift = `<script>addEventListener("mousemove", () => { document.querySelector("artframe-studio-panel").shadowRoot.querySelector("article").style.marginTop = "300px"; }, { once: true });</script>`;
    const late = (css: string): string => fixture(css).replace("</body>", `${shift}</body>`);
    expect(await run(late("a:hover{text-decoration:underline}"))).toEqual([]);
    expect(await run(late(""))).toEqual(['artframe-studio-panel a "Büro links" shows no hover cue']);
  });

  it("holds a link with a cue of its own to that cue alone, the row's layer behind it is no second one", async () => {
    const css = "article::before{content:'';position:absolute;inset:0;background:transparent} article:hover::before{background:#ddd} a:hover{text-decoration:underline}";
    expect(await run(fixture(css))).toEqual([]);
  });
});
