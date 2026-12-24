import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { dictionaries, setLanguage, t } from "../src/i18n";
import { LIBRARY_STRINGS } from "../src/views/library/strings";

const NBSP = " ";
const holders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** Keys of the library states, per state id (C, D and L2). */
const STATES: Record<string, string[]> = {
  C1: ["lib.empty.all", "lib.empty.allText", "lib.empty.allFormats", "lib.empty.allFormatsTouch", "lib.empty.allUpload", "lib.drop.release"],
  C2: ["lib.empty.albumNamed", "lib.empty.albumNamedText", "lib.empty.albumNamedHint", "lib.empty.albumFill"],
  C3: ["lib.rail.none"],
  C4: ["lib.albums.allEmpty.one", "lib.albums.allEmpty.other", "lib.albums.allEmptyAction"],
  C5: ["lib.empty.search", "lib.empty.searchText", "lib.searchClear"],
  C6: ["lib.empty.imports", "lib.empty.importsText", "lib.empty.toAll"],
  C1s: ["lib.empty.upload", "lib.empty.uploadText", "lib.empty.media", "lib.empty.mediaText"],
  C7: ["lib.empty.filter", "lib.empty.filterText", "lib.empty.filterReset"],
  C8: ["lib.empty.trash", "lib.empty.trashText", "lib.empty.toAll"],
  C9: ["lib.error", "lib.errorText"],
  C10: ["lib.viewer.missing", "lib.viewer.missingText", "lib.viewer.toLibrary"],
  C11: ["lib.viewer.trashed", "lib.viewer.trashedText.one", "lib.viewer.trashedText.other"],
  C12: [
    "lib.upload.rejected.one",
    "lib.upload.rejected.other",
    "lib.upload.rejectedText.one",
    "lib.upload.rejectedText.other",
    "lib.upload.rejectedAction",
    "lib.upload.reason.size",
    "lib.upload.reason.type",
    "lib.upload.reason.pixels",
  ],
  C13: ["lib.drop.invalid", "lib.drop.invalidText"],
  C14: ["lib.diskFull", "lib.diskFullText", "lib.diskFullAction"],
  C15: ["lib.send.noFrames", "lib.send.noFramesText.one", "lib.send.noFramesText.other", "lib.send.noFramesAction"],
  D1: ["lib.import.empty", "lib.import.emptyText", "lib.import.emptyAction"],
  D2: ["lib.import.folderEmpty", "lib.import.folderEmptyText", "lib.import.folderEmptyAction"],
  D3: ["lib.import.noBytes", "lib.import.noBytesText", "lib.import.noBytesAction"],
  D4: ["lib.import.error", "lib.import.errorText"],
  L2: ["load.library"],
};

