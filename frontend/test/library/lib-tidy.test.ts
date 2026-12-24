// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { TidyStatus } from "../../src/api/contract";
import { setLanguage } from "../../src/i18n";
import { deepActiveElement } from "../../src/styles/focus";
import { mountLibrary, settle, toasts, type Rig } from "../support/library-rig";
import "../../src/views/library/strings";
import { PanelError } from "../../src/data/transport";

beforeAll(async () => {
  setLanguage("de");
  await import("../../src/views/library/library-view");
});
afterEach(() => document.body.replaceChildren());

const notices = (rig: Rig): HTMLElement => rig.view.shadowRoot!.querySelector("lib-tidy-notices") as HTMLElement;
const noticeRow = (rig: Rig): HTMLElement | null => notices(rig).shadowRoot!.querySelector("af-notice[data-notice=tidy]");
const layer = (rig: Rig): HTMLElement => notices(rig).shadowRoot!.querySelector("lib-tidy-layer") as HTMLElement;
const sheet = (rig: Rig): ParentNode => layer(rig).shadowRoot!;
const button = (root: ParentNode, action: string): HTMLElement | null => root.querySelector(`af-button[data-action=${action}]`);
const status = (rig: Rig): TidyStatus => rig.store.state.tidy!;

/** Wait for a condition the mock's ticking run reaches. */
async function until(rig: Rig, ok: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400 && !ok(); i += 1) await settle(rig.view, 1);
  expect(ok(), what).toBe(true);
}

async function openPreview(rig: Rig): Promise<void> {
  button(notices(rig).shadowRoot!, "preview")!.click();
  await until(rig, () => status(rig).state === "checked", "the check finishes");
  await settle(rig.view, 2);
}

describe("the tidy notice", () => {
  it("offers the tidy above the grid of all pictures with one help mark and a preview action", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    const row = noticeRow(rig)!;
    expect(row.getAttribute("text")).toBe("Die Bibliothek lässt sich aufräumen.");
    expect(row.getAttribute("tone")).toBe("neutral");
    expect(row.getAttribute("help")).toBe("help.library.tidy");
    expect(button(row, "preview")!.textContent).toBe("Vorschau ansehen");
  });

  it.each([
    ["an album", "/library/album/album-natur"],
    ["the trash", "/library/trash"],
    ["the frame pictures", "/library/imports"],
  ])("is not offered in %s", async (_name, path) => {
    const rig = await mountLibrary(path, { fixture: "tidyFresh" });
    expect(noticeRow(rig)).toBeNull();
  });

  it("is not shown to a member, nor when the library is tidy", async () => {
    expect(noticeRow(await mountLibrary("/library", { fixture: "tidyFresh", admin: false }))).toBeNull();
    expect(noticeRow(await mountLibrary("/library", { fixture: "tidyClean" }))).toBeNull();
  });

  it("names a run that stopped and opens the reason in the sheet, where retrying applies the plan again", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFailed" });
    const row = noticeRow(rig)!;
    expect([row.getAttribute("tone"), row.getAttribute("text")]).toEqual(["danger", "Das Aufräumen ist stehen geblieben."]);
    button(row, "show")!.click();
    await settle(rig.view, 2);
    const error = sheet(rig).querySelector("af-inline-error")!;
    expect(error.getAttribute("message")).toBe("Auf dem Server ist nicht genug Platz frei. Schaffe Platz und versuche es erneut.");
    error.dispatchEvent(new CustomEvent("af-retry", { bubbles: true }));
    await until(rig, () => status(rig).state === "running", "the plan is applied again");
  });
});

