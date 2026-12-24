// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { text, view } from "./helpers/onboarding-rig";

describe("first run: one look with the rest of the panel", () => {
  const css = (): string =>
    (customElements.get("af-view-onboarding") as unknown as { styles: { cssText: string }[] }).styles
      .map((x) => x.cssText)
      .join("")
      .replace(/\/\*[\s\S]*?\*\//g, "");

  it("reaches the content area's bottom edge, so the footer sits at one height in every chapter", () => {
    expect(css()).toMatch(/\.wrap\s*{[^}]*min-height:\s*var\(--_fill[^}]*margin-bottom:\s*calc\(-1 \* var\(--_end\)\)/);
  });

  it("keeps the quiet edge buttons' box on the gutter (never hanging out), only the register's first mark hangs", () => {
    const c = css();
    // owner 2026-12-14: a quiet button's hover surface never sticks out past the text column
    expect(c).not.toMatch(/af-button[^{]*\[variant="quiet"\][^{]*{[^}]*margin-inline-(start|end):\s*calc\(-1/);
    expect(c).toMatch(/\.head \.register\s*{\s*margin-inline-start:\s*calc\(-1 \* var\(--af-space-2\)\)/);
  });

  it("draws the four part rule only on narrow, where the step line replaces the register", () => {
    const c = css();
    expect(c).toMatch(/\.rule\s*{[^}]*display:\s*none/);
    expect(c).toMatch(/:host\(\[narrow\]\) \.rule\s*{\s*display:\s*grid/);
  });

  it("says a chapter's status with af-notice and keeps no local note or help styles", async () => {
    expect(css()).not.toMatch(/\.note \.swatch|\.help:hover|\.note\.red/);
    const el = await view("firstrun", "automation");
    expect(el.shadowRoot?.querySelector("p > af-help[text]")).not.toBeNull();
    expect(el.shadowRoot?.querySelector("p.note, span.swatch")).toBeNull();
  });
});

describe("first run: chapters 3 and 4 read right", () => {
  it("fills whole rows in the image picker at three and six columns, the upload tile as high as a square", async () => {
    const el = await view("firstrun", "image");
    for (let i = 0; i < 20 && !el.shadowRoot!.querySelector(".tiles af-thumb[radio]"); i += 1) {
      await new Promise((r) => setTimeout(r, 10));
      await el.updateComplete;
    }
    const items = [...el.shadowRoot!.querySelectorAll(".tiles > li")];
    const cells = items.reduce((n, li) => n + (li.classList.contains("up") ? 2 : 1), 0);
    expect(items.length).toBeGreaterThan(6);
    expect(cells % 6).toBe(0);
    const css = (el.constructor as unknown as { styles: { cssText: string }[] }).styles.map((x) => x.cssText).join("");
    expect(css).toMatch(/\.upload-face \{[^}]*min-height: max\(var\(--af-thumb-lg\), \(100cqi - var\(--_gap\)\) \/ 2\)/);
  });

  it("tells about schedules, not images, when the schedule chapter is skipped", async () => {
    const el = await view("obNoAlbums", "automation");
    const note = el.shadowRoot!.querySelector(".foot .skip-note")?.textContent ?? "";
    expect(note).toContain("Diashows legst du jederzeit unter Diashows an");
    expect(note).not.toContain("Bilder sendest du");
  });

  it("introduces the automation examples without naming one that is not shown", async () => {
    const el = await view("firstrun", "automation");
    expect(text(el)).toContain("Kopiere eines in eine Automation von Home Assistant");
    expect(text(el)).not.toContain("Rec-Schild");
  });
});
