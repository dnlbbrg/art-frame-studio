/** The tick box "Keep on this frame" of the send dialog and of a frame's own picture chooser. */
import { html, nothing, type TemplateResult } from "lit";
import "../../components/af-checkbox";
import type { Store } from "../../data/store";
import { t } from "../../i18n";
import { fullReason, keeps, keepsNoMore } from "./kept";
import "./note-strings";

export interface SendPair {
  imageId: string;
  deviceId: string;
}

/** What the box can do for these pairs; null hides it: nothing chosen, not an administrator, or a frame that can keep nothing. */
export function keepChoice(store: Store, pairs: readonly SendPair[]): { already: boolean; reason: string } | null {
  const all = pairs.map((p) => ({ ...p, frame: store.frame(p.deviceId) }));
  if (!all.length || !store.state.isAdmin || all.some((p) => !p.frame?.kept?.most)) return null;
  const open = all.filter((p) => !keeps(p.frame!, p.imageId));
  const full = open.find((p) => keepsNoMore(p.frame!));
  return { already: !open.length, reason: full ? fullReason(full.frame!) : "" };
}

/** The part of the send request. Named both ways: an open "keep" of an earlier send of the same picture ends with an empty box. */
export function keepField(store: Store, pairs: readonly SendPair[], ticked: boolean): { keep?: boolean } {
  const choice = keepChoice(store, pairs);
  return choice && !choice.already ? { keep: ticked && !choice.reason } : {};
}

/** `brief`: where space is short the box explains itself only when it cannot be ticked. */
export function keepBox(store: Store, pairs: readonly SendPair[], ticked: boolean, set: (on: boolean) => void, brief = false): TemplateResult | typeof nothing {
  const choice = keepChoice(store, pairs);
  if (!choice) return nothing;
  const note = choice.already ? t("lib.send.keepAlready") : choice.reason || (brief ? "" : t("lib.send.keepNote"));
  return html`<af-checkbox
    class="keep"
    label=${t("lib.send.keep", { n: pairs.length })}
    description=${note}
    ?checked=${choice.already || (ticked && !choice.reason)}
    ?disabled=${choice.already || !!choice.reason}
    @af-change=${(e: CustomEvent<boolean>) => set(e.detail)}
  ></af-checkbox>`;
}
