// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AfMenu } from "../src/components/af-menu";
import { setLanguage } from "../src/i18n";
import { DUR } from "../src/styles/motion";

beforeEach(() => setLanguage("de"));
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

async function mount() {
  const el = new AfMenu();
  el.items = [
    { id: "rename", label: "Umbenennen" },
    { id: "delete", label: "Wand löschen", destructive: true, hold: "short", hint: "Die Rahmen bleiben." },
  ];
  document.body.append(el);
  el.openAt(10, 10);
  await el.updateComplete;
  await el.updateComplete;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  const chosen = vi.fn();
  el.addEventListener("af-select", (e) => chosen((e as CustomEvent<{ id: string }>).detail.id));
  const item = () => el.shadowRoot!.querySelector<HTMLButtonElement>(".item.hold")!;
  const send = (type: string) => item().dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, button: 0, isPrimary: true }));
  return { el, item, send, chosen };
}

describe("af-menu with a held item", () => {
  it("chooses only after the hold and closes then", async () => {
    const { el, item, send, chosen } = await mount();
    item().dispatchEvent(new MouseEvent("click", { detail: 1, bubbles: true, composed: true }));
    expect(chosen).not.toHaveBeenCalled();
    send("pointerdown");
    vi.advanceTimersByTime(DUR.holdFill);
    expect(chosen).toHaveBeenCalledWith("delete");
    await el.updateComplete;
    expect(el.hasAttribute("open")).toBe(false);
  });

  it("stays open after a tap and says in the item how it works, in place of the consequence", async () => {
    const { el, item, send, chosen } = await mount();
    expect(item().querySelector(".hint")!.textContent).toBe("Die Rahmen bleiben.");
    send("pointerdown");
    vi.advanceTimersByTime(100);
    send("pointerup");
    await el.updateComplete;
    expect(item().querySelector(".hint")!.textContent).toBe("Gedrückt halten");
    expect(chosen).not.toHaveBeenCalled();
    expect(el.hasAttribute("open")).toBe(true);
  });

  it("chooses nothing once it is closed", async () => {
    const { el, send, chosen } = await mount();
    send("pointerdown");
    (el as unknown as { close(focus?: boolean): void }).close(false);
    vi.advanceTimersByTime(5000);
    expect(chosen).not.toHaveBeenCalled();
  });
});
