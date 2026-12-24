import { describe, expect, it } from "vitest";
import { classify, layerKey, navCurrent, parseRoute } from "../src/nav";

const r = (path: string) => parseRoute(path);

describe("active navigation item", () => {
  // derived from the route only: every route, deep links and sub pages included (LIVE7, OWN5)
  it.each([
    ["/wall", "wall"],
    ["/wall/kitchen", "wall"],
    ["/frames", "frames"],
    ["/frames/abc123", "frames"],
    ["/library", "library"],
    ["/library/image/42", "library"],
    ["/schedules", "schedules"],
    ["/activity", "activity"],
    ["/activity?frame=abc", "activity"],
    ["/settings", ""],
    // the first run belongs to the wall: the bar marks Wand while it runs
    ["/onboarding", "wall"],
    ["/kit", ""],
  ])("%s marks %s", (path, item) => {
    expect(navCurrent(r(path))).toBe(item);
  });

  it("never marks the wall on the activity page", () => {
    expect(navCurrent(r("/activity"))).not.toBe("wall");
  });
});

describe("navigation direction", () => {
  it("keeps one layer for routes inside the same view", () => {
    expect(layerKey(r("/wall/kitchen"))).toBe(layerKey(r("/wall/hall")));
    expect(layerKey(r("/library/image/1"))).toBe(layerKey(r("/library")));
    expect(layerKey(r("/frames/a"))).not.toBe(layerKey(r("/frames")));
    expect(classify({ from: r("/wall/kitchen"), to: r("/wall/hall") })).toBe("none");
    expect(classify({ from: null, to: r("/wall") })).toBe("none");
  });

  it("uses the history order between sections when it is known", () => {
    expect(classify({ from: r("/activity"), to: r("/wall"), fromSeq: 3, toSeq: 4 })).toBe("forward");
    expect(classify({ from: r("/wall"), to: r("/activity"), fromSeq: 4, toSeq: 3 })).toBe("back");
  });

  it("falls back to the navigation order without history", () => {
    expect(classify({ from: r("/wall"), to: r("/library") })).toBe("forward");
    expect(classify({ from: r("/library"), to: r("/wall") })).toBe("back");
    expect(classify({ from: r("/schedules"), to: r("/settings") })).toBe("forward");
  });

  it("pushes into a frame detail and pops out of it, by link or by history", () => {
    expect(classify({ from: r("/frames"), to: r("/frames/a") })).toBe("push");
    expect(classify({ from: r("/frames/a"), to: r("/frames") })).toBe("pop");
    // a link up to the list gets a new, higher history number and is still a pop
    expect(classify({ from: r("/frames/a"), to: r("/frames"), fromSeq: 5, toSeq: 6 })).toBe("pop");
    // another frame from the detail's switcher changes in place: no page change
    expect(classify({ from: r("/frames/a"), to: r("/frames/b"), fromSeq: 5, toSeq: 4 })).toBe("none");
    expect(classify({ from: r("/frames/a"), to: r("/frames/b") })).toBe("none");
  });
});

describe("a damaged address", () => {
  it.each(["%", "%FF", "%E0"])("keeps the segment %s as typed instead of throwing", (bad) => {
    expect(r(`/frames/${bad}`)).toMatchObject({ section: "frames", params: [bad] });
    expect(r(`/activity/${bad}`).params).toEqual([bad]);
    expect(r(`/library/image/${bad}`).params).toEqual(["image", bad]);
  });
});
