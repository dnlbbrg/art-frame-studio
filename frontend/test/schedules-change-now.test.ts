// @vitest-environment happy-dom
// "Change now" in the menu of a slideshow row: where it stands, when it is off, and what each answer says.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { LitElement } from "lit";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { RotationFrameResult } from "../src/api/contract";
import type { MenuItem } from "../src/components/af-menu";
import { createMockTransport } from "../src/data/mock";
import { ApiError } from "../src/data/transport";
import { setLanguage } from "../src/i18n";
import { mount, qa, settle, toastTexts } from "./support/schedules-editor-mount";

const CHANGE = "artframe_studio/rotation/change_now";
const NOW = Date.UTC(2026, 11, 10, 12);
/** The rows of the default fixture: the wall's slideshow and one that is off. */
const WALL = 0;
const OFF = 1;

beforeAll(() => {
  (HTMLElement.prototype as { animate?: unknown }).animate = undefined;
});
afterEach(() => {
  setLanguage("de", "24");
  document.body.innerHTML = "";
});

type Menu = HTMLElement & { items: MenuItem[] };
const menu = (view: LitElement, row: number): Menu => qa<Menu>(view, ".row af-menu")[row]!;
const entry = (view: LitElement, row: number): MenuItem | undefined => menu(view, row).items.find((i) => i.id === "change");
const choose = (view: LitElement, row = WALL): void => void menu(view, row).dispatchEvent(new CustomEvent("af-select", { detail: { id: "change" } }));

const sent = (device_id: string): RotationFrameResult => ({ device_id, sent: true, reason: null });
const not = (device_id: string, reason: RotationFrameResult["reason"]): RotationFrameResult => ({ device_id, sent: false, reason });

async function answer(lang: "de" | "en", frames: RotationFrameResult[]): Promise<string> {
  const { view, store } = await mount("default", { lang, answers: { [CHANGE]: { frames } } });
  choose(view);
  await settle(view);
  const names = store.state.frames.map((f) => store.frameName(f.info.device_id));
  // the frames are named as the store names them
  return toastTexts(store).at(-1)!.replaceAll(names[0]!, "A").replaceAll(names[1]!, "B").replaceAll(names[2]!, "C");
}

describe("the menu entry", () => {
  it("stands between Edit and Duplicate", async () => {
    const { view } = await mount("default");
    expect(menu(view, WALL).items.map((i) => i.label)).toEqual(["Bearbeiten", "Jetzt wechseln", "Duplizieren", "Löschen"]);
    expect(entry(view, WALL)).toMatchObject({ icon: "play", disabled: false });
    expect(entry(view, WALL)!.hint).toBeUndefined();
  });

  it.each([
    ["de", "Die Diashow ist aus."],
    ["en", "The slideshow is off."],
  ] as const)("is off with a hint for a slideshow that is off (%s)", async (lang, hint) => {
    const { view } = await mount("default", { lang });
    expect(entry(view, OFF)).toMatchObject({ disabled: true, hint });
  });

  it("is not offered for a still picture", async () => {
    const { view, store } = await mount("default");
    await store.actions.upsertRotation({ ...store.state.rotations[0]!, mode: "static" });
    await settle(view);
    expect(menu(view, WALL).items.map((i) => i.id)).toEqual(["edit", "duplicate", "delete"]);
  });

  it("is nowhere for a reader without admin rights", async () => {
    const { view, store } = await mount("schedulesCoverageNonAdmin");
    expect(store.state.rotations.length).toBeGreaterThan(0);
    expect(qa(view, ".row af-menu")).toHaveLength(0);
  });
});

describe("the call", () => {
  it("asks for the slideshow of the row, once while it runs", async () => {
    let release = (): void => undefined;
    const until = new Promise<void>((resolve) => (release = resolve));
    const { view, sent: calls } = await mount("default", { hold: { type: CHANGE, until } });
    choose(view);
    choose(view);
    await settle(view);
    expect(entry(view, WALL)!.disabled).toBe(true);
    expect(calls.filter((c) => c.type === CHANGE)).toEqual([{ type: CHANGE, payload: { rotation_id: "rot-1" } }]);
    release();
    await settle(view);
    expect(entry(view, WALL)!.disabled).toBe(false);
    choose(view);
    await settle(view);
    expect(calls.filter((c) => c.type === CHANGE)).toHaveLength(2);
  });

  it.each([
    ["de", "Das Bild konnte nicht gewechselt werden. Diese Diashow gibt es nicht mehr."],
    ["en", "The picture could not be changed. This slideshow does not exist any more."],
  ] as const)("says why it was refused and is free again (%s)", async (lang, text) => {
    const refusal = (): ApiError => new ApiError("gone", "service_validation_error", {}, { key: "rotation_not_found" });
    const { view, store } = await mount("default", { lang, fail: [CHANGE], refusal });
    choose(view);
    await settle(view);
    expect(toastTexts(store).at(-1)).toBe(text);
    expect(entry(view, WALL)!.disabled).toBe(false);
  });

  it.each([
    ["de", "Die Diashow ist aus, darum wechselt sie das Bild nicht."],
    ["en", "The slideshow is off, so it does not change the picture."],
  ] as const)("has a sentence for a slideshow that is not running (%s)", async (lang, text) => {
    const refusal = (): ApiError => new ApiError("off", "service_validation_error", {}, { key: "slideshow_not_running" });
    const { view, store } = await mount("default", { lang, fail: [CHANGE], refusal });
    choose(view);
    await settle(view);
    expect(toastTexts(store).at(-1)).toContain(text);
  });
});

