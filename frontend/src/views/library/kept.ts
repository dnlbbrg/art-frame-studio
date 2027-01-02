/**
 * Pictures kept on a frame, as the library shows them: the pin on the picture, the line in the viewer and the menu
 * items that keep a picture on a frame it is on or allow its deletion again. What a frame keeps comes with the frame.
 */
import { html, nothing, type TemplateResult } from "lit";
import type { FrameEntry, ImageEntry } from "../../api/contract";
import type { MenuItem } from "../../components/af-menu";
import "../../components/af-icon";
import "../../components/af-tooltip";
import { plainName } from "../../data/house";
import { errorReason, type Store } from "../../data/store";
import { formatNumber, t } from "../../i18n";
import { joinList, sendAction } from "./logic";
import "./note-strings";

export const keeps = (f: FrameEntry, imageId: string): boolean => !!f.kept?.image_ids.includes(imageId);

/** Sent to be kept and not there yet: the picture already has its place. */
export const keepComing = (f: FrameEntry, imageId: string | null | undefined): boolean => !!imageId && !!f.kept?.coming?.includes(imageId);

/** No place is left to keep this picture. Without `kept` (no app account, an older backend) nothing can be kept. */
export const keepsNoMore = (f: FrameEntry, imageId: string | null | undefined): boolean => !f.kept || (f.kept.taken >= f.kept.most && !keepComing(f, imageId));

/** Why the frame can keep no more, in one sentence. */
export const fullReason = (f: FrameEntry): string => t("lib.kept.full", { frame: plainName(f), max: formatNumber(f.kept?.most ?? 0) });

/** "Kept on Living room", or "" when no frame keeps the picture. */
export function keptText(frames: readonly FrameEntry[], imageId: string): string {
  const names = frames.filter((f) => keeps(f, imageId)).map((f) => plainName(f));
  return names.length ? t("lib.kept.on", { frames: joinList(names) }) : "";
}

/** The marks at the end of a tile's foot, always there: the lock of a protected copy and the pin of a kept picture. A click on one still opens the picture. */
export function footMarks(image: ImageEntry, kept: string, open: (e: MouseEvent) => void): TemplateResult {
  const mark = (icon: string, text: string): TemplateResult =>
    html`<af-tooltip text=${text} @click=${open}
      ><span class="chip lock ${icon}" role="img" aria-label=${text}><af-icon name=${icon}></af-icon></span
    ></af-tooltip>`;
  return html`${kept ? mark("pin", kept) : nothing}${image.protected ? mark("lock", t("lib.protectedHint")) : nothing}`;
}

/**
 * The items of each frame the picture is on, for administrators. With a single frame the library sends at once, with no
 * dialog to tick "keep" in, so there the menu also offers to send the picture and keep it, except while it is `sending`.
 * A picture on its way to be kept has its place already, so it can be allowed to go like a kept one.
 */
export function keptItems(frames: readonly FrameEntry[], image: ImageEntry, sending = false): MenuItem[] {
  const on = new Set((image.origins ?? []).filter((o) => !o.removed_at && o.album_id !== null).map((o) => o.device_id));
  const only = sendAction(frames).direct;
  return frames.flatMap((f): MenuItem[] => {
    const id = f.info.device_id;
    const allow: MenuItem = { id: `allow:${id}`, label: t("lib.kept.allow", { frame: plainName(f) }), icon: "pin-off" };
    if (keeps(f, image.id)) return [allow];
    const waiting = keepComing(f, image.id) ? [allow] : [];
    if (!f.kept?.most || !(on.has(id) || f === only)) return waiting;
    const full = keepsNoMore(f, image.id);
    if (!on.has(id)) return [...waiting, { id: `send:${id}`, label: t("lib.kept.send", { frame: plainName(f) }), icon: "pin", disabled: full || sending, hint: full ? fullReason(f) : undefined }];
    return [...waiting, { id: `keep:${id}`, label: t("lib.kept.keep", { frame: plainName(f) }), icon: "pin", disabled: full, hint: full ? fullReason(f) : undefined }];
  });
}

/** Keep a picture on a frame or allow its deletion, as its menu item says (`keep:<device>`, `allow:<device>`). The page itself sends (`send:<device>`). */
export async function runKept(store: Store, item: string, image: ImageEntry): Promise<void> {
  const [what, device] = item.split(/:(.*)/s);
  if (!device || !["keep", "allow"].includes(what!)) return;
  try {
    await store.actions.keepOnFrame(device, { image_id: image.id }, what === "keep");
  } catch (err) {
    store.toast(t("lib.kept.failed", { reason: errorReason(err).replace(/\.$/, "") }), { tone: "red" });
  }
}
