/**
 * What a running editor hands to the one mounted in its place (a live language switch): the edit, its history
 * and where the person was.
 */
import { dictionaries, t } from "../i18n";
import type { Draft } from "./drafts";
import type { Recipe } from "./recipe";
import type { Guide, Step, Tool, View } from "./types";

/** The part of the editor state that carries over. */
export interface Kept {
  rec: Recipe;
  saved: Recipe;
  sessionStart: Recipe;
  rev: number;
  auto: { on: boolean; prev: number };
  hist: Step[];
  hi: number;
  tool: Tool;
  target: string;
  view: View;
  divider: number;
  guide: Guide;
  safe: boolean;
  singleKeys: boolean;
  nItem: Record<Tool, string>;
  perspAxis: "pv" | "ph";
  seenProof: boolean;
  tipShown: boolean;
}

export interface Resume extends Kept {
  /** Ids of the ticked frames. */
  sends: string[];
  /** The older draft the banner still offers. */
  offered: Draft | null;
}

/** A history label is stored as words: find its key in either language and write it in the current one. */
function relabel(label: string): string {
  const key = Object.keys(dictionaries.de).find((k) => k.startsWith("studio.") && (dictionaries.de[k] === label || dictionaries.en[k] === label));
  return key ? t(key) : label;
}

export function pick(s: Kept): Kept {
  const { rec, saved, sessionStart, rev, auto, hi, tool, target, view, divider, guide, safe, singleKeys, nItem, perspAxis, seenProof, tipShown } = s;
  const hist = s.hist.map((step) => ({ ...step, label: relabel(step.label) }));
  return { rec, saved, sessionStart, rev, auto, hist, hi, tool, target, view, divider, guide, safe, singleKeys, nItem, perspAxis, seenProof, tipShown };
}
