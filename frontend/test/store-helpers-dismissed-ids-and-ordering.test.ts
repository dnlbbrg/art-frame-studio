// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeliveryEntry, Place } from "../src/api/contract";
import { DISMISS_MAX, appConnectionPatch, errorReason, loadDismissed, renameIsNoop, saveDismissed, shouldApplyDelivery, sortDeliveries } from "../src/data/store-helpers";
import { ApiError } from "../src/data/transport";

const KEY = "artframe_studio.dismissed";

function entry(over: Partial<DeliveryEntry>): DeliveryEntry {
  return { id: "d", phase: "queued", created_at: "2026-12-16T10:00:00Z", updated_at: "2026-12-16T10:00:00Z", ...over } as DeliveryEntry;
}

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("dismissed ids in local storage", () => {
  it("reads only strings from the stored list, under the documented key", () => {
    localStorage.setItem(KEY, JSON.stringify(["a", 1, null, "b"]));
    expect(loadDismissed()).toEqual(["a", "b"]);
  });

  it("reads an empty list for a stored non-array or broken JSON", () => {
    localStorage.setItem(KEY, JSON.stringify({ a: 1 }));
    expect(loadDismissed()).toEqual([]);
    localStorage.setItem(KEY, "{not json");
    expect(loadDismissed()).toEqual([]);
    localStorage.removeItem(KEY);
    expect(loadDismissed()).toEqual([]);
  });

  it("saves under the key and keeps only the newest ids", () => {
    const ids = Array.from({ length: DISMISS_MAX + 5 }, (_, i) => `id-${i}`);
    saveDismissed(ids);
    expect(JSON.parse(localStorage.getItem(KEY) ?? "null")).toEqual(ids.slice(-DISMISS_MAX));
  });

  it("survives a full storage and a missing storage", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => saveDismissed(["a"])).not.toThrow();
    vi.restoreAllMocks();
    vi.stubGlobal("localStorage", undefined);
    expect(() => saveDismissed(["a"])).not.toThrow();
    expect(loadDismissed()).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe("delivery ordering", () => {
  it("applies an equal-time update of the same phase but not an earlier phase", () => {
    const existing = entry({ phase: "uploading" });
    expect(shouldApplyDelivery(existing, entry({ phase: "uploading" }))).toBe(true);
    expect(shouldApplyDelivery(existing, entry({ phase: "preparing" }))).toBe(false);
    expect(shouldApplyDelivery(existing, entry({ phase: "confirming" }))).toBe(true);
  });

  it("sorts newest first and equal times by id descending", () => {
    const list = [entry({ id: "b" }), entry({ id: "c" }), entry({ id: "a" }), entry({ id: "z", created_at: "2026-12-16T09:00:00Z" })];
    expect(sortDeliveries(list).map((d) => d.id)).toEqual(["c", "b", "a", "z"]);
    expect(sortDeliveries([...list].reverse()).map((d) => d.id)).toEqual(["c", "b", "a", "z"]);
  });
});

describe("small helpers", () => {
  it("treats a rename that differs only in outer whitespace of the stored name as a no-op", () => {
    const place = { name: "  Flur " } as Place;
    expect(renameIsNoop(place, "Flur")).toBe(true);
    expect(renameIsNoop(place, "Küche")).toBe(false);
  });

  it("restores a lost login only when it was lost, and keeps other states", () => {
    expect(appConnectionPatch({ type: "app_auth", failed: false }, "ok")).toEqual({ appAuthFailed: false, appConnection: "ok" });
    expect(appConnectionPatch({ type: "app_auth", failed: false }, "needs_login")).toEqual({ appAuthFailed: false, appConnection: "ok" });
    expect(appConnectionPatch({ type: "app_auth", failed: true }, "ok")).toEqual({ appAuthFailed: true, appConnection: "needs_login" });
  });

  it("asks for the general sentence when an error names no key, and passes placeholders on", () => {
    const translate = vi.fn(() => "translated");
    expect(errorReason(new Error("plain"), translate)).toBe("translated");
    expect(translate).toHaveBeenCalledWith("err.unknown");
    const err = new ApiError("api", "x", {}, { key: "boom", placeholders: { n: "3" } });
    expect(errorReason(err, translate)).toBe("translated");
    expect(translate).toHaveBeenCalledWith("err.boom", { n: "3" });
  });
});
