// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { beforeAll, describe, expect, it } from "vitest";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { setLanguage } from "../src/i18n";
import { holdDate } from "../src/views/schedules/sleep-logic";
import { restWords } from "../src/views/wall/wall-panels";

describe("restWords", () => {
  beforeAll(() => setLanguage("de", "24"));
  const on = new Date(2026, 0, 8);

  it("names an open hold with the schedules page wording", () => {
    expect(restWords({ until: null, hold: "open" })).toBe("Ruhemodus bis zum Aufwecken");
  });

  it("names a hold that ends at a clock time as the wall's rest line, and a hold until a date as the schedules banner does", () => {
    expect(restWords({ until: "18:30", hold: "time" })).toBe("Ruht bis 18:30");
    expect(restWords({ until: null, hold: "date", on })).toBe("Ruhemodus ist an");
  });

  it("names the away hold with its return date", () => {
    expect(restWords({ until: null, hold: "date", on, away: true })).toBe("Abwesend bis Donnerstag, 8. Januar");
  });

  it("reads every hold kind in English", () => {
    setLanguage("en", "24");
    expect(restWords({ until: null, hold: "open" })).toBe("Sleep until woken");
    expect(restWords({ until: "18:30", hold: "time" })).toBe("Rests until 18:30");
    expect(restWords({ until: null, hold: "date", on })).toBe("Sleep is on");
    expect(restWords({ until: null, hold: "date", on, away: true })).toBe("Away until Thursday 8 January");
    setLanguage("de", "24");
  });

  it("keeps the plan wording", () => {
    expect(restWords({ until: "7:00" })).toBe("Ruht bis 7:00");
    expect(restWords({ until: null })).toBe("Ruht den ganzen Tag");
  });

  it("formats the hold date as weekday, day and month", () => {
    expect(holdDate(on)).toBe("Donnerstag, 8. Januar");
  });
});

describe("the panel's next change", () => {
  const nextRow = async (title: string | null): Promise<[string, string]> => {
    const store = new Store();
    await store.start(createMockTransport({ delayScale: 0, fixture: "default" }));
    const frame = store.state.frames[0]!;
    store.applyEvent({ type: "frame", entry: { ...frame, next_change: { at: new Date(store.now() + 60_000).toISOString(), title, rotation_id: "" } } });
    const host = document.createElement("div");
    new ContextProvider(host, { context: storeContext, initialValue: store });
    const panel = document.createElement("af-wall-frame-detail");
    panel.deviceId = frame.info.device_id;
    host.append(panel);
    document.body.append(host);
    await panel.updateComplete;
    const row = [...panel.shadowRoot!.querySelectorAll(".row")].find((r) => r.querySelector("dt")?.textContent?.startsWith("Als Nächstes"))!;
    const out: [string, string] = [row.querySelector("dt")!.textContent!.trim(), row.querySelector("dd")!.textContent!.trim()];
    host.remove();
    return out;
  };

  it("is the value of its row when the slideshow has no name", async () => {
    const [label, value] = await nextRow(null);
    expect(label).toBe("Als Nächstes");
    expect(value).toMatch(/\d:\d\d/);
  });

  it("stands beside the slideshow's name when it has one", async () => {
    const [label, value] = await nextRow("Abends");
    expect(label).toMatch(/^Als Nächstes .*\d:\d\d$/);
    expect(value).toBe("Abends");
  });
});
