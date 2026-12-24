/**
 * The day form of "Passend" keeps its draft in `af-own-days`. This is how the slideshow editor around it knows about that
 * draft: it counts as unsaved, the sheet's Save writes it first, and it outlives a change of the mode.
 */
import type { LitElement } from "lit";
import { t } from "../../i18n";
import "../frames/shows-strings";
import "./fitting-strings";
import type { AfOwnDays } from "./own-days";

export class OwnDaysGuard {
  private form: AfOwnDays | null = null;
  /** Why the last save kept the sheet open, "" once the day is saved or given up. */
  message = "";

  constructor(host: LitElement) {
    host.addEventListener("af-day-form", (e) => {
      e.stopPropagation();
      const next = (e as CustomEvent<AfOwnDays>).detail;
      // the block was away (another mode): the new form goes on where the old one stood
      if (this.form && this.form !== next && this.form.isPending()) next.adopt(this.form);
      this.form = next;
    });
    host.addEventListener("af-day-settled", (e) => {
      e.stopPropagation();
      if (!this.message) return;
      this.message = "";
      host.requestUpdate();
    });
  }

  isDirty(): boolean {
    return this.form?.isPending() ?? false;
  }

  reset(): void {
    this.message = "";
    this.form?.reset();
  }

  /** Save a started day. False when the sheet must stay, and `message` says why. */
  async commit(): Promise<boolean> {
    this.message = "";
    if (!this.form || (await this.form.commit())) return true;
    // complete but still here: deleted elsewhere or the write was refused, so nothing is missing to fill in
    this.message = t(this.form.isComplete() ? "days.pending.unsaved" : "days.pending.unfinished", { mode: t("shows.mode.fitting") });
    return false;
  }
}