describe("the tidy sheet", () => {
  it("checks at once on opening, shows the progress, then the four sections of the preview", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    button(notices(rig).shadowRoot!, "preview")!.click();
    await until(rig, () => status(rig).state === "checking" && status(rig).done > 0, "the check runs");
    const bar = sheet(rig).querySelector("af-progress-line") as unknown as { value: number; text: string };
    expect(bar.value).toBeGreaterThan(0);
    expect(bar.text).toMatch(/^Prüft Bilder: \d+ von \d+$/);
    expect(sheet(rig).querySelector(".lead")!.textContent).toBe("Noch wird nichts verändert. Danach siehst du, was sich ändern würde.");
    expect(button(sheet(rig), "cancel")).not.toBeNull();
    await until(rig, () => status(rig).state === "checked", "the check finishes");
    await settle(rig.view, 2);
    const root = sheet(rig);
    expect([...root.querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Speicherplatz", "Titel", "Doppelte Bilder", "Was mitgeht"]);
    expect(root.querySelectorAll(".titles li")).toHaveLength(5);
    expect(root.querySelectorAll(".titles li af-icon[name=next]")).toHaveLength(5);
    expect(root.querySelectorAll("[role=group]")).toHaveLength(3);
    expect(button(root, "apply")!.textContent).toBe("Aufräumen");
    expect(root.querySelector("[data-section=groups] p")!.textContent).toBe("3 Bilder kommen mehrfach vor. Von jedem bleibt die beste Fassung, 4 Kopien kommen in den Papierkorb.");
  });

  it("holds versions of one picture in each group, never different pictures", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    await openPreview(rig);
    const groups = status(rig).plan!.groups;
    expect(groups).toHaveLength(3);
    for (const group of groups) {
      expect(group.others.length).toBeGreaterThan(0);
      for (const other of group.others) {
        expect(other.thumb_url, `${other.id} against ${group.keeper.id}`).toBe(group.keeper.thumb_url);
        expect(other.id).not.toBe(group.keeper.id);
        expect(other.width * other.height).toBeLessThan(group.keeper.width * group.keeper.height);
      }
    }
  });

  it("marks the keeper of each group and sends the others to the trash by name", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    await openPreview(rig);
    const first = sheet(rig).querySelector("[role=group]")!;
    expect([...first.querySelectorAll("af-chip")].map((c) => c.textContent)).toEqual(["Bleibt", "In den Papierkorb", "In den Papierkorb"]);
  });

  it("offers keeping a group apart as a link, so its label stands on the text edge instead of behind button padding", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    await openPreview(rig);
    expect(button(sheet(rig), "keep-apart")!.getAttribute("variant")).toBe("link");
  });

  it("keeps a group apart: it leaves the preview after the answer", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    await openPreview(rig);
    const calls: string[][] = [];
    const actions = rig.store.actions;
    const keepApart = actions.keepApart;
    actions.keepApart = (a, b) => (calls.push([a, b]), keepApart(a, b));
    button(sheet(rig), "keep-apart")!.click();
    await until(rig, () => sheet(rig).querySelectorAll("[role=group]").length === 2, "one group left");
    expect(calls).toHaveLength(2);
    expect(calls[0]![0]).toBe(calls[1]![0]);
  });

  it("runs, pauses, continues and reports what it did; Fertig marks the run seen and the notice goes", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    await openPreview(rig);
    button(sheet(rig), "apply")!.click();
    await until(rig, () => status(rig).state === "running", "the run starts");
    await settle(rig.view, 2);
    expect(sheet(rig).querySelector(".lead")!.textContent).toBe("Du kannst das Fenster schließen. Das Aufräumen läuft in Home Assistant weiter.");
    expect(noticeRow(rig)!.getAttribute("text")).toBe("Die Bibliothek wird aufgeräumt.");
    button(sheet(rig), "stop")!.click();
    await until(rig, () => status(rig).state === "paused", "the run pauses");
    await settle(rig.view, 2);
    expect(sheet(rig).textContent).toContain("Angehalten nach");
    expect(noticeRow(rig)!.getAttribute("tone")).toBe("warning");
    button(sheet(rig), "resume")!.click();
    await until(rig, () => status(rig).state === "done", "the run finishes");
    await settle(rig.view, 2);
    const text = sheet(rig).textContent!;
    expect(text).toContain("Aufgeräumt.");
    // the heading and its lines are one section, at the rhythm of the preview's sections, with no hole between them
    const done = sheet(rig).querySelectorAll("af-sheet .body > section.section");
    expect(done).toHaveLength(1);
    expect(done[0]!.querySelector("h3")!.textContent).toBe("Aufgeräumt.");
    expect(done[0]!.querySelectorAll("p").length).toBeGreaterThan(2);
    expect(sheet(rig).querySelector(".done-lines")).toBeNull();
    expect(text).toContain("34 Fotos kleiner gespeichert");
    expect(text).toContain("31 Titel gesetzt");
    expect(text).toContain("4 doppelte Bilder im Papierkorb");
    expect(noticeRow(rig)!.getAttribute("tone")).toBe("ok");
    button(sheet(rig), "done")!.click();
    await settle(rig.view, 4);
    expect(noticeRow(rig)).toBeNull();
    const saved = await rig.store.actions.tidySeen();
    expect(saved).toBe(status(rig).finished_at);
  });

  it("dismissing the done notice saves the run as seen for this user", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    await openPreview(rig);
    button(sheet(rig), "apply")!.click();
    await until(rig, () => status(rig).state === "done", "the run finishes");
    await settle(rig.view, 2);
    button(noticeRow(rig)!, "dismiss")!.click();
    await settle(rig.view, 3);
    expect(noticeRow(rig)).toBeNull();
    expect(await rig.store.actions.tidySeen()).toBe(status(rig).finished_at);
  });

  it("continues a paused run from the notice's own action", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    await openPreview(rig);
    button(sheet(rig), "apply")!.click();
    await until(rig, () => status(rig).state === "running", "the run starts");
    button(sheet(rig), "stop")!.click();
    await until(rig, () => status(rig).state === "paused", "the run pauses");
    await settle(rig.view, 2);
    expect(button(noticeRow(rig)!, "resume")!.textContent).toBe("Fortsetzen");
    button(noticeRow(rig)!, "resume")!.click();
    await until(rig, () => status(rig).state === "running" || status(rig).state === "done", "the run goes on");
  });

  it("cancelling the check stops it and closes the sheet", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    button(notices(rig).shadowRoot!, "preview")!.click();
    await until(rig, () => status(rig).state === "checking", "the check runs");
    button(sheet(rig), "cancel")!.click();
    await until(rig, () => status(rig).state === "idle", "the check is stopped");
    await settle(rig.view, 2);
    expect(layer(rig).hasAttribute("open")).toBe(false);
  });

  it("says in a toast when a command fails and keeps its state", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    rig.store.actions.tidy = async () => {
      throw new PanelError("Keine Verbindung", "x");
    };
    button(notices(rig).shadowRoot!, "preview")!.click();
    await settle(rig.view, 3);
    expect(toasts(rig.store).at(-1)).toBe("Das hat nicht geklappt: Keine Verbindung");
    expect(rig.store.state.toasts.at(-1)!.tone).toBe("red");
  });
});

