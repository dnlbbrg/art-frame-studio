/** The notes of the send dialog and the viewer. Importing this module registers them in the shared dictionaries. */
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
  "lib.viewer.titleCount": ["{n} von {max} Zeichen", "{n} of {max} characters"],
};
for (const [key, [de, en]] of Object.entries(STRINGS)) {
  dictionaries.de[key] = de;
  dictionaries.en[key] = en;
}