/** Exact wording of every library key (nbsp as \u00a0). A reworded text fails here on purpose. */
const EXACT: Record<"de" | "en", Record<string, string>> = {
  de: {
    "lib.albums.allEmpty.one": "Dein Album ist leer. Diashows zeigen nur Bilder aus einem Album.",
    "lib.albums.allEmpty.other": "Deine {n}\u00a0Alben sind leer. Diashows zeigen nur Bilder aus einem Album.",
    "lib.albums.allEmptyAction": "Bilder für ein Album auswählen",
    "lib.diskFull": "Kein Platz mehr für neue Bilder",
    "lib.diskFullAction": "Papierkorb öffnen",
    "lib.diskFullText": "Auf dem Datenträger von Home Assistant sind nur noch {free} frei. Leere den Papierkorb oder schaffe auf dem System Platz.",
    "lib.drop.invalid": "Hier landen nur Bilder",
    "lib.drop.invalidText": "Diese Dateien sind keine Bilder. Möglich sind JPEG, PNG, HEIC und WebP.",
    "lib.drop.release": "Loslassen zum Hochladen",
    "lib.empty.albumFill": "Aus der Bibliothek hinzufügen",
    "lib.empty.albumNamed": "Noch nichts in {name}",
    "lib.empty.albumNamedHint": "Du kannst Bilder auch auf die Seite ziehen.",
    "lib.empty.albumNamedText": "Eine Diashow kann Bilder aus diesem Album zeigen. Füge welche aus deiner Bibliothek hinzu.",
    "lib.empty.all": "Noch keine Bilder",
    "lib.empty.allFormats": "Oder Dateien auf die Seite ziehen. JPEG, PNG, HEIC oder WebP bis 40\u00a0MB",
    "lib.empty.allFormatsTouch": "JPEG, PNG, HEIC oder WebP bis 40\u00a0MB",
    "lib.empty.allText": "Deine Bilder liegen hier in Home Assistant, ohne die Grenze von 10\u00a0Bildern pro Rahmen.",
    "lib.empty.allUpload": "Bilder hochladen",
    "lib.empty.filter": "Kein Bild passt zu beiden Filtern",
    "lib.empty.filterReset": "Filter zurücksetzen",
    "lib.empty.filterText": "{format} und Album {album} ergeben zusammen nichts. Nimm einen Filter heraus.",
    "lib.empty.imports": "Noch keine Bilder von den Rahmen",
    "lib.empty.importsText": "Sobald ein Rahmen ein Bild meldet, das nicht in der Bibliothek ist, liegt hier eine geschützte Kopie davon.",
    "lib.empty.media": "Noch nichts aus Medien importiert",
    "lib.empty.mediaText": "Bilder aus den Medien von Home Assistant kommen als Kopie hierher. Das Original bleibt, wo es ist.",
    "lib.empty.upload": "Noch nichts hochgeladen",
    "lib.empty.uploadText": "Fotos vom Rechner oder Handy liegen hier. Von hier gehen sie auf jeden Rahmen.",
    "lib.empty.search": "Keine Bilder zu „{q}“",
    "lib.empty.searchText": "Gesucht wird in Titeln, Dateinamen, Alben, Fotografen und Rahmennamen. Prüfe die Schreibweise oder nimm weniger Wörter.",
    "lib.empty.toAll": "Zu allen Bildern",
    "lib.empty.trash": "Der Papierkorb ist leer",
    "lib.empty.trashText": "Was du löschst, liegt hier 30\u00a0Tage. Bis dahin kannst du es wiederherstellen.",
    "lib.error": "Die Bibliothek ließ sich nicht laden",
    "lib.errorText": "Home Assistant hat nicht rechtzeitig geantwortet. Deine Bilder sind nicht betroffen.",
    "lib.import.empty": "Keine Bildquelle in Home Assistant",
    "lib.import.emptyAction": "Medien öffnen",
    "lib.import.emptyText": "Hier erscheinen Medienquellen mit Bildern, etwa der Ordner media. Lege in Home Assistant einen Medienordner an.",
    "lib.import.error": "Der Ordner ließ sich nicht laden",
    "lib.import.errorText": "Die Medienquelle hat nicht geantwortet.",
    "lib.import.folderEmpty": "In „{folder}“ liegen keine Bilder",
    "lib.import.folderEmptyAction": "Eine Ebene höher",
    "lib.import.folderEmptyText": "Der Ordner ist leer oder enthält nur andere Dateien.",
    "lib.import.noBytes": "Diese Quelle gibt keine Bilddaten heraus",
    "lib.import.noBytesAction": "Andere Quelle wählen",
    "lib.import.noBytesText": "Home Assistant listet die Bilder, liefert die Dateien aber nicht aus.",
    "lib.import.noneInFolder": "Keines im Ordner",
    "lib.rail.none": "Noch keine Alben. Ein Album sammelt Bilder für eine Diashow.",
    "lib.searchClear": "Suche löschen",
    "lib.send.noFrames": "Gerade kann kein Rahmen Bilder empfangen",
    "lib.send.noFramesAction": "Erneut prüfen",
    "lib.send.noFramesText.one": "Der Rahmen ist seit {time} offline. Sobald er sich meldet, kannst du hier senden.",
    "lib.send.noFramesText.other": "Alle {n}\u00a0Rahmen sind seit {time} offline. Sobald einer sich meldet, kannst du hier senden.",
    "lib.upload.reason.pixels": "Mehr als {mp}\u00a0Megapixel",
    "lib.upload.reason.size": "Größer als {size}",
    "lib.upload.reason.type": "Kein Bild ({type})",
    "lib.upload.rejected.one": "Datei nicht hochgeladen",
    "lib.upload.rejected.other": "{failed} von {total}\u00a0Dateien nicht hochgeladen",
    "lib.upload.rejectedAction": "Andere Dateien wählen",
    "lib.upload.rejectedText.one": "Das andere ist angekommen und steht vorn in der Bibliothek.",
    "lib.upload.rejectedText.other": "Die anderen {n} sind angekommen und stehen vorn in der Bibliothek.",
    "lib.viewer.missing": "Bild nicht gefunden",
    "lib.viewer.missingText": "Es wurde endgültig gelöscht oder der Link ist veraltet. Alle anderen Bilder findest du in der Bibliothek.",
    "lib.viewer.toLibrary": "Zur Bibliothek",
    "lib.viewer.trashed": "Dieses Bild liegt im Papierkorb",
    "lib.viewer.trashedText.one": "Du hast es am {date} gelöscht. Noch {n}\u00a0Tag lässt es sich wiederherstellen.",
    "lib.viewer.trashedText.other": "Du hast es am {date} gelöscht. Noch {n}\u00a0Tage lässt es sich wiederherstellen.",
    "load.library": "Bilder werden geladen",
  },
  en: {
    "lib.albums.allEmpty.one": "Your album is empty. Slideshows only show images from an album.",
    "lib.albums.allEmpty.other": "Your {n} albums are empty. Slideshows only show images from an album.",
    "lib.albums.allEmptyAction": "Pick images for an album",
    "lib.diskFull": "No room left for new images",
    "lib.diskFullAction": "Open the trash",
    "lib.diskFullText": "Home Assistant's disk has only {free} left. Empty the trash or free space on the system.",
    "lib.drop.invalid": "Only images land here",
    "lib.drop.invalidText": "These files are not images. JPEG, PNG, HEIC and WebP work.",
    "lib.drop.release": "Release to upload",
    "lib.empty.albumFill": "Add from the library",
    "lib.empty.albumNamed": "Nothing in {name} yet",
    "lib.empty.albumNamedHint": "You can also drag images onto the page.",
    "lib.empty.albumNamedText": "A slideshow can show images from this album. Add some from your library.",
    "lib.empty.all": "No images yet",
    "lib.empty.allFormats": "Or drop files on the page. JPEG, PNG, HEIC or WebP up to 40 MB",
    "lib.empty.allFormatsTouch": "JPEG, PNG, HEIC or WebP up to 40 MB",
    "lib.empty.allText": "Your images live here in Home Assistant, without a frame's limit of 10.",
    "lib.empty.allUpload": "Upload images",
    "lib.empty.filter": "No image matches both filters",
    "lib.empty.filterReset": "Reset the filters",
    "lib.empty.filterText": "{format} and album {album} together match nothing. Remove one filter.",
    "lib.empty.imports": "No images from the frames yet",
    "lib.empty.importsText": "Once a frame reports an image that is not in the library, a protected copy of it lands here.",
    "lib.empty.media": "Nothing imported from media yet",
    "lib.empty.mediaText": "Images from Home Assistant media arrive here as a copy. The original stays where it is.",
    "lib.empty.upload": "Nothing uploaded yet",
    "lib.empty.uploadText": "Photos from your computer or phone live here. From here they go to any frame.",
    "lib.empty.search": "No images for “{q}”",
    "lib.empty.searchText": "The search looks at titles, file names, albums, photographers and frame names. Check the spelling or use fewer words.",
    "lib.empty.toAll": "Go to all images",
    "lib.empty.trash": "The trash is empty",
    "lib.empty.trashText": "Whatever you delete stays here for 30 days. Until then you can restore it.",
    "lib.error": "The library could not be loaded",
    "lib.errorText": "Home Assistant did not answer in time. Your images are not affected.",
    "lib.import.empty": "No image source in Home Assistant",
    "lib.import.emptyAction": "Open media",
    "lib.import.emptyText": "Media sources with images show up here, such as the media folder. Set up a media folder in Home Assistant.",
    "lib.import.error": "The folder could not be loaded",
    "lib.import.errorText": "The media source did not answer.",
    "lib.import.folderEmpty": "There are no images in “{folder}”",
    "lib.import.folderEmptyAction": "Up one level",
    "lib.import.folderEmptyText": "The folder is empty or holds other files only.",
    "lib.import.noBytes": "This source hands out no image data",
    "lib.import.noBytesAction": "Choose another source",
    "lib.import.noBytesText": "Home Assistant lists the images but does not deliver the files.",
    "lib.import.noneInFolder": "None in folder",
    "lib.rail.none": "No albums yet. An album collects images for a slideshow.",
    "lib.searchClear": "Clear the search",
    "lib.send.noFrames": "No frame can receive images right now",
    "lib.send.noFramesAction": "Check again",
    "lib.send.noFramesText.one": "The frame has been offline since {time}. As soon as it checks in, you can send here.",
    "lib.send.noFramesText.other": "All {n} frames have been offline since {time}. As soon as one checks in, you can send here.",
    "lib.upload.reason.pixels": "More than {mp} megapixels",
    "lib.upload.reason.size": "Larger than {size}",
    "lib.upload.reason.type": "Not an image ({type})",
    "lib.upload.rejected.one": "File not uploaded",
    "lib.upload.rejected.other": "{failed} of {total} files not uploaded",
    "lib.upload.rejectedAction": "Choose other files",
    "lib.upload.rejectedText.one": "The other one arrived and comes first in the library.",
    "lib.upload.rejectedText.other": "The other {n} arrived and come first in the library.",
    "lib.viewer.missing": "Image not found",
    "lib.viewer.missingText": "It was deleted for good or the link is out of date. All other images are in the library.",
    "lib.viewer.toLibrary": "Go to the library",
    "lib.viewer.trashed": "This image is in the trash",
    "lib.viewer.trashedText.one": "You deleted it on {date}. It can be restored for {n} more day.",
    "lib.viewer.trashedText.other": "You deleted it on {date}. It can be restored for {n} more days.",
    "load.library": "Loading images",
  },
};