/** Where the focus is; happy-dom throws when it reads the active element behind a focused slotted button, which counts as "not on the heading". */
function focused(): Element | null {
  try {
    return deepActiveElement();
  } catch {
    return null;
  }
}
const heard = (rig: Rig): string => sheet(rig).querySelector("[role=status]")!.textContent!;
/** Put the store into a tidy state the mock would only reach after seconds. */
async function setTidy(rig: Rig, over: Partial<TidyStatus>): Promise<void> {
  (rig.store as unknown as { set(p: object): void }).set({ tidy: { ...status(rig), ...over } });
  await settle(rig.view, 2);
}

describe("the tidy sheet after a run that left pictures held", () => {
  it("starts a new check from the pending notice and offers Aufräumen for those pictures", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyHeld" });
    expect(noticeRow(rig)!.getAttribute("tone")).toBe("ok");
    button(noticeRow(rig)!, "dismiss")!.click();
    await settle(rig.view, 3);
    const row = noticeRow(rig)!;
    expect([row.getAttribute("text"), button(row, "preview")!.textContent]).toEqual(["2 Bilder sind noch nicht aufgeräumt.", "Vorschau ansehen"]);
    button(row, "preview")!.click();
    await until(rig, () => status(rig).state === "checking", "a check starts");
    expect(sheet(rig).textContent).not.toContain("Aufgeräumt.");
    await until(rig, () => status(rig).state === "checked", "the check finishes");
    await settle(rig.view, 2);
    expect(button(sheet(rig), "apply")!.textContent).toBe("Aufräumen");
  });
});