const ids = ["AA0000000001", "AA0000000002", "AA0000000003"] as const;
const CASES: [string, RotationFrameResult[], string, string][] = [
  ["one frame", [sent(ids[0])], "Ein neues Bild geht an A.", "A new picture is on its way to A."],
  ["several frames", [sent(ids[0]), sent(ids[1])], "Neue Bilder gehen an 2 Rahmen.", "New pictures are on their way to 2 frames."],
  [
    "partly",
    [sent(ids[0]), not(ids[1], "no_picture"), not(ids[2], "busy")],
    "Ein neues Bild geht an A. Kein neues Bild für B (kein passendes Bild) und C (ein Bild ist noch unterwegs).",
    "A new picture is on its way to A. No new picture for B (no suitable picture) and C (a picture is still on its way).",
  ],
  [
    "none",
    [not(ids[0], "cannot_step"), not(ids[1], "failed")],
    "Kein neues Bild für A (kann nicht weiterschalten) und B (das hat nicht geklappt).",
    "No new picture for A (cannot step on) and B (it did not work).",
  ],
  ["no frame reached", [], "Die Diashow erreicht gerade keinen Rahmen.", "The slideshow reaches no frame right now."],
];

describe("the toast", () => {
  it.each(CASES)("%s, in German", async (_, frames, de) => expect(await answer("de", frames)).toBe(de));
  it.each(CASES)("%s, in English", async (_, frames, __, en) => expect(await answer("en", frames)).toBe(en));
});

describe("the mock", () => {
  const boot = async () => {
    const mock = createMockTransport({ delayScale: 0, now: () => NOW });
    return { mock, data: await mock.call("artframe_studio/bootstrap", {}) };
  };

  it("sends every frame of the wall its own picture", async () => {
    const { mock } = await boot();
    const seen: string[] = [];
    await mock.subscribe((e) => void (e.type === "delivery" || e.type === "frame" ? seen.push(e.type) : null));
    const { frames } = await mock.call(CHANGE, { rotation_id: "rot-1" });
    expect(frames.length).toBeGreaterThan(1);
    expect(frames.every((f) => f.sent && f.reason === null)).toBe(true);
    const { deliveries } = await mock.call("artframe_studio/bootstrap", {});
    const queued = deliveries.filter((d) => d.phase === "queued" && frames.some((f) => f.device_id === d.device_id));
    expect(new Set(queued.map((d) => d.image_id)).size).toBe(frames.length);
    expect(seen).toContain("frame");
  });

  it("never gives two frames the same picture and says so when none is left", async () => {
    const { mock, data } = await boot();
    await mock.call("artframe_studio/album/update", { album_id: data.rotations[0]!.album_id, image_ids: ["img-0010"] });
    const { frames } = await mock.call(CHANGE, { rotation_id: "rot-1" });
    expect(frames.map((f) => f.reason)).toEqual([null, "no_picture"]);
  });

  it("refuses an unknown and a switched off slideshow", async () => {
    const { mock } = await boot();
    await expect(mock.call(CHANGE, { rotation_id: "nope" })).rejects.toMatchObject({ translation: { key: "rotation_not_found" } });
    await expect(mock.call(CHANGE, { rotation_id: "rot-2" })).rejects.toMatchObject({ translation: { key: "slideshow_not_running" } });
  });
});

describe("change now in the guides", () => {
  const paragraphs = (file: string): string => {
    const lines = readFileSync(join(__dirname, "..", "..", file), "utf8").split("\n");
    return lines.filter((l) => /^("Change now"|\*\*Jetzt wechseln\*\*|The interval then|Danach beginnt)/.test(l)).join(" ");
  };

  it.each([
    [
      "docs/guide/slideshows.md",
      ["from an album or the library once it is back online", "pictures on the frame is not sent again", "usual source", "temporary show", "off while the slideshow is off", "keeps one picture"],
    ],
    [
      "docs/guide.de.md",
      [
        "aus einem Album oder der Bibliothek, sobald er wieder online ist",
        "Bildern auf dem Rahmen wird nicht erneut gesendet",
        "übliche Quelle",
        "vorübergehend",
        "Ist die Diashow aus",
        "ein Bild behält",
      ],
    ],
  ])("%s says what happens, offline frames included", (file, facts) => {
    const text = paragraphs(file);
    expect(facts.filter((fact) => !text.includes(fact))).toEqual([]);
  });
});