describe("empty-states-library-copy", () => {
  for (const [id, keys] of Object.entries(STATES)) {
    it(`${id}: every key has de and en with the same placeholders`, () => {
      for (const key of keys) {
        const de = LIBRARY_STRINGS.de[key];
        const en = LIBRARY_STRINGS.en[key];
        expect(de, `de ${key}`).toBeTruthy();
        expect(en, `en ${key}`).toBeTruthy();
        expect(holders(de!), key).toEqual(holders(en!));
        expect(dictionaries.de[key]).toBe(de);
      }
    });
  }

  it("C1: formats line and headline", () => {
    expect(LIBRARY_STRINGS.de["lib.empty.all"]).toBe("Noch keine Bilder");
    expect(LIBRARY_STRINGS.de["lib.empty.allFormats"]).toBe(`Oder Dateien auf die Seite ziehen. JPEG, PNG, HEIC oder WebP bis 40${NBSP}MB`);
    expect(LIBRARY_STRINGS.de["lib.empty.allFormatsTouch"]).not.toMatch(/ziehen/);
  });

  it("C5: the search action reads Suche löschen", () => {
    expect(LIBRARY_STRINGS.de["lib.searchClear"]).toBe("Suche löschen");
    expect(LIBRARY_STRINGS.en["lib.searchClear"]).toBe("Clear the search");
  });

  it("C12: placeholders carry the numbers, the count binds to its noun", () => {
    setLanguage("de");
    expect(t("lib.upload.rejected", { failed: 3, total: 8, n: 8 })).toBe(`3 von 8${NBSP}Dateien nicht hochgeladen`);
    expect(t("lib.upload.rejected", { failed: 1, total: 1, n: 1 })).toBe("Datei nicht hochgeladen");
    expect(t("lib.upload.rejectedText", { n: 5 })).toBe("Die anderen 5 sind angekommen und stehen vorn in der Bibliothek.");
    setLanguage("en");
    expect(t("lib.upload.rejected", { failed: 3, total: 8, n: 8 })).toBe("3 of 8 files not uploaded");
    expect(t("lib.upload.rejected", { failed: 1, total: 1, n: 1 })).toBe("File not uploaded");
  });

  it("C4, C11, C15: plural forms follow the count", () => {
    setLanguage("de");
    expect(t("lib.albums.allEmpty", { n: 3 })).toBe(`Deine 3${NBSP}Alben sind leer. Diashows zeigen nur Bilder aus einem Album.`);
    expect(t("lib.albums.allEmpty", { n: 1 })).toMatch(/^Dein Album ist leer/);
    expect(t("lib.viewer.trashedText", { n: 22, date: "3. Dezember" })).toBe(`Du hast es am 3. Dezember gelöscht. Noch 22${NBSP}Tage lässt es sich wiederherstellen.`);
    expect(t("lib.send.noFramesText", { n: 4, time: "13:58" })).toBe(`Alle 4${NBSP}Rahmen sind seit 13:58 offline. Sobald einer sich meldet, kannst du hier senden.`);
    setLanguage("en");
  });

  it("D2: the folder name is a placeholder", () => {
    setLanguage("de");
    expect(t("lib.import.folderEmpty", { folder: "Urlaub" })).toBe("In „Urlaub“ liegen keine Bilder");
    expect(LIBRARY_STRINGS.de["lib.import.noneInFolder"]).toBe("Keines im Ordner");
    setLanguage("en");
  });

  it("L2: loading headline", () => {
    expect(LIBRARY_STRINGS.de["load.library"]).toBe("Bilder werden geladen");
    expect(LIBRARY_STRINGS.en["load.library"]).toBe("Loading images");
  });

  it("copy rules: the glossary word Bibliothek, no exclamation mark", () => {
    for (const text of Object.values(LIBRARY_STRINGS.de)) {
      expect(text).not.toMatch(/Mediathek|!/);
    }
  });

  it("every library key keeps its exact wording in de and en", () => {
    for (const lang of ["de", "en"] as const) {
      for (const [key, text] of Object.entries(EXACT[lang])) expect(LIBRARY_STRINGS[lang][key], `${lang} ${key}`).toBe(text);
    }
  });

  it("a text the view renders without params holds no placeholder", () => {
    const view = readFileSync(new URL("../src/views/library/library-view.ts", import.meta.url), "utf8");
    const bare = [...view.matchAll(/\bt\("([\w.]+)"\)/g)].map((m) => m[1] ?? "");
    expect(bare).toContain("lib.empty.allText");
    expect(bare).toContain("lib.empty.trashText");
    for (const lang of ["de", "en"] as const) {
      for (const key of bare) {
        const text = LIBRARY_STRINGS[lang][key];
        if (text !== undefined) expect(text, `${lang} ${key}`).not.toMatch(/\{\w+\}/);
      }
    }
  });

  it("copy rules: no dashes, no comma next to und, real umlauts (check-copy.mjs)", () => {
    for (const text of Object.values(LIBRARY_STRINGS.de)) {
      expect(text).not.toMatch(/[\u2013\u2014]| - |, und|und,/);
    }
    const script = new URL("../scripts/check-copy.mjs", import.meta.url);
    expect(execFileSync("node", [script.pathname], { encoding: "utf8" })).toMatch(/ 0 problems/);
  });
});

describe("library strings no longer referenced", () => {
  it("keeps no per-frame offline note key (the send sheet states it once, above the rows)", () => {
    expect(Object.keys(LIBRARY_STRINGS.de)).not.toContain("lib.send.offlineSince");
    expect(Object.keys(LIBRARY_STRINGS.en)).not.toContain("lib.send.offlineSince");
  });
});
