/**
 * `af-studio`: the Bildstudio, the one editor the
 * library, the image viewer and the frame detail open. It loads the stored recipe, mounts the
 * engine into its shadow root and turns the engine's save, send and close into store calls and
 * events for the view that hosts it.
 */
import { html, LitElement, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import type { ImageEntry } from "../api/contract";
import { StoreController } from "../data/store";
import { onLanguageChange, t } from "../i18n";
import { keycapStyles } from "../components/keycaps";
import "../components/af-empty";
import "../components/af-button";
import "../components/af-help";
import { baseStyles } from "../styles/base";
import { mountStudio, studioMarkup, type StudioApi, type Tool } from "./engine";
import { studioTargets } from "./targets";
import type { Resume } from "./resume";
import { fromV2, migrateV1, type Recipe } from "./recipe";
import css from "./studio.css?inline";
import shortcutsCss from "./studio-shortcuts.css?inline";
import fitCss from "./studio-fit.css?inline";
import "./strings";
import "./load-strings";

/** "library": leave for the library grid to choose another image (never the image that failed). */
export type StudioCloseReason = "done" | "sent" | "library";

@customElement("af-studio")
export class AfStudio extends LitElement {
  /* base styles make built content border-box; the keycaps are shared with the shell overview */
  static override styles = [baseStyles, keycapStyles, unsafeCSS(css), unsafeCSS(shortcutsCss), unsafeCSS(fitCss)];

  /** Absent: the studio was opened without an image. */
  @property({ attribute: false }) image?: ImageEntry | undefined;
  /** Target ids from the route (`for`). */
  @property({ attribute: false }) forIds: string[] = [];
  @property({ attribute: false }) tool: Tool | null = null;
  /** The route's `return`; "frame" with exactly one frame in `for` means opened from that frame. */
  @property({ attribute: false }) returnTo = "back";
  /** A discarded edit to start from (the toast's "Rückgängig"). */
  @property({ attribute: false }) draft: Recipe | null = null;

  private readonly store = new StoreController(this);
  private api: StudioApi | null = null;
  private loading = 0;
  private offLanguage?: () => void;
  private retryT = 0;
  /** The stored edit could not be fetched: the engine stays unmounted so a save cannot replace it unseen. */
  private loadFailed = false;
  /** The image was in the library when the studio opened and is gone now. */
  private seen = false;

  /** Ask before leaving with unsaved changes; true when the editor may close. */
  requestLeave(): Promise<boolean> {
    return this.api?.requestLeave() ?? Promise.resolve(true);
  }

  isDirty(): boolean {
    return this.api?.isDirty() ?? false;
  }

  /** Lab and test hooks of the engine. */
  get debug(): Record<string, unknown> | undefined {
    return this.api?.debug;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.offLanguage?.();
    clearTimeout(this.retryT);
    this.unmount();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.offLanguage = onLanguageChange(() => this.relocalize());
    if (this.hasUpdated && !this.api) void this.mount();
  }

  /** False until the first update has run, which mounts by itself. */
  private settled = false;

  protected override firstUpdated(): void {
    void this.mount();
  }

  protected override updated(changed: PropertyValues<this>): void {
    // a new image mounts; so does the first image after an empty studio (a cold link whose library arrives late)
    const before = changed.get("image") as ImageEntry | undefined;
    if (changed.has("image") && this.settled && before?.id !== this.image?.id) void this.mount();
    else if (this.missing && this.api) this.unmount();
    this.settled = true;
  }

  private unmount(): void {
    this.loading++;
    this.api?.destroy();
    this.api = null;
    (this.renderRoot as ShadowRoot | undefined)?.querySelector?.("#app")?.remove();
  }

  /** The engine writes its copy once, so a live language or number format switch mounts it anew around the same edit. */
  private relocalize(): void {
    clearTimeout(this.retryT);
    this.requestUpdate();
    const keep = this.api?.handoff();
    if (keep === "busy") this.retryT = window.setTimeout(() => this.relocalize(), 500);
    else if (this.api) void this.mount(keep ?? undefined);
  }

  private async mount(resume?: Resume): Promise<void> {
    this.unmount();
    const ticket = this.loading;
    const store = this.store.value;
    const image = this.image;
    if (!image) return;
    // render ran with the previous image's flag: a new image the library does not hold must not keep I2 on screen
    const seen = !!store.image(image.id);
    if (seen !== this.seen) {
      this.seen = seen;
      this.requestUpdate();
    }
    let stored: Recipe;
    let rev: number;
    try {
      // a handed over edit is not fetched again: a failing fetch would throw it away
      if (resume) ({ rev, saved: stored } = resume);
      else {
        const reply = await store.actions.getEdit(image.id);
        rev = reply.rev;
        stored = reply.recipe ? fromV2(reply.recipe, image.width, image.height) : migrateV1(image.focal, image.adjustments);
      }
    } catch {
      if (ticket === this.loading) this.setLoadFailed(true);
      return;
    }
    if (ticket !== this.loading || !this.isConnected) return;
    if (this.loadFailed) {
      // lit clears everything after its own nodes on the next render, so the error leaves before #app arrives
      this.setLoadFailed(false);
      await this.updateComplete;
      if (ticket !== this.loading || !this.isConnected) return;
    }
    const root = this.renderRoot as ShadowRoot;
    root.querySelector("#app")?.remove();
    const holder = document.createElement("template");
    holder.innerHTML = studioMarkup();
    root.append(holder.content);
    const { targets, active } = studioTargets(store.state.frames, this.forIds, image);
    this.api = mountStudio({
      root,
      id: image.id,
      title: image.title ?? t("common.untitled"),
      // shortcut: the 1200 px display variant stands in for the 4096 px working copy, so
      // Pixelgenau is exact on that copy and the resolution popover says so; serve a working copy when detail editing matters.
      src: image.image_url,
      origW: image.width,
      origH: image.height,
      targets,
      target: active,
      tool: this.tool,
      showing: this.returnTo === "frame" && this.forIds.length === 1,
      recipe: stored,
      draft: this.draft,
      rev,
      resume,
      save: async (recipe, baseRev) => {
        const reply = await store.actions.saveEdit(image.id, recipe, baseRev);
        return reply.rev;
      },
      latest: async () => {
        const reply = await store.actions.getEdit(image.id);
        const recipe = reply.recipe ? fromV2(reply.recipe, image.width, image.height) : migrateV1(image.focal, image.adjustments);
        return { recipe, rev: reply.rev, by: reply.updated_by_name ?? null };
      },
      send: async (deviceIds) => {
        await store.actions.send({ image_ids: [image.id], targets: deviceIds, fit: this.api?.fit() ?? "cover" });
        this.emit("studio-close", "sent" satisfies StudioCloseReason);
      },
      close: () => this.emit("studio-close", "done" satisfies StudioCloseReason),
      discarded: (draft) => this.emit("studio-discarded", { id: image.id, draft }),
      openFrame: (id) => this.emit("studio-open-frame", id),
      chooseImage: () => this.emit("studio-close", "library" satisfies StudioCloseReason),
    });
  }

  private setLoadFailed(failed: boolean): void {
    if (this.loadFailed === failed) return;
    this.loadFailed = failed;
    this.requestUpdate();
  }

  private emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  /** The open image left the library while the studio showed it. */
  private get missing(): boolean {
    return !!this.image && this.seen && !this.store.value.image(this.image.id);
  }

  /** I1 to I3 stand on the page ground, one primary action that leaves for the library; the engine draws everything else. */
  protected override render(): TemplateResult | typeof nothing {
    if (!this.image) {
      return html`<af-empty headline=${t("studio.noImage")} text=${t("studio.noImageText")}>
        <af-button variant="primary" icon="library" @click=${() => this.emit("studio-close", "library" satisfies StudioCloseReason)}>${t("studio.chooseImage")}</af-button>
      </af-empty>`;
    }
    if (this.missing) {
      return html`<af-empty headline=${t("studio.sourceGone")} text=${t("studio.sourceGoneText")}>
        <af-button variant="primary" icon="library" @click=${() => this.emit("studio-close", "library" satisfies StudioCloseReason)}>${t("studio.chooseOther")}</af-button>
      </af-empty>`;
    }
    if (this.loadFailed) {
      return html`<af-empty headline=${t("studio.loadFailed")} text=${t("studio.loadFailedText")}>
        <af-button variant="primary" icon="rotate" @click=${() => void this.mount()}>${t("studio.retry")}</af-button>
        <af-button variant="secondary" icon="library" @click=${() => this.emit("studio-close", "library" satisfies StudioCloseReason)}>${t("studio.chooseOther")}</af-button>
      </af-empty>`;
    }
    return nothing;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-studio": AfStudio;
  }
}
