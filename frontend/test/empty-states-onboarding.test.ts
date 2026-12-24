// @vitest-environment happy-dom
import { ContextProvider } from "@lit/context";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createMockTransport } from "../src/data/mock";
import { Store, storeContext } from "../src/data/store";
import { ApiError, type Transport } from "../src/data/transport";
import { setLanguage } from "../src/i18n";
import { PROGRESS_KEY, type StepId } from "../src/views/onboarding/logic";
import type { AfViewOnboarding } from "../src/views/onboarding/onboarding-view";
import "../src/views/onboarding/onboarding-view";
import "../src/components/af-empty";

beforeAll(() => setLanguage("de"));
afterEach(() => setLanguage("de"));

interface Rig {
  el: AfViewOnboarding;
  store: Store;
  sent: { type: string; payload: unknown }[];
  nav: string[];
}

interface Options {
  /** Answer every library page with an error. */
  libraryFails?: boolean;
  /** Fail background uploads with this transport code. */
  uploadCode?: string;
}

async function open(fixture: string, step: StepId, options: Options = {}): Promise<Rig> {
  localStorage.setItem(PROGRESS_KEY, JSON.stringify({ step, done: [], later: false, finished: false }));
  const mock = createMockTransport({ fixture, delayScale: 0 });
  const sent: Rig["sent"] = [];
  const transport: Transport = {
    ...mock,
    call: (async (type: string, payload: unknown) => {
      sent.push({ type, payload });
      if (type === "artframe_studio/library/list" && options.libraryFails) throw new ApiError("down", "timeout");
      return mock.call(type as never, payload as never);
    }) as Transport["call"],
    subscribe: mock.subscribe,
    uploadBackground: async (f, n, o) => {
      if (options.uploadCode) throw new ApiError("bad", options.uploadCode);
      return mock.uploadBackground(f, n, o);
    },
  };
  const store = new Store();
  await store.start(transport);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  document.body.append(host);
  const el = document.createElement("af-view-onboarding");
  const nav: string[] = [];
  el.addEventListener("af-navigate", (e) => nav.push((e as CustomEvent<string>).detail));
  host.append(el);
  await settle(el);
  return { el, store, sent, nav };
}

async function settle(el: { updateComplete: Promise<unknown> }): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await el.updateComplete;
    await new Promise((r) => setTimeout(r, 0));
  }
}

const root = (el: Element): ShadowRoot => el.shadowRoot as ShadowRoot;
const empty = (el: Element): Element | null => root(el).querySelector("af-empty");
const buttons = (scope: ParentNode): HTMLElement[] => [...scope.querySelectorAll<HTMLElement>("af-button")];
const button = (scope: ParentNode, label: string): HTMLElement => {
  const found = buttons(scope).find((b) => b.textContent?.trim() === label);
  if (!found)
    throw new Error(
      `no button "${label}" in ${buttons(scope)
        .map((b) => b.textContent?.trim())
        .join(", ")}`,
    );
  return found;
};
const css = (): string => (customElements.get("af-view-onboarding") as unknown as { styles: { cssText: string }[] }).styles.map((x) => x.cssText).join("");

