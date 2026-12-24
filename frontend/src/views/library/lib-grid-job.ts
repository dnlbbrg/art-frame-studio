import { html, nothing, type TemplateResult } from "lit";
import { t } from "../../i18n";
import "../../components/af-button";
import "../../components/af-icon-button";
import { focusButton } from "../../styles/focus";
import type { JobAction } from "./lib-grid";
import { canRetry, canSendToLibrary, type UploadJob } from "./uploads";

/** The buttons of a failed tile: words, or icon buttons (their names as tooltip and label) on a small tile. */
export function failActions(job: UploadJob, icons: boolean, act: (action: JobAction) => void): TemplateResult {
  const retry = canRetry(job.problem);
  const library = canSendToLibrary(job);
  if (icons) {
    return html`${retry ? html`<af-icon-button size="sm" icon="rotate" label=${t("lib.job.retry")} @click=${() => act("retry")}></af-icon-button>` : nothing}
      ${library ? html`<af-icon-button size="sm" icon="library" label=${t("lib.job.toLibrary")} @click=${() => act("library")}></af-icon-button>` : nothing}
      <af-icon-button size="sm" icon="close" label=${t("lib.job.remove")} @click=${() => act("remove")}></af-icon-button>`;
  }
  return html`${retry ? html`<af-button size="sm" @click=${() => act("retry")}>${t("lib.job.retry")}</af-button>` : nothing}
    ${library ? html`<af-button size="sm" @click=${() => act("library")}>${t("lib.job.toLibrary")}</af-button>` : nothing}
    <af-button variant="quiet" size="sm" @click=${() => act("remove")}>${t("lib.job.remove")}</af-button>`;
}

/** A button label the tile cuts short ("Erneut ver…") is reported with the tile's key and width, so it takes icons. */
export function fitFailButtons(root: ParentNode, cut: (key: string, width: number) => void): void {
  for (const cell of root.querySelectorAll<HTMLElement>(".cell.errored")) {
    const buttons = [...cell.querySelectorAll<HTMLElement & { updateComplete: Promise<unknown> }>(".btns af-button")];
    if (!buttons.length) continue;
    void Promise.all(buttons.map((b) => b.updateComplete)).then(() => {
      const short = buttons.some((b) => {
        const label = b.shadowRoot?.querySelector<HTMLElement>(".label");
        return !!label && label.scrollWidth > label.clientWidth + 1;
      });
      if (short) cut(cell.dataset.key ?? "", parseFloat(cell.style.width));
    });
  }
}

/** A file name on one line that ellipsizes in the middle, so the extension stays readable. */
export function fileLabel(name: string): TemplateResult {
  const cut = name.length > 12 ? name.length - 8 : name.length;
  return html`<span class="file"><span class="stem">${name.slice(0, cut)}</span><span class="tail">${name.slice(cut)}</span></span>`;
}

/** The first of these tiles that is rendered, else the first rendered one: the focus can go there without scrolling. */
export function renderedKey(root: ParentNode, keys: readonly string[]): string {
  const rendered = [...root.querySelectorAll<HTMLElement>(".cell[data-key]")].map((cell) => cell.dataset.key ?? "");
  return keys.find((key) => rendered.includes(key)) ?? rendered[0] ?? "";
}

/** The first action of the empty state beside an emptied grid takes the focus. */
export function focusEmptyAction(grid: Node): void {
  const root = grid.getRootNode() as ParentNode;
  // a frame later: a state that has only just appeared shows its actions after its slot reports them, and a hidden button takes no focus
  requestAnimationFrame(() => focusButton(root.querySelector(".main:not([inert]) af-empty af-button")));
}
