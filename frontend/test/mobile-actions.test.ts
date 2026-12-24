// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import "../src/views/mobile/m-actions";
import type { AfMActions } from "../src/views/mobile/m-actions";

afterEach(() => document.body.replaceChildren());

describe("af-m-actions rows", () => {
  it("renders every item as an af-list-item and emits its id when activated", async () => {
    const el = document.createElement("af-m-actions") as AfMActions;
    el.items = [
      { id: "a", label: "Alpha", icon: "info" },
      { id: "d", label: "Delete", destructive: true },
    ];
    document.body.append(el);
    await el.updateComplete;
    const rows = el.shadowRoot!.querySelectorAll("af-list-item");
    expect(rows).toHaveLength(2);
    expect(el.shadowRoot!.querySelector("button")).toBeNull();
    let got = "";
    el.addEventListener("af-action", (e) => (got = (e as CustomEvent<{ id: string }>).detail.id));
    rows[1]!.dispatchEvent(new CustomEvent("af-activate", { bubbles: true, composed: true }));
    expect(got).toBe("d");
  });

  it("holds a final action, with what goes above its button; a tap does nothing", async () => {
    const el = document.createElement("af-m-actions") as AfMActions;
    el.items = [
      { id: "a", label: "Alpha" },
      { id: "d", label: "Delete", destructive: true, hold: "long", note: "Three pictures go." },
    ];
    document.body.append(el);
    await el.updateComplete;
    const button = el.shadowRoot!.querySelector("af-hold-button")!;
    expect(button.hasAttribute("irreversible")).toBe(true);
    expect(button.previousElementSibling!.textContent).toBe("Three pictures go.");
    const got: string[] = [];
    el.addEventListener("af-action", (e) => got.push((e as CustomEvent<{ id: string }>).detail.id));
    button.click();
    expect(got).toEqual([]);
    button.dispatchEvent(new CustomEvent("af-hold", { bubbles: true, composed: true }));
    expect(got).toEqual(["d"]);
  });
});