describe("empty states onboarding: frames", () => {
  it("O1: frames found", async () => {
    const { el } = await open("firstrun", "frames");
    const h1 = root(el).querySelector("h1")!;
    expect(h1.textContent).toBe("Deine 4 Rahmen sind da");
    expect(h1.textContent).not.toContain(" ");
    // one lead sentence, the step's docs link follows it inline in the same type, no mini-heading list
    expect(root(el).querySelector(".intro p.lead > af-help[text]")).not.toBeNull();
    expect(root(el).querySelector(".intro .tips, .intro dl")).toBeNull();
    const next = root(el).querySelector(".foot .next")!;
    expect(next.textContent?.trim()).toBe("Weiter zur Wand");
    expect(next.getAttribute("variant")).toBe("primary");
    const later = button(root(el).querySelector(".foot")!, "Später einrichten");
    expect(later.getAttribute("variant")).toBe("quiet");
    later.click();
    await settle(el);
    expect(JSON.parse(localStorage.getItem(PROGRESS_KEY)!).later).toBe(true);
    setLanguage("en");
    await settle(el);
    expect(root(el).querySelector("h1")!.textContent).toBe("Your 4 frames are here");
    expect(root(el).querySelector(".foot .next")!.textContent?.trim()).toBe("Continue to the wall");
    setLanguage("de");
  });

  it("O2: account without a frame", async () => {
    const { el, sent } = await open("rescanNone", "frames");
    const e = empty(el)!;
    expect(e.getAttribute("headline")).toBe("Noch keine Rahmen");
    expect(e.getAttribute("text")).toBe("Dein SwitchBot-Konto meldet gerade keinen Rahmen. Prüfe in der SwitchBot-App:");
    expect((e as unknown as { causes: string[] }).causes).toHaveLength(3);
    const again = button(e, "Erneut suchen");
    expect(again.getAttribute("variant")).toBe("primary");
    expect(again.getAttribute("icon")).toBe("rotate");
    expect(button(e, "Integration öffnen").getAttribute("variant")).toBe("quiet");
    expect(button(e, "Integration öffnen").getAttribute("trailing-icon")).toBe("external");
    expect(button(e, "Integration öffnen").hasAttribute("icon")).toBe(false);
    expect(root(el).querySelector("af-frame")).toBeNull();
    again.click();
    await vi.waitFor(() => expect(sent.some((s) => s.type === "call_service")).toBe(true));
    expect(sent.find((s) => s.type === "call_service")!.payload).toMatchObject({ domain: "homeassistant", service: "reload_config_entry" });
  });

  it("O2b: a search that finds none again", async () => {
    const { el } = await open("rescanNone", "frames");
    button(empty(el)!, "Erneut suchen").click();
    await vi.waitFor(() => expect(empty(el)!.getAttribute("headline")).toBe("Immer noch kein Rahmen"), { timeout: 4000 });
    expect(empty(el)!.getAttribute("text")).toMatch(/^Die Suche um \d{1,2}:\d{2} fand wieder keinen\./);
    expect(button(empty(el)!, "Erneut suchen").getAttribute("variant")).toBe("primary");
    expect(button(empty(el)!, "Integration öffnen").getAttribute("variant")).toBe("quiet");
    setLanguage("en");
    await settle(el);
    expect(empty(el)!.getAttribute("headline")).toBe("Still no frame");
    setLanguage("de");
  }, 15000);
});

describe("empty states onboarding: wall step", () => {
  it("O3: no wall yet", async () => {
    const { el } = await open("obNoWalls", "walls");
    const e = empty(el)!;
    expect(e.getAttribute("headline")).toBe("Noch keine Wand");
    expect(e.getAttribute("text")).toContain("Deine 4 Rahmen hängen danach schon daran");
    const create = button(e, "Wand anlegen");
    expect(create.getAttribute("variant")).toBe("primary");
    expect(create.getAttribute("icon")).toBe("plus");
    expect(root(el).querySelector("af-wall-stage")).toBeNull();
    setLanguage("en");
    await settle(el);
    expect(empty(el)!.getAttribute("headline")).toBe("No wall yet");
    setLanguage("de");
    await settle(el);
    const skip = button(root(el).querySelector(".foot")!, "Überspringen");
    expect(skip.getAttribute("variant")).toBe("quiet");
    skip.click();
    await settle(el);
    expect(JSON.parse(localStorage.getItem(PROGRESS_KEY)!).step).toBe("image");
  });
});

