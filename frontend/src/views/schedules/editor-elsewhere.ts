/**
 * What both slideshow editors do about a record that changed elsewhere while they were open: a save writes only what the
 * person changed, and a slideshow deleted or switched off meanwhile is said in words above the buttons.
 */
import { html, nothing, type TemplateResult } from "lit";
import "../../components/af-notice";
import { t } from "../../i18n";
import "./conditions-strings";

/** A value as text, so two values are the same when their texts are: the lists in the order they are shown, exceptions included. */
export function signature(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
}

/** Fields that only make sense together: a change to one of them takes all of the person's. */
const TOGETHER = [
  ["album_id", "album_ids"],
  ["rules", "outside"],
  ["target_type", "target_id"],
  ["mode", "enabled"],
];

/** The stored record as it is now (`theirs`) with what the person changed since `base` (`mine`) on top. */
export function rebase<T extends object>(base: T, mine: T, theirs: T): T {
  const [from, to] = [base, mine] as unknown as Record<string, unknown>[];
  const changed = new Set(Object.keys({ ...from, ...to }).filter((k) => signature(from![k]) !== signature(to![k])));
  for (const group of TOGETHER) if (group.some((k) => changed.has(k))) for (const k of group) changed.add(k);
  const out = { ...theirs } as Record<string, unknown>;
  for (const k of changed) if (k in to!) out[k] = to![k];
  return out as T;
}

export function renderElsewhere(gone: boolean, off: boolean): TemplateResult | typeof nothing {
  const words = gone ? t("elsewhere.gone") : off ? t("elsewhere.off") : "";
  return words ? html`<af-notice class="elsewhere" role="alert" tone=${gone ? "warning" : "neutral"} text=${words}></af-notice>` : nothing;
}
