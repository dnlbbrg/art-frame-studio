// @vitest-environment happy-dom
/** Escape in a choice panel's search empties the word first; a closed sheet leaves the focus where it was moved to. */
import { ContextProvider } from "@lit/context";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/components/af-choice-panel";
import type { AfPanel } from "../src/components/af-choice-panel";
import "../src/components/af-fields";
import type { AfField } from "../src/components/af-fields";
import { AfSheet } from "../src/components/af-sheet";
import { sizeContext } from "../src/data/layout";

// no animation engine: sheets open and close at once, as under the motion helpers' fallback
(HTMLElement.prototype as { animate?: unknown }).animate = undefined;

afterEach(() => document.body.replaceChildren());

const later = (): Promise<void> => new Promise((r) => setTimeout(r, 30));

function sized<T extends HTMLElement>(el: T, size: "narrow" | "wide"): T {
  const host = document.createElement("div");
  new ContextProvider(host, { context: sizeContext, initialValue: size });
  host.append(el);
  document.body.append(host);
  return el;
}

describe("Escape in the search of a choice panel", () => {
  it("empties a typed word and keeps the panel, the next one closes it", async () => {
    const panel = sized(document.createElement("af-choice-panel") as AfPanel, "wide");
    const field = document.createElement("af-field") as AfField;
    field.variant = "search";
    field.value = "sofa";
    panel.append(field);
    const closed = vi.fn();
    panel.addEventListener("af-close", closed);
    panel.open = true;
    await panel.updateComplete;
    await field.updateComplete;
    const input = field.shadowRoot!.querySelector("input")!;
    const escape = () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true, cancelable: true }));
    escape();
    expect(field.value).toBe("");
    expect(closed).not.toHaveBeenCalled();
    escape();
    expect(closed).toHaveBeenCalledTimes(1);
  });
});

describe("a sheet that has closed", () => {
  it.each([
    ["gives the focus back to its opener", false, "opener"],
    ["leaves it where it was moved to meanwhile", true, "row"],
  ])("%s", async (_name, move, expected) => {
    const opener = document.createElement("button");
    opener.id = "opener";
    const row = document.createElement("button");
    row.id = "row";
    document.body.append(opener, row);
    opener.focus();
    const sheet = sized(new AfSheet(), "narrow");
    sheet.open = true;
    await sheet.updateComplete;
    await later();
    await later();
    sheet.open = false;
    if (move) row.focus();
    await later();
    await later();
    expect(document.activeElement?.id).toBe(expected);
  });
});
