// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { ArtframeStudioPanel, REAUTH_HREF } from "../src/app-shell";
import { createMockTransport } from "../src/data/mock";
import { buildFixture, type FixtureName } from "../src/data/fixtures";
import { setLanguage } from "../src/i18n";
import { render } from "lit";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "../src/views/schedules/settings-view";
import "../src/views/frames/frame-album";
import type { AlbumLoad } from "../src/views/frames/frame-album";

/** A shell whose store booted from `fixture`; the banner is read from its rendered template. */
async function shell(fixture: FixtureName) {
  setLanguage("de");
  const panel = new ArtframeStudioPanel();
  await panel.store.start(createMockTransport({ delayScale: 0, fixture }));
  const box = document.createElement("div");
  const banner = async () => {
    const { render } = await import("lit");
    render((panel as unknown as { renderBanner(): unknown }).renderBanner() as never, box);
    return box.querySelector("af-banner");
  };
  return { panel, banner };
}

describe("app shell: app connection banner", () => {
  it("shows one banner with the reauth action to an admin who needs to log in again", async () => {
    const s = await shell("appNeedsLogin");
    expect(s.panel.store.state.isAdmin).toBe(true);
    const el = await s.banner();
    expect(el?.hasAttribute("open")).toBe(true);
    expect(el?.getAttribute("text")).toMatch(/abgemeldet/);
    const action = el!.querySelector("af-button")!;
    expect(action.textContent).toBe("Neu anmelden");
    const go = vi.spyOn(s.panel, "navigate").mockImplementation(() => undefined);
    action.dispatchEvent(new MouseEvent("click"));
    expect(go).toHaveBeenCalledWith(REAUTH_HREF);
    expect(REAUTH_HREF).toBe("/config/integrations/integration/artframe_studio");
  });

  it("shows nothing to a non-admin", async () => {
    const s = await shell("appNeedsLogin");
    s.panel.store.applyEvent({ type: "app_connection", state: "needs_login" });
    (s.panel.store as unknown as { set(p: object): void }).set({ isAdmin: false });
    expect((await s.banner())?.hasAttribute("open")).toBe(false);
  });

  it("shows nothing for none or ok, and the app_connection event removes it", async () => {
    const s = await shell("appNeedsLogin");
    expect((await s.banner())?.hasAttribute("open")).toBe(true);
    s.panel.store.applyEvent({ type: "app_connection", state: "ok" });
    expect((await s.banner())?.hasAttribute("open")).toBe(false);
    s.panel.store.applyEvent({ type: "app_connection", state: "none" });
    expect((await s.banner())?.hasAttribute("open")).toBe(false);
  });

  it("shows the banner for app_auth_failed alone, and a restored login removes it", async () => {
    const s = await shell("default");
    s.panel.store.applyEvent({ type: "app_auth", failed: true });
    expect(s.panel.store.state.appConnection).toBe("needs_login");
    expect((await s.banner())?.hasAttribute("open")).toBe(true);
    s.panel.store.applyEvent({ type: "app_auth", failed: false });
    expect(s.panel.store.state.appConnection).toBe("ok");
    expect((await s.banner())?.hasAttribute("open")).toBe(false);
  });

  it("keeps appAuthFailed and appConnection in step in both directions", async () => {
    const s = await shell("default");
    s.panel.store.applyEvent({ type: "app_connection", state: "needs_login" });
    expect(s.panel.store.state.appAuthFailed).toBe(true);
    s.panel.store.applyEvent({ type: "app_connection", state: "ok" });
    expect(s.panel.store.state.appAuthFailed).toBe(false);
  });

  it("folds app_auth_failed and app_connection into the same pair when the bootstrap arrives", async () => {
    const s = await shell("default");
    const base = buildFixture("default", Date.now()).bootstrap;
    const boot = (app_auth_failed: boolean, app_connection: "none" | "ok" | "needs_login") =>
      (s.panel.store as unknown as { applyBootstrap(d: object): void }).applyBootstrap({ ...base, app_auth_failed, app_connection });
    const pair = () => [s.panel.store.state.appAuthFailed, s.panel.store.state.appConnection];
    boot(true, "none");
    expect(pair()).toEqual([true, "needs_login"]);
    boot(true, "ok");
    expect(pair()).toEqual([true, "needs_login"]);
    boot(false, "needs_login");
    expect(pair()).toEqual([true, "needs_login"]);
    boot(false, "ok");
    expect(pair()).toEqual([false, "ok"]);
    boot(false, "none");
    expect(pair()).toEqual([false, "none"]);
  });

  it("is absent in the default fixture", async () => {
    const s = await shell("default");
    expect((await s.banner())?.hasAttribute("open")).toBe(false);
  });

  it("keeps the settings row in step with the banner and points every Neu anmelden at the reauth page", async () => {
    // app_auth_failed alone: banner and settings row agree (both key off app_connection).
    const s = await shell("default");
    s.panel.store.applyEvent({ type: "app_auth", failed: true });
    const view = document.createElement("af-view-settings") as unknown as { store: { value: unknown }; renderConnection(): unknown };
    (view as unknown as { store: unknown }).store = { value: s.panel.store };
    const row = () => {
      const box = document.createElement("div");
      render(view.renderConnection() as never, box);
      return box;
    };
    expect(row().querySelector("a")?.getAttribute("href")).toBe(REAUTH_HREF);
    s.panel.store.applyEvent({ type: "app_connection", state: "ok" });
    expect(row().querySelector("a")).toBeNull();
  });

  it("gives the frame detail's album the lost-login error when only app_connection says needs_login", async () => {
    const s = await shell("default");
    s.panel.store.applyEvent({ type: "app_connection", state: "needs_login" });
    const { AlbumReads } = await import("../src/views/frames/album-reads");
    let album: AlbumLoad = { status: "loading" };
    const entry = s.panel.store.state.frames.find((f) => f.info.capabilities.album_list === "supported")!;
    expect(entry).toBeTruthy();
    const reads = new AlbumReads({
      store: () => s.panel.store,
      device: () => entry.info.device_id,
      album: () => album,
      set: (load) => (album = load),
      update: () => {},
    });
    reads.check(entry);
    expect(album).toEqual({ status: "error", code: "app_auth_failed" });
  });

  it("points the album's lost-login action at the reauth page", async () => {
    const album = document.createElement("af-frame-album") as HTMLElement & { load: unknown; admin: boolean };
    album.admin = true;
    album.load = { status: "error", code: "app_auth_failed" };
    document.body.append(album);
    await (album as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(album.shadowRoot!.querySelector("af-button")!.getAttribute("href")).toBe(REAUTH_HREF);
    album.remove();
  });
});

describe("app-connection gate", () => {
  // @ts-expect-error the gate is plain JavaScript
  const gate = import("../lab/gates/app-connection.mjs");
  const src = join(__dirname, "../src");

  it("passes on the shipped shell", async () => {
    expect((await gate).checkSource({ srcDir: src })).toEqual([]);
  });

  it("fails on any local navigation or tab rule in the shell styles, not only three selectors", async () => {
    const dir = mkdtempSync(join(tmpdir(), "af-shell-"));
    try {
      const source = readFileSync(join(src, "app-shell-styles.ts"), "utf8").replace("  .root {", "  .top-tab-strip a:hover {\n    color: red;\n  }\n  .root {");
      writeFileSync(join(dir, "app-shell-styles.ts"), source);
      const fails = (await gate).checkSource({ srcDir: dir });
      expect(fails).toHaveLength(1);
      expect(fails[0]).toMatch(/top-tab-strip/);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("reads the reauth target from a click on the banner action, not from the source text", async () => {
    const s = await shell("appNeedsLogin");
    const box = document.createElement("div");
    document.body.append(box);
    render((s.panel as unknown as { renderBanner(): unknown }).renderBanner() as never, box);
    const pushed: string[] = [];
    const push = history.pushState;
    history.pushState = ((_s: unknown, _t: string, url: string) => void pushed.push(url)) as typeof history.pushState;
    try {
      box.querySelector<HTMLElement>("[slot=action]")!.click();
    } finally {
      history.pushState = push;
      box.remove();
    }
    expect(pushed).toEqual([REAUTH_HREF]);
  });

  it("runs its needs_login branch in the lab: the shell-features states carry fixture= in the page address", async () => {
    const { NEEDS_LOGIN } = await gate;
    // @ts-expect-error plain JavaScript
    const states = (await import("../lab/states/shell-features.mjs")).default as { fixture: string; route: string }[];
    // @ts-expect-error plain JavaScript
    const { stateUrl } = await import("../lab/state-url.mjs");
    // the address serve-and-shoot.mjs opens for a state
    const url = (st: { fixture: string; route: string }): string => stateUrl(1, st);
    const needing = states.filter((st) => NEEDS_LOGIN.test(url(st)));
    expect(needing.map((st) => st.fixture)).toEqual(["appNeedsLogin", "appauth"]);
    expect(states.filter((st) => !NEEDS_LOGIN.test(url(st))).map((st) => st.fixture)).toEqual(["default"]);
  });

  it("fails a lab state when the page shows no banner in a needs_login fixture", async () => {
    // @ts-expect-error plain JavaScript
    const { judge } = await import("../lab/states/shell-features.mjs");
    const page = { url: () => "http://127.0.0.1:1/?fixture=appNeedsLogin", evaluate: async () => [] };
    await expect(judge(page)).rejects.toThrow(/needs_login: expected exactly one banner/);
  });
});
