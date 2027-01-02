/** The tick box "Keep on this frame" of the send dialog and of a frame's own picture chooser. */
import { html, nothing, type TemplateResult } from "lit";
import "../../components/af-checkbox";
import type { Store } from "../../data/store";
import { t } from "../../i18n";
import { fullReason, keepComing, keeps, keepsNoMore } from "./kept";
import "./note-strings";

export interface SendPair {
  imageId: string;
  deviceId: string;
}

/** The person's own choice; null while they have not touched the box. */
export type KeepTick = boolean | null;

/**
 * What the box can do for these pairs; null hides it: nothing chosen, not an administrator, or a frame that can keep nothing.
 * `coming`: how many of the `open` pairs (not kept yet) an earlier send already asked to keep.
 */
function keepChoice(store: Store, pairs: readonly SendPair[]): { already: boolean; reason: string; open: number; coming: number } | null {
  const all = pairs.map((p) => ({ ...p, frame: store.frame(p.deviceId) }));
  if (!all.length || !store.state.isAdmin || all.some((p) => !p.frame?.kept?.most)) return null;
  const open = all.filter((p) => !keeps(p.frame!, p.imageId));
  const full = open.find((p) => keepsNoMore(p.frame!, p.imageId));
  return { already: !open.length, reason: full ? fullReason(full.frame!) : "", open: open.length, coming: open.filter((p) => keepComing(p.frame!, p.imageId)).length };
}

/**
 * The part of the send request. Named both ways: an open "keep" of an earlier send of the same picture ends with an empty box.
 * Left out, that earlier choice stays: when the limit blocks the box, and when nobody touched it and only some of the pairs are coming.
 */
export function keepField(store: Store, pairs: readonly SendPair[], ticked: KeepTick): { keep?: boolean } {
  const choice = keepChoice(store, pairs);
  if (!choice || choice.already || choice.reason) return {};
  if (ticked === null && choice.coming && choice.coming < choice.open) return {};
  return { keep: ticked ?? choice.coming > 0 };
}

/** `brief`: where space is short the box explains itself only when it cannot be ticked. */
export function keepBox(store: Store, pairs: readonly SendPair[], ticked: KeepTick, set: (on: boolean) => void, brief = false): TemplateResult | typeof nothing {
  const choice = keepChoice(store, pairs);
  if (!choice) return nothing;
  // the notes speak of pictures, not of pairs: one picture to two frames stays one
  const pictures = new Set(pairs.map((p) => p.imageId)).size;
  const note = choice.already ? t("lib.send.keepAlready", { n: pictures }) : choice.reason || (brief ? "" : t("lib.send.keepNote", { n: pictures }));
  return html`<af-checkbox
    class="keep"
    label=${t("lib.send.keep", { n: pairs.length })}
    description=${note}
    ?checked=${choice.already || (!choice.reason && (ticked ?? choice.coming === choice.open))}
    ?disabled=${choice.already || !!choice.reason}
    @af-change=${(e: CustomEvent<boolean>) => set(e.detail)}
  ></af-checkbox>`;
}
