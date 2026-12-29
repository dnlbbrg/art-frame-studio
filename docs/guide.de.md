<p align="center"><img width="96" alt="Symbol von Art Frame Studio: ein Bilderrahmen mit Berglandschaft und sechs Farbfeldern" src="images/icon.png"></p>

<h1 align="center">Art Frame Studio</h1>

<p align="center"><strong>Deine SwitchBot AI Art Frames, gesteuert aus Home Assistant.</strong><br>Die Anleitung auf einer Seite: vom Installieren bis zur ersten Automation.</p>

<p align="center"><a href="../README.md">English</a> · <b>Deutsch</b></p>

<p align="center"><img width="900" alt="Die Wand: vier Rahmen in echter Größe an einer Wohnzimmerwand, darunter die Bilder der Bibliothek und der Knopf Senden" src="images/de/wall.png"></p>

| Ich will … | Abschnitt |
|---|---|
| loslegen | [Installieren](#installieren) · [Einrichten](#einrichten) · [Das erste Bild](#das-erste-bild) |
| Bilder sammeln und zuschneiden | [Bibliothek](#bibliothek) · [Bildstudio](#bildstudio) |
| dass Bilder von selbst wechseln | [Diashows](#diashows) · [Ruhezeiten](#ruhezeiten) |
| Akku und Abrufe im Blick behalten | [Akku und Abrufe](#akku-und-abrufe) |
| Rahmen in Automationen nutzen | [Automationen](#automationen) |
| ein Problem lösen | [Wenn etwas klemmt](#wenn-etwas-klemmt) |

Jeder Abschnitt nennt das Wichtigste. Alle Einzelheiten stehen auf [alles-automatisch.de](https://alles-automatisch.de/lernen/art-frame-studio).

## Installieren

Art Frame Studio steht im Standardkatalog des Marketplace. Du brauchst Home Assistant 2026.12 oder neuer.

1. Öffne **Einstellungen**, dann **Marketplace**. Such nach **Art Frame Studio**.
2. Öffne den Eintrag und wähle **Installieren**. Danach startet die Einrichtung von selbst.

Dieser Knopf öffnet die Seite direkt in deinem Home Assistant, auch wenn die Suche den Eintrag noch nicht findet:

[![Art Frame Studio im Marketplace deines Home Assistant öffnen](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=dnlbbrg&repository=art-frame-studio&category=integration)

Hast du es früher über den GitHub-Link hinzugefügt? Dann musst du nichts ändern. Nach einem Update braucht Home Assistant einen Neustart.

## Einrichten

**1. Token und Secret holen.** Öffne in der SwitchBot-App Profil, Einstellungen und Info. Tippe 5 bis 15 Mal schnell auf die App-Version, bis die Entwickleroptionen erscheinen. Dort stehen beide Werte.

**2. Verbinden.** Füge Token und Secret in das Formular ein. Art Frame Studio findet deine Rahmen selbst und lässt andere SwitchBot-Geräte in Ruhe.

**3. App-Konto verbinden, wenn du magst.** Das Passwort dient nur der Anmeldung und wird nicht gespeichert.

| | Ohne App-Konto | Mit App-Konto |
|---|---|---|
| Bibliothek, Senden, Diashows, Ruhezeiten, Wand | ja | ja |
| Bilder sehen, die auf dem Rahmen liegen | nein | ja |
| Voller Rahmen (zehn Bilder) | nimmt nichts mehr an | das älteste Bild wird gesichert und macht Platz |
| Rahmen der 1. Generation | zeigt Neues erst, wenn er von selbst aufwacht | wird nach dem Senden geweckt |

Konten mit Bestätigungscode (Zwei-Faktor-Anmeldung) lassen sich nicht verbinden.

[Einrichtung Schritt für Schritt](https://alles-automatisch.de/lernen/art-frame-studio-einrichten)

## Das erste Bild

1. Öffne **Art Frames** in der Seitenleiste. Beim ersten Besuch führt dich das Panel durch Rahmen, Wände, erstes Bild und Automatik.
2. Gib jedem Rahmen einen Namen und wähle Hochformat oder Querformat.
3. Häng die Rahmen an die **Wand**: Wähle einen Hintergrund oder ein Foto deiner eigenen Wand und zieh sie an ihren Platz.
4. Zieh ein Bild auf einen Rahmen. Oder wähle Rahmen und Bild aus und tippe auf **Senden**.

Meist erscheint das Bild in unter einer Minute. Schläft der Rahmen, dauert es länger. Unter **Aktivität** siehst du, wie weit es ist.

<table align="center"><tr>
<td align="center" valign="top"><img width="440" alt="Die Seite Rahmen: vier Rahmen mit Bild, nächstem Wechsel und Akkustand, rechts die Bibliothek" src="images/de/frames.png"><br><sub>Alle Rahmen auf einen Blick</sub></td>
<td align="center" valign="top"><img width="440" alt="Die Seite eines Rahmens mit Bild, Akkuprognose und Diashow" src="images/de/frame-detail.png"><br><sub>Ein Rahmen im Detail</sub></td>
</tr></table>

[Mehr zu Wand und Rahmen](https://alles-automatisch.de/lernen/art-frame-studio-wand-rahmen) · [Mehr zum Senden](https://alles-automatisch.de/lernen/art-frame-studio-bilder-senden)

## Bibliothek

Hier liegen die Bilder für alle Rahmen, auf deinem Server und in deinen Home-Assistant-Backups.

Zieh Dateien auf die Seite, um sie hochzuladen. Erlaubt sind JPEG, PNG, WebP, GIF, BMP und MPO bis 40 MB. HEIC vom iPhone klappt in Safari. Dieselbe Datei wird nur einmal gespeichert. Bei sehr ähnlichen Bildern bietet das Panel an, sie zusammenzuführen.

Alben sind die Grundlage für Diashows. Ein Bild darf in mehreren liegen.

> [!IMPORTANT]
> Fotos werden mit höchstens 2400 Pixeln an der langen Kante gespeichert. Behalte deine Originale also woanders. Bilder im Papierkorb werden nach 30 Tagen endgültig gelöscht.

<p align="center"><img width="720" alt="Die Bibliothek: links Alben und Quellen, rechts das Raster der Bilder mit Suche und Filtern" src="images/de/library.png"></p>

[Mehr zur Bibliothek](https://alles-automatisch.de/lernen/art-frame-studio-bibliothek)

## Bildstudio

Öffne ein Bild und wähle **Bearbeiten**. Du kannst es zuschneiden, begradigen, drehen, Licht und Farbe ändern und einen Rand setzen. Hochformat und Querformat haben je einen eigenen Zuschnitt. Das Original bleibt unverändert.

**Füllen** schneidet das Bild auf den Rahmen zu, **Einpassen** zeigt es ganz mit Hintergrund. Die Vorschau zeigt, wie es auf dem E-Ink-Display aussehen wird.

<p align="center"><img width="720" alt="Das Bildstudio mit einem Bild im Hochformat, Zuschnitt und Lineal in Zentimetern" src="images/de/image-studio.png"></p>

[Mehr zum Bildstudio](https://alles-automatisch.de/lernen/art-frame-studio-bildstudio)

## Diashows

Eine Diashow wechselt die Bilder von selbst. Unter **Diashows** legst du mit **Neue Diashow** Rahmen und Album fest und beantwortest zwei Fragen:

- **Wie oft?** Alle 15 Minuten, stündlich, einmal am Tag oder seltener, höchstens alle 7 Tage.
- **Wann?** Immer oder nach Zeitplan, zum Beispiel jedes zweite Wochenende von Freitag 16:00 bis Sonntag 18:00.

Die Bilder kommen zufällig, der Reihe nach oder **Passend**: Dann zählen Jahreszeit, Tageszeit und Anlass, also Schnee im Winter und der Weihnachtsbaum im Dezember. Unter **Eure Tage** trägst du Daten wie den Hochzeitstag ein, jeweils mit einem Album.

Auf Wunsch schaut eine KI deine Bilder dafür an. Das ist aus, bis du zustimmst. Das Panel nennt dir vorher, welche KI die Bilder bekommt.

<table align="center"><tr>
<td align="center" valign="top"><img width="440" alt="Die Seite Diashows: der heutige Tag als Zeitleiste, darunter die Diashows mit dem nächsten Wechsel" src="images/de/slideshows.png"><br><sub>Was heute wann wechselt</sub></td>
<td align="center" valign="top"><img width="440" alt="Der Editor einer Diashow mit einem Zeitplan für jedes zweite Wochenende und der Monatsansicht" src="images/de/slideshow-editor.png"><br><sub>Ein Zeitplan für jedes zweite Wochenende</sub></td>
</tr></table>

[Mehr zu Diashows](https://alles-automatisch.de/lernen/art-frame-studio-diashows)

## Ruhezeiten

Schlafende Rahmen wechseln nicht. Das spart Akku und Abrufe.

| Du willst | So geht es |
|---|---|
| nachts Ruhe | auf der Seite Diashows **Ruhezeit anlegen** (beim ersten Mal **Nachtruhe anlegen**), zum Beispiel von 22:00 bis 7:00 |
| Ruhe im Urlaub | dort **Abwesend** wählen und den Tag eintragen, an dem du zurück bist |
| Ruhe, solange keiner da ist | in den Rahmeneinstellungen **Pausieren, wenn niemand zu Hause ist** einschalten |

Ein Bild, das du im Panel von Hand sendest, kommt trotzdem an.

[Mehr zu Ruhezeiten](https://alles-automatisch.de/lernen/art-frame-studio-diashows#ruhezeiten)

## Akku und Abrufe

SwitchBot erlaubt 10 000 Abrufe am Tag für dein ganzes Konto. Art Frame Studio nutzt davon höchstens 5 000. Den Anteil änderst du in den Optionen der Integration. Ein Bildwechsel kostet meist bis zu 11 Abrufe.

Auf der Seite eines Rahmens steht, wie lange der Akku voraussichtlich hält. Seltenere Wechsel und Ruhezeiten sparen Akku.

[Mehr zu Akku und Abrufen](https://alles-automatisch.de/lernen/art-frame-studio-akku-abrufe)

## Automationen

Jeder Rahmen ist ein Gerät mit eigenen Entitäten. Diese Aktion zeigt ein zufälliges Bild aus einem Album:

```yaml
actions:
  - action: artframe_studio.show_random
    target:
      device_id: "<Geräte-ID des Rahmens>"
    data:
      album_id: "<ID des Albums>"
```

| Aktion | Was sie tut |
|---|---|
| `show_image`, `show_random` | ein bestimmtes oder ein zufälliges Bild zeigen |
| `show_temporarily`, `restore` | ein Bild für eine Weile zeigen, dann das vorige zurückholen |
| `next`, `previous` | durch die Bilder auf dem Rahmen blättern |
| `start_rotation`, `stop_rotation` | eine Diashow starten oder pausieren |
| `sleep`, `wake` | Rahmen schlafen legen oder wecken |
| `delete_from_frame` | ein Bild vom Rahmen löschen |
| `import_media`, `tidy_library` | Bilder in die Bibliothek holen, Bibliothek aufräumen |

Alle [Felder](guide/automations.md#actions-reference) und [Ereignisse](guide/automations.md#events-and-triggers) stehen in der englischen Referenz, fertige Beispiele auf [alles-automatisch.de](https://alles-automatisch.de/lernen/art-frame-studio-automationen).

## Wenn etwas klemmt

| Was du siehst | Was hilft |
|---|---|
| Token oder Secret wird abgelehnt | Beide neu aus der App kopieren. Wer sich in der App abmeldet, bekommt ein neues Token. |
| Bild gesendet, aber nicht zu sehen | Unter **Aktivität** steht der Grund. Prüf, ob der Rahmen online ist und Platz hat. |
| Rahmen ist voll | App-Konto verbinden oder in der SwitchBot-App ein Bild löschen. |
| Rahmen ist offline | Akku und WLAN prüfen, dann **Erneut prüfen**. Das Bild erscheint, sobald er sich wieder meldet. |
| Diashow wechselt nicht | Ruhezeiten, Zeitplan und Bedingungen unter **Nur wenn** ansehen. |
| Bild steht auf dem Kopf | Am Rahmen: in der SwitchBot-App den Montagewinkel einstellen und neu senden. Nur in der Vorschau: auf der Seite des Rahmens **Umdrehen** wählen. |
| Abrufe für heute verbraucht | Ab Mitternacht geht es weiter. Seltener wechseln oder den Anteil erhöhen. |

Hinweise von Art Frame Studio findest du auch in Home Assistant unter Reparaturen. [Alle Meldungen und Lösungen](https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung)

## Datenschutz

Bibliothek, Wände und Diashows liegen auf deinem Server. Bilder, die du an einen Rahmen sendest, gehen durch die SwitchBot-Cloud und liegen auch dort. Die Verbindung zum App-Konto ist nicht offiziell. SwitchBot kann sie jederzeit ändern.

Beim Entfernen der Integration bleiben deine Bilder im Ordner `/config/artframe_studio`. Lösch ihn, wenn du sie nicht mehr brauchst.

## Video und Hilfe

<p align="center"><a href="https://www.youtube.com/watch?v=YG9j3th_D0k"><img width="720" alt="Video auf YouTube, 26:42: E-Ink Bilderrahmen automatisch: SwitchBot Art Frame in Home Assistant" src="images/video-art-frame-studio.webp"></a></p>

Fragen und Fehler kannst du auf Deutsch als [Issue](https://github.com/dnlbbrg/art-frame-studio/issues) melden. Häng die Diagnose von der Seite der Integration an und sieh vorher nach, dass nichts Privates darin steht.
