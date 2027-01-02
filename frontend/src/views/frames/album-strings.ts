/**
 * Copy of the pictures on a frame: their menu, the question before one goes and the notices under the strip.
 * Spread into the dictionaries of `strings.ts`; German with real umlauts, du, sentence case, no dashes as punctuation.
 */
const STRINGS: Record<string, [de: string, en: string]> = {
  "frames.album.trashed.single": ["Ein Bild liegt im Papierkorb, ist aber noch auf dem Rahmen.", "One picture is in the trash but still on the frame."],
  "frames.album.trashed.several": ["{n} Bilder liegen im Papierkorb, sind aber noch auf dem Rahmen.", "{n} pictures are in the trash but still on the frame."],
  "frames.album.more": ["Mehr zu {name}", "More for {name}"],
  "frames.album.onDisplay": ["Wird gerade angezeigt. Schick zuerst ein anderes Bild.", "On display right now. Send another picture first."],
  "frames.album.pending": ["Wird beim nächsten Aufwachen entfernt", "Removed when the frame next wakes up"],
  "frames.album.deleteOne": ["Dieses Bild von {frame} löschen?", "Delete this picture from {frame}?"],
  "frames.album.deleteMany": ["{n} Bilder von {frame} löschen?", "Delete {n} pictures from {frame}?"],
  "frames.album.deleteText": ["Vorher prüfen wir die Kopie in der Bibliothek. Dort bleibt das Bild erhalten.", "First we check the copy in the library. The picture stays there."],
  "frames.album.deleteTextMany": ["Vorher prüfen wir die Kopien in der Bibliothek. Dort bleiben die Bilder erhalten.", "First we check the copies in the library. The pictures stay there."],
  "frames.album.deleteTrashed": ["Auch vom Rahmen löschen", "Delete from the frame too"],
  "frames.album.deleting": ["Löscht {done} von {n}", "Deleting {done} of {n}"],
  "frames.album.deletingOne": ["Prüft die Kopie und löscht", "Checking the copy and deleting"],
  "frames.album.keep": ["Auf diesem Rahmen behalten", "Keep on this frame"],
  "frames.album.allow": ["Löschen erlauben", "Allow deletion"],
  "frames.album.kept": ["bleibt auf dem Rahmen", "kept on the frame"],
  "frames.album.keptCount": ["{n} von {max} behalten", "{n} of {max} kept"],
  "frames.album.comingCount": ["{n} unterwegs", "{n} on the way"],
  "frames.album.keepLimit": [
    "Mehr als {max} Bilder kann der Rahmen nicht behalten. Erlaube zuerst, dass eines gelöscht wird.",
    "The frame can keep {max} pictures at most. Allow deletion of one first.",
  ],
  "frames.album.keepFailed": ["Nicht gespeichert: {reason}", "Not saved: {reason}"],
  "frames.album.deleteKept": ["Ein behaltenes Bild löschen?", "Delete a kept picture?"],
  "frames.album.deleteKeptText": ["Dieses Bild soll auf {frame} bleiben. Die Kopie in der Bibliothek bleibt erhalten.", "You chose to keep this picture on {frame}. The copy in your library stays."],
  "frames.album.deleteSomeKept.one": ["Eines davon wolltest du auf dem Rahmen behalten.", "You chose to keep one of them on the frame."],
  "frames.album.deleteSomeKept.other": ["{k} davon wolltest du auf dem Rahmen behalten.", "You chose to keep {k} of them on the frame."],
  "frames.album.unknown.one": [
    "Auf dem Rahmen belegt ein Bild einen Platz, das in keinem Album steht. Wir kennen es nicht und löschen es deshalb nicht.",
    "One place on the frame holds a picture that is in no album. We do not know it, so we do not delete it.",
  ],
  "frames.album.unknown.other": [
    "Auf dem Rahmen belegen {n} Bilder einen Platz, die in keinem Album stehen. Wir kennen sie nicht und löschen sie deshalb nicht.",
    "{n} places on the frame hold pictures that are in no album. We do not know them, so we do not delete them.",
  ],
};

const pick = (i: 0 | 1): Record<string, string> => Object.fromEntries(Object.entries(STRINGS).map(([key, pair]) => [key, pair[i]]));
export const ALBUM_DE = pick(0);
export const ALBUM_EN = pick(1);
