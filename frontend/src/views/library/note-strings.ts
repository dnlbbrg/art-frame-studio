/** The notes of the send dialog, the viewer and kept pictures. Importing this module registers them in the shared dictionaries. */
import { dictionaries } from "../../i18n";

const STRINGS: Record<string, [de: string, en: string]> = {
  "lib.send.noPicture": ["Bekommt kein Bild", "Gets no picture"],
  "lib.send.fitCover.one": ["Das Bild füllt den ganzen Rahmen. Was übersteht, wird abgeschnitten.", "The image fills the whole frame. Whatever sticks out is cropped."],
  "lib.send.fitCover.other": ["Jedes Bild füllt den ganzen Rahmen. Was übersteht, wird abgeschnitten.", "Each image fills the whole frame. Whatever sticks out is cropped."],
  "lib.send.fitContain.one": [
    "Das ganze Bild bleibt zu sehen. Die freie Fläche bekommt den Hintergrund aus den Einstellungen.",
    "The whole image stays visible. The free area gets the background from the settings.",
  ],
  "lib.send.fitContain.other": [
    "Jedes Bild bleibt ganz zu sehen. Die freie Fläche bekommt den Hintergrund aus den Einstellungen.",
    "Each image stays visible as a whole. The free area gets the background from the settings.",
  ],
  "lib.send.gone.one": ["Ein Bild ist nicht mehr in der Bibliothek und wurde aus diesem Versand genommen.", "One image is no longer in the library and was taken out of this send."],
  "lib.send.gone.other": ["{n}\u00a0Bilder sind nicht mehr in der Bibliothek und wurden aus diesem Versand genommen.", "{n} images are no longer in the library and were taken out of this send."],
  "lib.send.keep.one": ["Auf diesem Rahmen behalten", "Keep on this frame"],
  "lib.send.keep.other": ["Auf diesen Rahmen behalten", "Keep on these frames"],
  "lib.send.keepNote": ["Das Bild wird nicht gelöscht, um Platz zu machen.", "It won't be removed to make room."],
  "lib.send.keepAlready": ["Dieses Bild bleibt dort schon.", "This picture is kept there already."],
  "lib.kept.on": ["Bleibt auf {frames}", "Kept on {frames}"],
  "lib.kept.keep": ["Auf {frame} behalten", "Keep on {frame}"],
  "lib.kept.send": ["An {frame} senden und dort behalten", "Send to {frame} and keep it there"],
  "lib.kept.allow": ["Löschen auf {frame} erlauben", "Allow deletion on {frame}"],
  "lib.kept.full": ["{frame} behält schon {max} Bilder. Erlaube zuerst, dass eines gelöscht wird.", "{frame} keeps {max} pictures already. Allow deletion of one first."],
  "lib.kept.failed": ["Nicht gespeichert: {reason}", "Not saved: {reason}"],
  "lib.kept.goesToo": ["Du wolltest es dort behalten.", "You chose to keep it there."],
  "lib.viewer.titleCount": ["{n} von {max} Zeichen", "{n} of {max} characters"],
};
for (const [key, [de, en]] of Object.entries(STRINGS)) {
  dictionaries.de[key] = de;
  dictionaries.en[key] = en;
}