describe("empty states onboarding: image step", () => {
  it("O4: library empty, a button instead of the dashed tile", async () => {
    const { el } = await open("nopictures", "image");
    const e = empty(el)!;
    expect(e.getAttribute("headline")).toBe("Dein erstes Bild");
    expect(e.getAttribute("text")).toBe("Deine Bibliothek ist noch leer. Lade ein Bild hoch, das du gern an der Wand siehst. Danach wählst du, an welchen Rahmen es geht.");
    const upload = button(e, "Bild hochladen");
    expect(upload.getAttribute("variant")).toBe("primary");
    expect(upload.getAttribute("icon")).toBe("upload");
    expect(root(el).querySelector(".upload-face, af-thumb.upload")).toBeNull();
    expect(button(root(el).querySelector(".foot")!, "Überspringen").getAttribute("variant")).toBe("quiet");
    // the view no longer styles a tile on the empty state, and the one dashed rule belongs to the filled picker
    expect(root(el).innerHTML).not.toContain("dashed");
    expect(root(el).querySelector("input.image-file")).not.toBeNull();
    setLanguage("en");
    await settle(el);
    expect(empty(el)!.getAttribute("headline")).toBe("Your first image");
    setLanguage("de");
  });

  it("O5: library fails to load", async () => {
    const { el } = await open("default", "image", { libraryFails: true });
    const err = root(el).querySelector("af-inline-error")!;
    expect(err.getAttribute("headline")).toBe("Die Bibliothek lässt sich gerade nicht laden");
    expect(err.getAttribute("message")).toBe("Du kannst diesen Schritt überspringen und später nachholen.");
    expect(err.shadowRoot!.textContent).not.toContain("down");
    expect(root(el).querySelector(".upload-face")).toBeNull();
    expect(button(root(el).querySelector(".foot")!, "Überspringen").getAttribute("variant")).toBe("quiet");
    const retry = err.shadowRoot!.querySelector("af-button")!;
    expect(retry.textContent?.trim()).toBe("Erneut versuchen");
    expect(retry.getAttribute("icon")).toBe("rotate");
  });
});

describe("empty states onboarding: schedule step", () => {
  it("O6: no album yet", async () => {
    const { el, store, sent } = await open("obNoAlbums", "automation");
    const e = empty(el)!;
    expect(e.getAttribute("headline")).toBe("Erst ein Album, dann eine Diashow");
    const total = store.library({ view: "all" })!.total!;
    expect(total).toBeGreaterThan(0);
    expect(e.getAttribute("text")).toContain(`aus allen ${total} Bildern deiner Bibliothek`);
    // real library pictures in the object slot, never a drawn frame
    const object = e.querySelector('[slot="object"]')!;
    expect(object.querySelectorAll("af-image").length).toBeGreaterThan(0);
    expect(root(el).querySelector("af-frame")).toBeNull();
    const create = button(e, `Album aus ${total} Bildern anlegen`);
    expect(create.getAttribute("variant")).toBe("primary");
    expect(create.getAttribute("icon")).toBe("plus");
    const pick = button(e, "Bilder selbst wählen");
    expect(pick.getAttribute("variant")).toBe("quiet");
    create.click();
    await vi.waitFor(() => expect(sent.some((s) => s.type === "artframe_studio/album/create")).toBe(true));
    const call = sent.find((s) => s.type === "artframe_studio/album/create")!.payload as { name: string; image_ids: string[] };
    const ids = store.state.libraries[Object.keys(store.state.libraries)[0]!]!.images.filter((i) => !i.trashed_at).map((i) => i.id);
    expect(call.name).toBe("Alle Bilder");
    expect(call.image_ids).toHaveLength(total);
    expect([...call.image_ids].sort()).toEqual([...ids].sort());
    await vi.waitFor(() => expect(empty(el)).toBeNull());
    expect(root(el).querySelector(".card")).not.toBeNull();
  });

  it("O6: Bilder selbst wählen goes to the library", async () => {
    const { el, nav } = await open("obNoAlbums", "automation");
    button(empty(el)!, "Bilder selbst wählen").click();
    expect(nav).toEqual(["/artframe-studio/library"]);
  });
});

