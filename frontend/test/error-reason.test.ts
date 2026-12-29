import { afterEach, describe, expect, it, vi } from "vitest";
import type { HassLike } from "../src/api/contract";
import { errorMessage, errorReason, type Store } from "../src/data/store";
import { uploadFiles } from "../src/data/upload-files";
import { wallPhotoError } from "../src/views/onboarding/ob-own-photo";
import "../src/views/onboarding/strings";
import { ApiError } from "../src/data/transport";
import { createWsTransport, wsError } from "../src/data/ws";
import strings from "../../custom_components/artframe_studio/strings.json";
import { uploadErrorText } from "../src/data/upload-errors";
import de from "../src/i18n/de.json";
import en from "../src/i18n/en.json";
import { formatNumber, setLanguage } from "../src/i18n";

afterEach(() => setLanguage("de"));

/** A Home Assistant websocket error as `callWS` rejects with it (HomeAssistantError with a translation key). */
const haError = (key: string, placeholders?: Record<string, string>): Record<string, unknown> => ({
  code: "home_assistant_error",
  message: `English text for ${key}`,
  translation_key: key,
  translation_domain: "artframe_studio",
  ...(placeholders ? { translation_placeholders: placeholders } : {}),
});

describe("websocket errors carry their translation (E2)", () => {
  it("wsError keeps code and message and adds key, domain and placeholders", () => {
    const err = wsError(haError("api_error", { error: "429" }));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("home_assistant_error");
    expect(err.message).toBe("English text for api_error");
    expect(err.translation).toEqual({ key: "api_error", domain: "artframe_studio", placeholders: { error: "429" } });
  });

  it("an error without a key keeps the old shape", () => {
    const err = wsError({ code: "not_found", message: "Unknown image" });
    expect(err.translation).toBeUndefined();
    expect(errorMessage(err)).toBe("Unknown image");
  });

  it("the transport rejects with the translated ApiError", async () => {
    const hass = { callWS: () => Promise.reject(haError("image_not_found")) } as unknown as HassLike;
    const error = await createWsTransport(() => hass)
      .call("artframe_studio/library/update" as never, {} as never)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).translation?.key).toBe("image_not_found");
  });

  it("the transport's own fallbacks follow the panel language", async () => {
    setLanguage("de");
    const error = await createWsTransport(() => ({}) as HassLike)
      .call("artframe_studio/library/update" as never, {} as never)
      .catch((e: unknown) => e);
    expect((error as ApiError).message).toBe(de["transport.notReady"]);
    expect((error as ApiError).code).toBe("not_ready");
    setLanguage("en");
    expect(wsError({}).message).toBe("The request failed.");
  });
});

describe("errorReason", () => {
  it("maps a known key to the German dictionary text", () => {
    setLanguage("de");
    const err = wsError(haError("image_not_found"));
    expect(errorReason(err)).toBe(de["err.image_not_found"]);
    expect(errorReason(err)).toBe("Dieses Bild ist nicht in der Bibliothek.");
  });

  it("fills the placeholders the backend sends", () => {
    setLanguage("de");
    expect(errorReason(wsError(haError("api_error", { error: "Zeitüberschreitung" })))).toBe(de["err.api_error"].replace("{error}", "Zeitüberschreitung"));
  });

  it("groups the quantities the backend sends like every other number, and leaves names alone", () => {
    const over = wsError(haError("budget_exceeded", { projected: "5200", limit: "4500" }));
    setLanguage("de");
    expect(errorReason(over)).toContain(`etwa ${formatNumber(5200)} Abrufe`);
    expect(errorReason(over)).toContain(`nur ${formatNumber(4500)} übrig`);
    expect(errorReason(over)).not.toMatch(/5200|4500/);
    setLanguage("en");
    expect(errorReason(over)).toContain("about 5,200 requests");
    expect(errorReason(wsError(haError("album_name_taken", { name: "2024" })))).toContain("named 2024.");
  });

  it("never shows the backend's English: an unknown key or code gets the general sentence", () => {
    setLanguage("de");
    expect(errorReason(wsError(haError("no_such_key_anywhere")))).toBe(de["err.unknown"]);
    expect(errorReason(new ApiError("plain", "x"))).toBe(de["err.unknown"]);
    expect(errorReason(new Error("boom"))).toBe(de["err.unknown"]);
    expect(errorReason("text")).toBe(de["err.unknown"]);
  });

  it("reads the sentence of a websocket code", () => {
    setLanguage("de");
    expect(errorReason(wsError({ code: "unauthorized", message: "Unauthorized" }))).toBe(de["err.code.unauthorized"]);
    expect(errorReason(wsError({ code: "not_ready", message: "Art Frame Studio is starting" }))).toBe(de["err.code.not_ready"]);
  });

  it("keeps a sentence the panel wrote itself", async () => {
    setLanguage("de");
    expect(errorReason(wsError({ code: 3 }))).toBe(de["transport.requestFailed"]);
    const error = await createWsTransport(() => ({}) as HassLike)
      .call("artframe_studio/library/update" as never, {} as never)
      .catch((e: unknown) => e);
    expect(errorReason(error)).toBe(de["transport.notReady"]);
  });

  it("gives an upload without a sentence of its own the same treatment", () => {
    setLanguage("de");
    expect(uploadErrorText(new ApiError("too_long", "too_long"))).toBe(de["err.code.too_long"]);
    expect(uploadErrorText(new ApiError("Image too big", "brand_new_code"))).toBe(de["err.unknown"]);
    expect(uploadErrorText(wsError(haError("image_not_found")))).toBe(de["err.image_not_found"]);
  });
});

describe("a reason inside a longer sentence", () => {
  const timeout = new ApiError("Timeout", "timeout");

  it("brings no second full stop into the brackets of a failed upload", async () => {
    setLanguage("de");
    expect(wallPhotoError(timeout).text).toContain("Versuch es noch einmal). Versuch es noch einmal.");
    const toast = vi.fn();
    const store = { actions: { upload: () => Promise.reject(timeout) }, toast } as unknown as Store;
    await uploadFiles(store, [new File(["x"], "a.jpg", { type: "image/jpeg" })], undefined);
    expect(toast.mock.calls[0]![0]).toContain("a.jpg (Die Antwort hat zu lange gedauert. Versuch es noch einmal)");
  });
});

describe("no backend English in the panel (G7-1)", () => {
  /** Keys of strings.json that no websocket command raises: setup texts, media, logbook and repair words, service summaries. */
  const notForThePanel = (key: string): boolean => /^(setup_|media_|logbook_|repair_|frames_)|_some_done$|^store_too_new$/.test(key);
  const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);

  it("has a sentence in both languages for every exception key, with only the backend's placeholders", () => {
    const keys = Object.entries(strings.exceptions).filter(([key]) => !notForThePanel(key));
    for (const [key, { message }] of keys) {
      for (const dictionary of [de, en] as Record<string, string>[]) {
        const text = dictionary[`err.${key}`];
        expect(text, key).toBeTruthy();
        for (const name of placeholders(text!)) expect(placeholders(message), key).toContain(name);
      }
    }
  });

  it("shows no technical error text anywhere a person reads", () => {
    const sources = import.meta.glob(["../src/views/**/*.ts", "../src/components/*.ts", "../src/editor/engine.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThan(100);
    const offenders = Object.entries(sources)
      // lib-import only remembers that browsing failed; it shows its own sentence
      .filter(([path, text]) => !path.endsWith("lib-import.ts") && /errorMessage\(|\b(err|e|error)\.message\b/.test(text))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});
