/** Copy of a frame's own picture chooser ("Bild wählen"). Importing this module registers it. */
import { registerStrings } from "../mobile/m-common";

registerStrings({
  "picker.sub.portrait": ["Für {frame}, hängt im Hochformat", "For {frame}, hangs in portrait"],
  "picker.sub.landscape": ["Für {frame}, hängt im Querformat", "For {frame}, hangs in landscape"],
  "picker.help.cover.portrait": ["Füllt den Rahmen im Hochformat, die Ränder werden beschnitten.", "Fills the frame in portrait, the edges are cropped."],
  "picker.help.cover.landscape": ["Füllt den Rahmen im Querformat, die Ränder werden beschnitten.", "Fills the frame in landscape, the edges are cropped."],
  "picker.help.contain.portrait": ["Zeigt das ganze Bild im Hochformat, freie Flächen bleiben einfarbig.", "Shows the whole picture in portrait, free space stays plain."],
  "picker.help.contain.landscape": ["Zeigt das ganze Bild im Querformat, freie Flächen bleiben einfarbig.", "Shows the whole picture in landscape, free space stays plain."],
  "picker.caption.shown": ["Wird gerade angezeigt", "Showing now"],
  "picker.caption.onFrame": ["Auf dem Rahmen", "On the frame"],
  "picker.summary.cover": ["{title}, füllend.", "{title}, filling the frame."],
  "picker.summary.contain": ["{title}, eingepasst.", "{title}, fitted."],
  "picker.usually": ["Meist {min} bis {max} s.", "Usually {min} to {max} s."],
  "picker.preview": ["Vorschau auf {frame}", "Preview on {frame}"],
  "picker.uploading": ["Lädt hoch …", "Uploading …"],
  "picker.drop": ["Oder Bilder hierher ziehen.", "Or drag pictures here."],
  "picker.dropNow": ["Loslassen zum Hochladen", "Release to upload"],
});
