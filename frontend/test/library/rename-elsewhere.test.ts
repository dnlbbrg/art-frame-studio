// @vitest-environment happy-dom
// The album rename dialog while another tab renames or deletes that album.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../../src/i18n";
import { mountLibrary, settle } from "../support/library-rig";
import "../../src/views/library/strings";

beforeAll(async () => {
  setLanguage("de");
  await import("../../src/views/library/library-view");
}, 30_000);
afterEach(() => document.body.replaceChildren());

describe("an album renamed or deleted elsewhere while its rename dialog is open", () => {
  it("follows the new name in an untouched field, keeps a typed one and closes for a deleted album", async () => {
    const { store, view } = await mountLibrary("/library/album/album-natur", { size: "narrow" });
    const rename = vi.spyOn(store.actions, "updateAlbum");
    const toast = vi.spyOn(store, "toast");
    const root = view.shadowRoot!;
    root.querySelector("af-menu.album-actions")!.dispatchEvent(new CustomEvent("af-select", { detail: { id: "rename" } }));
    await settle(view);
    const primary = root.querySelector<HTMLElement & { disabled: boolean }>('[data-action="rename-album"]')!;
    const dialog = primary.closest("af-dialog") as HTMLElement & { open: boolean };
    const field = dialog.querySelector("af-field") as HTMLElement & { value: string };
    const elsewhere = async (name: string | null) => {
      const albums = store.state.albums.flatMap((a) => (a.id !== "album-natur" ? [a] : name ? [{ ...a, name }] : []));
      store.applyEvent({ type: "albums", albums });
      await settle(view);
    };

    await elsewhere("Verwandtschaft");
    expect(field.value).toBe("Verwandtschaft");
    expect(primary.disabled).toBe(true);
    field.dispatchEvent(new CustomEvent("af-input", { detail: "Mein Name" }));
    await elsewhere("Sippe");
    expect(field.value).toBe("Mein Name");
    expect(primary.disabled).toBe(false);
    await elsewhere(null);
    expect(dialog.open).toBe(false);
    expect(toast.mock.calls.at(-1)?.[0]).toBe("Das Album „Sippe“ wurde gelöscht.");
    expect(rename).not.toHaveBeenCalled();
  });

  it("keeps the typed name when saving it fails", async () => {
    let fail = (): void => {};
    const { store, view } = await mountLibrary("/library/album/album-natur", {
      size: "narrow",
      call: (type, _payload, next) => (type === "artframe_studio/album/update" ? new Promise((_, reject) => (fail = () => reject(new Error("Connection lost")))) : next()),
    });
    const root = view.shadowRoot!;
    root.querySelector("af-menu.album-actions")!.dispatchEvent(new CustomEvent("af-select", { detail: { id: "rename" } }));
    await settle(view);
    const primary = root.querySelector<HTMLElement & { disabled: boolean }>('[data-action="rename-album"]')!;
    const dialog = primary.closest("af-dialog") as HTMLElement & { open: boolean };
    const field = dialog.querySelector("af-field") as HTMLElement & { value: string };
    const before = store.album("album-natur")!.name;

    field.dispatchEvent(new CustomEvent("af-input", { detail: "Mein Name" }));
    await settle(view);
    primary.shadowRoot!.querySelector("button")!.click();
    await settle(view);
    expect(store.album("album-natur")!.name).toBe("Mein Name"); // optimistic, the save is still on its way
    fail();
    await settle(view);
    expect(store.album("album-natur")!.name).toBe(before);
    expect(dialog.open).toBe(true);
    expect(field.value).toBe("Mein Name");
    expect(primary.disabled).toBe(false);
  });
});
