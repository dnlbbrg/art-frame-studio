/** The banner that offers an unsaved edit from an earlier visit: restore it or throw it away. */
import { clearDraft, type Draft } from "./drafts";
import { same, type Recipe } from "./recipe";
import type { Step } from "./types";

/** What the offer needs from the editor. */
export interface OfferHost {
  id: string;
  banner: HTMLElement;
  text: HTMLElement;
  state: { rec: Recipe; rev: number; hist: Step[]; hi: number };
  settle(): void;
  applyRec(rec: Recipe): void;
  /** One undo step for the recipe as it is. */
  step(label: string): void;
  /** The restored history is in place: bring the save slot and the chrome up to date. */
  synced(): void;
  isDirty(): boolean;
  keepDraft(): void;
}

export class DraftOffer {
  /** The offered draft; while it shows, a clean editor keeps the stored one. */
  offered: Draft | null = null;

  constructor(private readonly host: OfferHost) {}

  show(draft: Draft, message: string): void {
    this.offered = draft;
    this.host.text.textContent = message;
    this.host.banner.hidden = false;
  }

  close(): void {
    this.offered = null;
    this.host.banner.hidden = true;
  }

  /** Restoring never takes an edit of this visit away: with one, the draft becomes a new step on top of it. */
  restore(label: string): boolean {
    const d = this.offered;
    if (!d) return false;
    const h = this.host;
    h.settle();
    this.close();
    const s = h.state;
    const edited = s.hist.length > 1;
    // Save against the revision the draft was made on: if someone saved since, Fertig ends in the
    // named conflict dialog instead of overwriting their change.
    if (d.baseRev !== s.rev) s.rev = d.baseRev;
    h.applyRec(d.rec);
    const hi = d.hi ?? -1;
    if (!edited && d.hist?.length && hi >= 0 && hi < d.hist.length && same(d.hist[hi]!.rec, d.rec)) {
      s.hist = d.hist as Step[];
      s.hi = hi;
      h.synced();
    } else h.step(label);
    return true;
  }

  /** The old draft goes; an unsaved edit of this visit stays protected by its own. */
  discard(): void {
    this.close();
    if (this.host.isDirty()) this.host.keepDraft();
    else clearDraft(this.host.id);
  }
}
