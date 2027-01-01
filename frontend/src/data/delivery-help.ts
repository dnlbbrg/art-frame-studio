import type { HelpKey } from "./help";

/** The guide topic of a job: what its phase means, or why it failed. */
export function deliveryHelp(phase: string, error: string | null = null): HelpKey {
  switch (phase) {
    case "queued":
    case "preparing":
    case "uploading":
      return "help.send.phases";
    case "backing_up":
    case "evicting":
      return "help.frame.full";
    case "confirming":
      return "help.send.confirm";
    case "shown":
      return "help.send.timing";
    case "replaced":
      return "help.send.replaced";
    case "unconfirmed":
      return "help.send.unconfirmed";
    case "expired":
      return "help.send.expired";
    case "cancelled":
      return "help.send.cancel";
    case "failed":
      if (error === "frame_full" || error === "only_kept") return "help.repair.frameFull";
      if (error === "variant_too_large") return "help.send.tooLarge";
      if (error === "disk_full") return "help.repair.storageLow";
      return "help.send.notShown";
    default:
      return "help.send.phases";
  }
}