describe("the preview row while the sheet is open", () => {
  it("stays in the page but out of sight, so its action is still there to take the focus back", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    const opener = button(notices(rig).shadowRoot!, "preview")!;
    opener.click();
    await until(rig, () => status(rig).state === "checked", "the check finishes");
    await settle(rig.view, 2);
    const row = noticeRow(rig)!;
    expect(row.isConnected).toBe(true);
    expect(row.classList.contains("covered")).toBe(true);
    expect(opener.isConnected).toBe(true);
    button(sheet(rig), "cancel")!.click();
    await settle(rig.view, 3);
    expect(noticeRow(rig)!.classList.contains("covered")).toBe(false);
    expect(button(noticeRow(rig)!, "show")).toBe(opener);
  });
});

describe("the tidy sheet for a screen", () => {
  it("starts on its heading, also when it opens on a preview whose first control is a button", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    const heading = (): Element => layer(rig).shadowRoot!.querySelector("af-sheet")!.shadowRoot!.querySelector("h2")!;
    await openPreview(rig);
    button(sheet(rig), "cancel")!.click();
    await settle(rig.view, 4);
    expect(layer(rig).hasAttribute("open")).toBe(false);
    button(noticeRow(rig)!, "show")!.click();
    await settle(rig.view, 4);
    expect(sheet(rig).querySelector("[data-action=keep-apart]")).not.toBeNull();
    expect(focused()).toBe(heading());
    expect(heading().textContent).toContain("Bibliothek aufräumen");
  });

  it("announces the phase and every full quarter of it, never every tick", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    const said: string[] = [];
    for (let done = 0; done <= 128; done += 1) {
      await setTidy(rig, { state: "running", phase: "pixels", done, total: 128 });
      if (said.at(-1) !== heard(rig)) said.push(heard(rig));
    }
    expect(said).toEqual([0, 32, 64, 96, 128].map((n) => `Speichert Fotos kleiner: ${n} von 128`));
    await setTidy(rig, { state: "running", phase: "titles", done: 1, total: 128 });
    expect(heard(rig)).toBe("Setzt Titel: 1 von 128");
  });

  it("is a bottom sheet of full height on a phone and takes no fixed height on a wide panel", async () => {
    const narrow = await mountLibrary("/library", { fixture: "tidyFresh", size: "narrow" });
    expect(layer(narrow).shadowRoot!.querySelector("af-sheet")!.getAttribute("detent")).toBe("full");
    document.body.replaceChildren();
    const wide = await mountLibrary("/library", { fixture: "tidyFresh", size: "wide" });
    expect(layer(wide).shadowRoot!.querySelector("af-sheet")!.getAttribute("detent")).toBe("");
  });

  it("says a checked library has nothing to change and offers only Schließen", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    button(notices(rig).shadowRoot!, "preview")!.click();
    await until(rig, () => status(rig).state === "checked", "the check finishes");
    const plan = status(rig).plan!;
    await setTidy(rig, { state: "checked", plan: { ...plan, summary: { ...plan.summary, smaller: 0, titled: 0, groups: 0, merged: 0 }, titles: [], groups: [] } });
    const root = sheet(rig);
    expect(root.querySelector(".plain")!.textContent).toBe("Die Bibliothek ist schon aufgeräumt.");
    expect(root.querySelectorAll("h3")).toHaveLength(0);
    expect([...root.querySelectorAll("af-button[slot=footer]")].map((b) => b.getAttribute("data-action"))).toEqual(["close"]);
  });
});

describe("the pictures of a group in the preview", () => {
  it("are no controls: no tab stop, no button role, a click does nothing", async () => {
    const rig = await mountLibrary("/library", { fixture: "tidyFresh" });
    await openPreview(rig);
    const tiles = [...sheet(rig).querySelectorAll<HTMLElement>("af-thumb")];
    expect(tiles.length).toBeGreaterThan(1);
    let activated = 0;
    sheet(rig).addEventListener("af-activate", () => (activated += 1));
    tiles[0]!.click();
    expect([activated, ...new Set(tiles.map((tile) => `${tile.getAttribute("role")} ${tile.hasAttribute("tabindex")}`))]).toEqual([0, "null false"]);
  });
});
