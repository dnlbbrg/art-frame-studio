// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FitReason, FittingPreview, RotationDraft } from "../src/api/contract";
import { setLanguage } from "../src/i18n";
import type { AfFittingPicks } from "../src/views/fitting/fitting-picks";
import "../src/views/fitting/fitting-picks";
import "../src/views/frames/shows-strings";
import { newRule } from "../src/views/schedules/rule-draft";
import { fire, mount, type Rig, rig, sent, SOFA, text } from "./support/fitting-rig";

const PREVIEW = "artframe_studio/rotation/preview_fitting";
const pick = (image_id: string, kind: FitReason["kind"], value = ""): FittingPreview["picks"][number] => ({ image_id, reason: { kind, value, years: null } });

beforeAll(() => setLanguage("de"));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T15:10:00") });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("af-fitting-picks", () => {
  const draft = (r: Rig): RotationDraft => ({ ...r.store.state.rotations.find((x) => x.order === "fitting")! });
  const preview = async (r: Rig, rotation = draft(r)) => {
    const p = await mount<AfFittingPicks>(r, "af-fitting-picks", { rotation, deviceId: SOFA });
    await vi.waitFor(() => expect(p.root.querySelector('.picks[aria-busy="false"], af-inline-error, :not([slot=skeleton]) > .count:not([role])')).toBeTruthy());
    return p;
  };

  it("shows the picks with the reason below each and counts what fits", async () => {
    const r = await rig("fitting");
    const { root } = await preview(r);
    expect(text(root.querySelector(":not([slot=skeleton]) > .count"))).toMatch(/^\d+ von 20 Bildern passen gerade\.$/);
    const items = [...root.querySelectorAll(":not([slot=skeleton]) > .picks li")];
    expect(items).toHaveLength(6);
    expect(text(items[0]!.querySelector(".why"))).toBe("Heute vor 4 Jahren");
    // a caption stands exactly below the pictures that have a reason
    const kinds = (await r.store.actions.previewFitting(draft(r), SOFA, "")).picks.map((x) => x.reason.kind);
    expect(items.map((i) => !!i.querySelector(".why"))).toEqual(kinds.map((kind) => kind !== "any"));
    expect(items[0]!.querySelector("af-image")!.getAttribute("alt")).toBe(r.store.image("img-0006")!.title);
  });

  it("looks ahead: asks the backend for the chosen moment and changes the heading with the pictures", async () => {
    const r = await rig("fitting");
    const { root } = await preview(r);
    fire(root.querySelector("af-segmented"), "af-change", "midsummer");
    await vi.waitFor(() => expect(text(root.querySelector("legend"))).toBe("Das würde an Mittsommer laufen"));
    expect(sent(r, "preview_fitting").at(-1)).toMatchObject({ at: "2027-06-21T12:00:00", device_id: SOFA });
    expect(text(root.querySelector(":not([slot=skeleton]) > .picks .why"))).toBe("Sommer");
  });

  it("words this evening as today and Christmas Eve as another day", async () => {
    const r = await rig("fitting");
    const { root } = await preview(r);
    const why = (): string => text(root.querySelector(":not([slot=skeleton]) > .picks .why"));
    fire(root.querySelector("af-segmented"), "af-change", "evening");
    await vi.waitFor(() => expect(text(root.querySelector("legend"))).toBe("Das würde heute Abend laufen"));
    expect(why()).toBe("Heute vor 4 Jahren");
    // the count stays with the moment: the evening is not now
    expect(text(root.querySelector(":not([slot=skeleton]) > .count"))).toMatch(/passen dann\.$/);
  });

  it("says today is one of the household's days also for this evening", async () => {
    const r = await rig("fittingDay");
    const { root } = await preview(r);
    fire(root.querySelector("af-segmented"), "af-change", "evening");
    await vi.waitFor(() => expect(text(root.querySelector("legend"))).toBe("Das würde heute Abend laufen"));
    expect(text(root.querySelector(":not([slot=skeleton]) > .count"))).toMatch(/^Heute ist „/);
  });

  it("asks again when the source changes, not when only the interval does", async () => {
    const r = await rig("fitting");
    const { el, root } = await preview(r);
    const before = sent(r, "preview_fitting").length;
    el.rotation = { ...el.rotation, interval_minutes: 15 };
    await el.updateComplete;
    await new Promise((done) => setTimeout(done, 350));
    expect(sent(r, "preview_fitting")).toHaveLength(before);
    el.rotation = { ...el.rotation, source: "library", album_ids: [] };
    await vi.waitFor(() => expect(sent(r, "preview_fitting")).toHaveLength(before + 1));
    expect(root.querySelector(":not([slot=skeleton]) > .picks")).toBeTruthy();
  });

  it("asks again for another slideshow with the same pictures: its round is its own", async () => {
    const r = await rig("fitting");
    const { el } = await preview(r);
    const before = sent(r, "preview_fitting").length;
    el.rotation = { ...el.rotation, id: "own-2" };
    await vi.waitFor(() => expect(sent(r, "preview_fitting")).toHaveLength(before + 1));
    expect(sent(r, "preview_fitting").at(-1)).toMatchObject({ rotation: { id: "own-2" } });
  });

  it("asks again when another frame stands for the preview", async () => {
    const r = await rig("fitting");
    const { el } = await preview(r);
    const before = sent(r, "preview_fitting").length;
    el.deviceId = "AA0000000002";
    await vi.waitFor(() => expect(sent(r, "preview_fitting")).toHaveLength(before + 1));
    expect(sent(r, "preview_fitting").at(-1)).toMatchObject({ device_id: "AA0000000002" });
  });

  it("asks again once the household's days changed", async () => {
    const r = await rig("fitting");
    await preview(r);
    const before = sent(r, "preview_fitting").length;
    await r.store.actions.setOwnDays([]);
    await vi.waitFor(() => expect(sent(r, "preview_fitting").length).toBeGreaterThan(before));
  });

  it("a failed preview says so and can be tried again", async () => {
    const r = await rig("fitting");
    r.fail.add(PREVIEW);
    const { root } = await preview(r);
    expect(root.querySelector("af-inline-error")).toBeTruthy();
    expect(root.querySelector(":not([slot=skeleton]) > .picks")).toBeNull();
    r.fail.clear();
    fire(root.querySelector("af-inline-error"), "af-retry");
    await vi.waitFor(() => expect(root.querySelector(":not([slot=skeleton]) > .picks li .why")).toBeTruthy());
    expect(root.querySelector("af-inline-error")).toBeNull();
  });

  it("on one of the household's days the reason stands once, under the large picture", async () => {
    const { root } = await preview(await rig("fittingDay"));
    expect(text(root.querySelector(":not([slot=skeleton]) > .count"))).toMatch(/^Heute ist „.+“\. Bis Mitternacht/);
    expect(root.querySelectorAll(":not([slot=skeleton]) > .picks li").length).toBeGreaterThan(1);
    expect(root.querySelectorAll(":not([slot=skeleton]) > .picks .why")).toHaveLength(1);
  });

  it("claims no reason when nothing stands out", async () => {
    const { root } = await preview(await rig("fittingNothing"));
    expect(text(root.querySelector(":not([slot=skeleton]) > .count"))).toBe("Gerade sticht kein Bild heraus. Deshalb entscheidet der Zufall.");
    expect(root.querySelectorAll(":not([slot=skeleton]) > .picks li").length).toBeGreaterThan(1);
  });

  it("asks again when a time rule brings another album or the time outside changes", async () => {
    const r = await rig("fitting");
    const { el } = await preview(r);
    const before = sent(r, "preview_fitting").length;
    el.rotation = { ...el.rotation, rules: [{ ...newRule("2026-12-22"), album_id: "album-reisen" }] };
    await vi.waitFor(() => expect(sent(r, "preview_fitting")).toHaveLength(before + 1));
    el.rotation = { ...el.rotation, outside: "source" };
    await vi.waitFor(() => expect(sent(r, "preview_fitting")).toHaveLength(before + 2));
  });

  it("a refused draft is asked again as soon as anything in it is mended", async () => {
    const r = await rig("fitting");
    r.fail.add(PREVIEW);
    const { el, root } = await preview(r);
    const before = sent(r, "preview_fitting").length;
    await new Promise((done) => setTimeout(done, 50));
    expect(sent(r, "preview_fitting")).toHaveLength(before); // never by itself
    r.fail.clear();
    el.rotation = { ...el.rotation, interval_minutes: 60 };
    await vi.waitFor(() => expect(root.querySelector(":not([slot=skeleton]) > .picks li")).toBeTruthy());
    expect(root.querySelector("af-inline-error")).toBeNull();
    expect(sent(r, "preview_fitting")).toHaveLength(before + 1);
  });

  it("without an album it asks nothing and says what is missing", async () => {
    const r = await rig("fitting");
    const { el, root } = await preview(r);
    const before = sent(r, "preview_fitting").length;
    const chosen = el.rotation;
    el.rotation = { ...chosen, album_ids: [], album_id: "" };
    await vi.waitFor(() => expect(text(root.querySelector(":not([slot=skeleton]) > .count"))).toBe("Sobald du ein Album wählst, siehst du hier, welche Bilder zum Tag passen."));
    await new Promise((done) => setTimeout(done, 350));
    expect(sent(r, "preview_fitting")).toHaveLength(before);
    expect(root.querySelector("af-inline-error, :not([slot=skeleton]) > .picks")).toBeNull();
    el.rotation = chosen;
    await vi.waitFor(() => expect(root.querySelector(":not([slot=skeleton]) > .picks li")).toBeTruthy());
  });

  it("claims no reason for a picture that has none, next to one that has", async () => {
    const r = await rig("fitting");
    r.answer.set(PREVIEW, (res) => ({ ...(res as FittingPreview), picks: [pick("img-0006", "season", "winter"), pick("img-0001", "any")] }));
    const { root } = await preview(r);
    expect([...root.querySelectorAll(":not([slot=skeleton]) > .picks li")].map((li) => text(li.querySelector(".why")))).toEqual(["Winter", ""]);
  });

  it("south of the equator midsummer is asked for in December, also when it is tapped before the first answer", async () => {
    const r = await rig("fitting");
    await r.store.fetchImage("img-0006"); // known already: nothing delays showing the first answer
    const seasons: string[] = [];
    const seen: string[] = [];
    const words = (): string => text(r.host.querySelector("af-fitting-picks")?.shadowRoot?.querySelector(":not([slot=skeleton]) > .picks .why"));
    r.answer.set(PREVIEW, (res, { at }) => {
      const season = String(at ?? "2026-12-22").slice(5, 7) === "06" ? "winter" : "summer";
      seasons.push(season);
      seen.push(words()); // what stands there while the next answer is on its way
      return { ...(res as FittingPreview), moment: { ...(res as FittingPreview).moment, season }, picks: [pick("img-0006", "season", season)] };
    });
    const { root } = await mount<AfFittingPicks>(r, "af-fitting-picks", { rotation: draft(r), deviceId: SOFA });
    fire(root.querySelector("af-segmented"), "af-change", "midsummer");
    await vi.waitFor(() => {
      expect(sent(r, "preview_fitting").at(-1)).toMatchObject({ at: "2027-12-21T12:00:00" });
      expect(words()).toBe("Sommer");
    });
    expect(seasons).toContain("winter"); // the first question was about June
    expect(seen).not.toContain("Winter");
  });

  it("looks again when the hour turns while the editor stays open", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: new Date("2026-12-22T16:59:20") });
    const r = await rig("fitting");
    await preview(r);
    const before = sent(r, "preview_fitting").length;
    vi.advanceTimersByTime(30_000); // 16:59:50
    await new Promise((done) => setTimeout(done, 20));
    expect(sent(r, "preview_fitting")).toHaveLength(before);
    vi.advanceTimersByTime(30_000); // 17:00:20, the evening has begun
    await vi.waitFor(() => expect(sent(r, "preview_fitting")).toHaveLength(before + 1));
  });
});
