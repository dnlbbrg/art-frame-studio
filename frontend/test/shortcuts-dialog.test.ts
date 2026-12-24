// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { AfDialogShortcuts, shortcutGroups } from "../src/components/af-dialog-shortcuts";
import { setLanguage } from "../src/i18n";
import "../src/components/af-dialog-shortcuts";

(HTMLElement.prototype as { animate?: unknown }).animate = undefined;

const made: Element[] = [];
afterEach(() => {
  for (const el of made.splice(0)) el.remove();
  setLanguage("de");
});

async function open(): Promise<AfDialogShortcuts> {
  const el = document.createElement("af-dialog-shortcuts") as AfDialogShortcuts;
  el.os = "pc";
  el.open = true;
  document.body.append(el);
  made.push(el);
  await el.updateComplete;
  return el;
}

describe("shortcuts dialog", () => {
  it("is a framed dialog with its heading", async () => {
    setLanguage("de");
    const el = await open();
    const dialog = el.shadowRoot!.querySelector("af-dialog")!;
    expect(dialog.heading).toBe("Tastenkürzel");
  });

  it("lays out as many columns as it has groups, so a page without keys of its own leaves no gap", async () => {
    const el = await open();
    const columns = (): string => el.shadowRoot!.querySelector<HTMLElement>(".groups")!.style.getPropertyValue("--_groups");
    expect(columns()).toBe("3");
    el.section = "frames";
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll("section").length).toBe(2);
    expect(columns()).toBe("2");
  });

  for (const [lang, groups] of [
    ["de", ["Allgemein", "Bereich wechseln", "Auf der Seite"]],
    ["en", ["General", "Switch section", "On the page"]],
  ] as const) {
    it(`groups every shortcut, each key a cap (${lang})`, async () => {
      setLanguage(lang);
      const el = await open();
      const sections = [...el.shadowRoot!.querySelectorAll("section")];
      expect(sections.map((s) => s.querySelector("h3")?.textContent)).toEqual(groups);
      const rows = [...el.shadowRoot!.querySelectorAll("li")];
      expect(rows.length).toBe(shortcutGroups().flatMap((g) => g.rows).length);
      for (const row of rows) {
        expect(row.querySelector("span")?.textContent?.trim().length).toBeGreaterThan(0);
        expect(row.querySelectorAll("kbd").length).toBeGreaterThan(0);
      }
      // no dash as a range mark in the copy
      expect(el.shadowRoot!.textContent).not.toMatch(/[–—]/);
    });
  }

  it("opens on its title, not on the close button, so no focus ring shows on open", async () => {
    const el = await open();
    expect(el.shadowRoot!.querySelector("af-dialog")!.hasAttribute("focus-title")).toBe(true);
  });

  it("sets the close line in the shared quiet footer style and aligns caps to the first line", async () => {
    const el = await open();
    const foot = el.shadowRoot!.querySelector('[slot="footer"]')!;
    expect(foot.classList.contains("kc-closehint")).toBe(true);
    expect(foot.querySelectorAll("kbd").length).toBe(2);
    const sheet = AfDialogShortcuts.styles.map((x) => ("cssText" in x ? x.cssText : "")).join("\n");
    expect(sheet).toMatch(/\.kc-closehint \{[^}]*font: var\(--af-type-meta\);[^}]*color: var\(--af-text-3\);/);
    expect(sheet).toMatch(/li \{[^}]*align-items: flex-start;/);
  });

  it("names the search by what it does on every page, not the library alone", () => {
    setLanguage("de");
    const search = shortcutGroups()
      .flatMap((g) => g.rows)
      .find((r) => r.keys.includes("/"));
    expect(search?.label).toBe("Suchen");
  });

  it("lists the keys the shell and the pages really take", () => {
    const keys = shortcutGroups().flatMap((g) => g.rows.flatMap((r) => r.keys));
    expect(keys).toEqual(["?", "esc", "U", "1", "2", "3", "4", "5", "/", "E", "F"]);
  });
});

describe("shortcuts dialog: the page group follows the page", () => {
  it("offers Wand bearbeiten and Präsentation only on the wall", () => {
    const keysOf = (section: string): string[] => shortcutGroups(section).flatMap((g) => g.rows.flatMap((r) => r.keys));
    expect(keysOf("wall")).toEqual(expect.arrayContaining(["/", "E", "F"]));
    expect(keysOf("library")).toContain("/");
    expect(keysOf("activity")).toContain("/");
    expect(keysOf("frames")).not.toContain("E");
    expect(keysOf("frames")).not.toContain("F");
  });

  it.each(["frames", "schedules", "settings"])("lists no search on %s, which has none, and no empty group", (section) => {
    const groups = shortcutGroups(section);
    expect(groups.flatMap((g) => g.rows.flatMap((r) => r.keys))).not.toContain("/");
    expect(groups.every((g) => g.rows.length > 0)).toBe(true);
  });

  it("lists neither upload nor wall editing for a person who is not an admin", async () => {
    const keys = shortcutGroups("wall", false).flatMap((g) => g.rows.flatMap((r) => r.keys));
    expect(keys).not.toContain("U");
    expect(keys).not.toContain("E");
    expect(keys).toEqual(expect.arrayContaining(["/", "F"]));
    const el = await open();
    el.isAdmin = false;
    await el.updateComplete;
    expect([...el.shadowRoot!.querySelectorAll("kbd")].map((k) => k.textContent)).not.toContain("U");
  });

  it("renders the group for the section it is given", async () => {
    setLanguage("de");
    const el = await open();
    el.section = "library";
    await el.updateComplete;
    const rows = [...el.shadowRoot!.querySelectorAll("li")].map((li) => li.querySelector("span")?.textContent);
    expect(rows).not.toContain("Wand bearbeiten");
    expect(rows).toContain("Suchen");
  });

  it("names the close key for a person, not for a developer", () => {
    setLanguage("de");
    expect(
      shortcutGroups()
        .flatMap((g) => g.rows)
        .find((r) => r.keys.includes("esc"))?.label,
    ).toBe("Fenster schließen");
  });
});

describe("shortcuts dialog: a wall that does not exist yet", () => {
  it("lists neither wall editing nor presenting", () => {
    const keys = shortcutGroups("wall", true, false, false).flatMap((g) => g.rows.flatMap((r) => r.keys));
    expect(keys).not.toContain("E");
    expect(keys).not.toContain("F");
  });
});
