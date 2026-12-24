import { describe, expect, it } from "vitest";
import type { DeliveryEntry } from "../src/api/contract";
import { failureReason, phaseText } from "../src/data/delivery";
import { ApiError, PanelError } from "../src/data/transport";
import { problemText, uploadErrorText } from "../src/data/upload-errors";
import { setLanguage, t } from "../src/i18n";

describe("upload size messages", () => {
  it("names every size problem with its number", () => {
    setLanguage("de");
    expect(problemText({ code: "size" })).toBe("Auch verkleinert größer als 40 MB");
    expect(problemText({ code: "too_large" })).toBe("Größer als 40 MB");
    expect(problemText({ code: "too_many_pixels", mp: 196 })).toBe("196 Megapixel, erlaubt sind höchstens 80");
    expect(problemText({ code: "too_many_pixels" })).toBe("Mehr als 80 Megapixel");
    expect(problemText({ code: "unsupported_format", format: "TIFF" })).toBe("Das Format TIFF wird nicht unterstützt");
    expect(problemText({ code: "disk_full" })).toMatch(/zu wenig Platz/);
    expect(problemText({ code: "heic" })).toMatch(/HEIC/);
  });

  it("gives the toasts the same sentence as the grid", () => {
    setLanguage("en");
    expect(uploadErrorText(new ApiError("disk_full", "disk_full"))).toBe("There is not enough free space on the server. The picture was not saved.");
    expect(uploadErrorText(new PanelError("Network error", "network"))).toBe("Network error");
  });
});

describe("local delivery failures", () => {
  const failed = (error: string): DeliveryEntry => ({ phase: "failed", error, updated_at: "2026-12-11T10:00:00Z" }) as DeliveryEntry;
  const ctx = { frameName: "Flur", frameOnline: true, stats: null, nowMs: 0, clock: () => "10:00" };

  it("never read like a cloud refusal", () => {
    setLanguage("de");
    const cloud = t("phase.failed.text", { reason: "" }).split(":")[0]!;
    for (const error of ["variant_too_large", "disk_full", "unreachable"]) {
      expect(phaseText(failed(error), ctx)).not.toContain(cloud);
      expect(phaseText(failed(error), ctx)).toBe(failureReason(error, "Flur"));
    }
    expect(phaseText(failed("variant_too_large"), ctx)).toBe("Das Bild ließ sich nicht klein genug für den Rahmen speichern. Es wurde nichts gesendet.");
    expect(phaseText(failed("unreachable"), ctx)).toBe("Die SwitchBot-Cloud war nicht erreichbar. Es wurde nichts gesendet. Flur zeigt weiter das vorige Bild.");
  });

  it("still quote a reason the cloud gave", () => {
    setLanguage("de");
    expect(phaseText(failed("190: image is invalid"), ctx)).toBe("Die SwitchBot-Cloud hat das Bild nicht angenommen: 190: image is invalid. Flur zeigt weiter das vorige Bild.");
  });
});