describe("empty states onboarding: no admin", () => {
  it("O7: a user without admin rights", async () => {
    const { el, nav } = await open("nonadmin", "frames");
    const e = empty(el)!;
    expect(e.getAttribute("headline")).toBe("Ein Admin richtet die Rahmen ein");
    expect(e.getAttribute("text")).toBe("Rahmen, Wände und Diashows legt ein Admin von Home Assistant fest. Bilder senden kannst du schon jetzt.");
    expect(e.hasAttribute("mark")).toBe(false);
    const action = button(e, "Zu den Rahmen");
    expect(action.getAttribute("variant")).toBe("primary");
    action.click();
    expect(nav).toEqual(["/artframe-studio/frames"]);
    setLanguage("en");
    await settle(el);
    expect(empty(el)!.getAttribute("headline")).toBe("An admin sets up the frames");
    setLanguage("de");
  });
});

describe("empty states onboarding: own wall photo", () => {
  it("E10: own wall photo unreadable", async () => {
    const { el } = await open("firstrun", "walls", { uploadCode: "unreadable" });
    const input = root(el).querySelector<HTMLInputElement>("input.bg-file")!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "flur.jpg", { type: "image/jpeg" })] });
    input.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(root(el).querySelector("af-notice")).not.toBeNull());
    const notice = root(el).querySelector("af-notice")!;
    expect(notice.getAttribute("tone")).toBe("danger");
    expect(notice.getAttribute("text")).toBe("Das Foto ließ sich nicht lesen");
    expect(notice.getAttribute("detail")).toBe("JPEG und PNG bis 80 Megapixel");
    const again = button(root(el).querySelector(".photo-error")!, "Anderes Foto wählen");
    expect(again.getAttribute("variant") ?? "secondary").toBe("secondary");
    expect(again.getAttribute("icon")).toBe("camera");
    expect(root(el).querySelector('[role="alert"]:not(af-notice)')).toBeNull();
  });
});

describe("empty states onboarding: no box around a state", () => {
  it("the view styles no dashed border, card or band on its empty states", () => {
    const rules = css().replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rules).not.toContain(".empty-wall");
    expect(rules).not.toMatch(/\.none\b/);
    // the dashed upload face and own photo zone belong to the filled pickers, not to a state
    expect(rules.match(/af-border-dashed/g)?.length).toBe(2);
  });
});

describe("empty states onboarding: statement height", () => {
  it("af-empty does not stretch the statement (layout gate rule d at 768)", () => {
    const rules = (customElements.get("af-empty") as unknown as { styles: { cssText: string }[] }).styles.map((x) => x.cssText).join("");
    expect(rules.replace(/\s+/g, " ")).toMatch(/ \.statement \{ [^}]*flex: 0 1 auto;/);
  });
});

describe("empty states onboarding: uploads are admin only", () => {
  it("a member gets the non-admin page and neither upload goes out", async () => {
    const { el, store } = await open("default", "image");
    let sent = 0;
    const api = (store as unknown as { api: { upload: () => unknown; uploadBackground: () => unknown } }).api;
    api.upload = () => ((sent += 1), Promise.reject(new Error("never")));
    api.uploadBackground = () => ((sent += 1), Promise.reject(new Error("never")));
    (store as unknown as { set(p: object): void }).set({ isAdmin: false });
    await settle(el);
    expect(root(el).querySelector("input[type=file]")).toBeNull();
    const view = el as unknown as { upload(f: File): Promise<void>; uploadWallPhoto(p: unknown, f: File): Promise<void> };
    const file = new File(["x"], "a.png", { type: "image/png" });
    await view.upload(file);
    await view.uploadWallPhoto({ id: "p", name: "Wand" }, file);
    expect(sent).toBe(0);
  });
});
