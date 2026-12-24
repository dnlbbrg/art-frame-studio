// @vitest-environment happy-dom
// Unnamed library and frame slideshows are called by their source on the frame page and in the sleep times too.
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../src/i18n";
import { NO_NAMES } from "../src/views/frames/shows-when";
import { stateLines } from "../src/views/frames/shows-wait";
import { mount, qa, settle } from "./support/schedules-sleep-mount";
import { rig } from "./support/shows-rig";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("an unnamed library slideshow", () => {
  it("is named in the state lines of a frame with several slideshows", async () => {
    setLanguage("de", "24");
    const { store } = await rig("sourceLibrary");
    const own = { ...store.state.rotations.find((r) => r.id === "own-1")!, name: "" };
    const lines = stateLines({
      shows: { kind: "several", rotations: [own, { ...own, id: "own-2", source: "frame" }] },
      deviceId: own.target_id,
      ctx: { store, now: new Date(Date.UTC(2026, 11, 10, 12)), names: NO_NAMES },
      albums: store.state.albums,
      sleep: undefined,
      nextAt: null,
    });
    expect(lines.map((l) => l.split(":")[0])).toEqual(["Ganze Bibliothek", "Bilder auf dem Rahmen"]);
  });

  it("is named by the plan that was taken over from its sleep times", async () => {
    const { section, store } = await mount("sourceLibrary");
    await store.actions.upsertSleepPlan({
      id: "",
      name: "",
      origin_rotation_id: "own-1",
      target_type: "home",
      target_id: null,
      windows: [{ days: [0], start: "22:00", end: "07:00" }],
      enabled: true,
    });
    await settle(section);
    const names = qa(section, "af-sleep-plan-row").map((r) => r.getAttribute("name"));
    expect(names.join("|")).toContain("Ganze Bibliothek");
  });
});
