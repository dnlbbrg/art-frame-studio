// @vitest-environment happy-dom
// The links of the settings page: storage and about links are rows that say where they go, the frame rows keep their
// battery word with its figure, and the exhausted budget's action reads like every other external link.
import { ContextProvider } from "@lit/context";
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FixtureName } from "../src/data/fixtures";
import { createMockTransport } from "../src/data/mock";
import { sizeContext, type PanelSize } from "../src/data/layout";
import { Store, storeContext } from "../src/data/store";
import { dictionaries, setLanguage, t } from "../src/i18n";
import { helpUrl } from "../src/data/help";
import "../src/views/schedules/settings-view";
import { settingsViewStyles } from "../src/views/schedules/settings-view-styles";
import { settingsViewStylesMore } from "../src/views/schedules/settings-view-styles-more";
import { q, qa, settle } from "./support/schedules-components";

const cssOf = (styles: unknown): string =>
  [styles]
    .flat(Infinity)
    .map((x) => (x as { cssText?: string }).cssText ?? "")
    .join("\n");

const NOW = Date.UTC(2026, 11, 10, 12);

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

async function settings(name: FixtureName, size: PanelSize = "wide") {
  setLanguage("de", "24");
  const store = new Store({ now: () => NOW });
  await store.start(createMockTransport({ delayScale: 0, fixture: name, now: () => NOW }));
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  const view = document.createElement("af-view-settings") as LitElement;
  host.append(view);
  document.body.append(host);
  await settle(view);
  return { view, store };
}

describe("settings storage card: the download links are rows", () => {
  it("renders both guide links as external list rows with the trailing arrow, aimed at their guide topics", async () => {
    const { view } = await settings("default");
    const rows = qa<HTMLElement>(view, ".side .group > af-list-item[external]");
    expect(rows.map((r) => r.getAttribute("href"))).toEqual([helpUrl("help.library.download"), helpUrl("help.library.mediaBrowser")]);
    expect(rows.map((r) => r.textContent?.trim())).toEqual(["Bilder herunterladen", "Bibliothek im Medienbrowser öffnen"]);
    for (const r of rows) {
      expect(r.querySelector('af-icon[slot="trailing"][name="external"]')).not.toBeNull();
      expect(r.getAttribute("label"), "the accessible name says where it goes").toMatch(/öffnet .* in einem neuen Tab$/);
    }
    expect(q(view, ".store-links"), "the floating text link block is gone").toBeNull();
    expect(qa(view, ".side .group af-help[text]"), "no text link left inside the card").toHaveLength(0);
  });

  it("names the actions as actions in both languages", () => {
    expect(dictionaries.de["set.storage.downloadHelp"]).toBe("Bilder herunterladen");
    expect(dictionaries.de["set.storage.mediaHelp"]).toBe("Bibliothek im Medienbrowser öffnen");
    expect(dictionaries.en["set.storage.downloadHelp"]).toBe("Download images");
    expect(dictionaries.en["set.storage.mediaHelp"]).toBe("Open the library in the media browser");
  });
});

describe("settings about list: every link that opens a new tab ends in the external arrow", () => {
  it("gives Fehler melden the arrow and a glyph of its own, keeps the triangle for the limits page", async () => {
    const { view } = await settings("default");
    const items = qa<HTMLAnchorElement>(view, ".links a");
    const row = (label: string): HTMLAnchorElement => items.find((a) => a.textContent?.includes(label))!;
    const names = (a: HTMLAnchorElement): string[] => [...a.querySelectorAll("af-icon")].map((i) => i.getAttribute("name")!);
    expect(names(row("Fehler melden"))).toEqual(["bug", "external"]);
    expect(row("Fehler melden").getAttribute("target")).toBe("_blank");
    expect(names(row("Was Art Frame Studio nicht kann"))).toEqual(["alert", "external"]);
    // the two rows that stay inside Home Assistant have no marker
    for (const label of ["Integrationsoptionen öffnen", "Diagnosedaten herunterladen"]) {
      expect(row(label).getAttribute("target")).toBeNull();
      expect(names(row(label))).not.toContain("external");
    }
    const external = items.filter((a) => a.getAttribute("target") === "_blank");
    expect(external.length).toBeGreaterThanOrEqual(5);
    for (const a of external) expect(names(a).at(-1), a.textContent ?? "").toBe("external");
  });
});

describe("settings frame rows: facts and last answer never break inside a fact", () => {
  it.each(["de", "en"] as const)("%s: the battery word stays with its figure", (lang) => {
    setLanguage(lang, "24");
    expect(t("frame.battery", { percent: "52%" })).toMatch(/^[A-Za-z]+\u00a052%$/);
    expect(t("frame.battery", { percent: "52%" })).not.toMatch(/ /);
  });

  it("puts the last answer on its own meta line under the facts, not in a trailing column, at every width", async () => {
    for (const size of ["wide", "narrow"] as const) {
      const { view } = await settings("default", size);
      const rows = qa<HTMLElement>(view, ".frame-row");
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) {
        const meta = r.querySelector("[slot='meta']")!;
        expect([...meta.children].map((c) => c.className)).toEqual(["facts", "seen"]);
        expect(r.querySelector("[slot='trailing'].seen"), "no second trailing slot beside the chevron").toBeNull();
        expect(r.querySelectorAll("[slot='trailing']")).toHaveLength(1);
      }
      document.body.innerHTML = "";
    }
  });
});

describe("settings exhausted budget: the action reads like the other external links", () => {
  it("has the arrow after the label", async () => {
    for (const size of ["wide", "narrow"] as const) {
      const { view } = await settings("budget100", size);
      const button = q<HTMLElement>(view, "af-empty[tier='section'] af-button")!;
      expect(button.getAttribute("trailing-icon")).toBe("external");
      expect(button.hasAttribute("icon")).toBe(false);
      document.body.innerHTML = "";
    }
  });

  it("spaces the sentence by the section flow, not by a padding of its own", () => {
    expect(cssOf(settingsViewStylesMore)).toMatch(/\.budget af-empty\[tier="section"\] \{[^}]*padding-block: 0[^}]*margin-bottom: var\(--af-info-flow\)/);
  });
});

describe("connection details on a narrow screen", () => {
  it("lets a long value wrap under its label instead of running out of the card", () => {
    const css = cssOf(settingsViewStyles);
    expect(css).toMatch(/\.fact \{[^}]*flex-wrap: wrap/);
    expect(css).toMatch(/\n\s*\.fact \.r \{[^}]*flex: 0 1 auto;[^}]*min-width: 0;/);
    expect(css.lastIndexOf("flex: 0 1 auto")).toBeGreaterThan(css.indexOf(".rowx .r,"));
  });

  it.each(["appauth", "default", "lost"] as const)("%s: the help mark is a column beside the value, never a word that can wrap away from it", async (name) => {
    const { view } = await settings(name, "narrow");
    q<HTMLElement>(view, "af-list-item[expandable]")!.setAttribute("open", "");
    await settle(view);
    const mark = q<HTMLElement>(view, ".fact .r > af-help")!;
    const value = mark.parentElement!;
    const loose = [...value.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent !== "");
    expect(loose, "no text or space of its own beside the mark").toEqual([]);
    expect(mark.previousElementSibling?.tagName).toBe("SPAN");
    expect(cssOf(settingsViewStyles)).toMatch(/\n\s*\.fact \.r \{[^}]*display: flex;/);
  });
});
