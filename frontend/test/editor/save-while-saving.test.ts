// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../src/data/transport";
import "../../src/editor/strings";
import { defaultRecipe, type RecipeV2 } from "../../src/editor/recipe";
import { deferred, mountRig, pressDialog, settle, stubStudioEnvironment } from "../support/editor-rig";

beforeEach(stubStudioEnvironment);
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

/** An editor whose saves answer when the test says; ticked frame P so the send button works. */
async function slowRig() {
  const pending: ReturnType<typeof deferred<number>>[] = [];
  const bases: (number | null)[] = [];
  const rig = await mountRig({
    forIds: ["P"],
    save: (_v2: RecipeV2, base: number | null) => {
      bases.push(base);
      const d = deferred<number>();
      pending.push(d);
      return d.promise;
    },
  });
  rig.d.S.seenProof = true;
  rig.d.setTone("exposure", 20);
  return { ...rig, pending, bases };
}
const sendButton = (root: ShadowRoot): HTMLElement => root.querySelector("#btnSend")!;

describe("a save that is still running", () => {
  it("lets Senden wait for it and then send", async () => {
    const r = await slowRig();
    r.$("#btnSave").click();
    expect(r.pending).toHaveLength(1);
    sendButton(r.root).dispatchEvent(new CustomEvent("af-send"));
    await settle();
    expect(r.sends).toEqual([]);
    r.pending[0]!.resolve(1);
    await settle();
    expect(r.pending).toHaveLength(1);
    expect(r.sends).toEqual([["P"]]);
    expect(r.d.S.save).toBe("saved");
  });

  it("does not ask to discard when the running save stores everything", async () => {
    const r = await slowRig();
    r.$("#btnSave").click();
    const leave = r.api.requestLeave();
    await settle();
    r.pending[0]!.resolve(1);
    await expect(leave).resolves.toBe(true);
    expect(r.root.querySelector("af-dialog")).toBeNull();
  });

  it("asks once and saves again when the user kept editing meanwhile", async () => {
    const r = await slowRig();
    r.$("#btnSave").click();
    r.d.setTone("contrast", 10);
    const leave = r.api.requestLeave();
    r.pending[0]!.resolve(1);
    await settle();
    expect(r.root.querySelector("af-dialog")).not.toBeNull();
    pressDialog(r.root, "Speichern");
    await settle();
    expect(r.pending).toHaveLength(2);
    r.pending[1]!.resolve(2);
    await expect(leave).resolves.toBe(true);
    expect(r.d.S.save).toBe("saved");
  });

  it("answers a conflict with Meine speichern without waiting for itself", async () => {
    const r = await slowRig();
    r.$("#btnSave").click();
    r.pending[0]!.reject(Object.assign(new Error("conflict"), { code: "edit_conflict" }));
    await settle();
    expect(r.root.querySelector("af-dialog")).not.toBeNull();
    pressDialog(r.root, "Meine speichern");
    await settle();
    expect(r.pending).toHaveLength(2);
    expect(r.bases[1]).toBeNull();
    r.pending[1]!.resolve(5);
    await settle();
    expect(r.d.S.save).toBe("saved");
    expect(r.d.S.rev).toBe(5);
  });
});

describe("a save the server refuses", () => {
  it("says why in the panel's language, with one full stop", async () => {
    const r = await slowRig();
    r.$("#btnSave").click();
    r.pending[0]!.reject(new ApiError("Timeout", "timeout"));
    await settle();
    const text = r.root.textContent + [...r.root.querySelectorAll("*")].map((el) => el.shadowRoot?.textContent ?? "").join(" ");
    expect(text).toContain("Speichern ging nicht: Die Antwort hat zu lange gedauert. Versuch es noch einmal.");
    expect(text).not.toContain("einmal..");
  });
});

describe("taking the other version after a conflict", () => {
  it("leaves nothing to save when its focal point differs from its crop centre", async () => {
    const theirs = defaultRecipe();
    theirs.crops["4:3"] = { cx: 0.4, cy: 0.5, z: 2 };
    theirs.focal = [0.7, 0.5];
    const r = await mountRig({
      natural: [400, 300],
      orig: [1600, 1200],
      save: async () => {
        throw Object.assign(new Error("conflict"), { code: "edit_conflict" });
      },
      latest: async () => ({ recipe: theirs, rev: 7, by: "Anna" }),
    });
    r.d.setTone("exposure", 20);
    r.$("#btnSaveMain").click();
    await settle();
    pressDialog(r.root, "Ihre übernehmen");
    expect(r.api.isDirty()).toBe(false);
    expect(r.d.S.save).toBe("clean");
    expect(r.d.S.rec.focal).toEqual([0.7, 0.5]);
  });
});
