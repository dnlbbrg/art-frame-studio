<p align="center"><img width="96" alt="Symbol von Art Frame Studio: ein Bilderrahmen mit Berglandschaft und sechs Farbfeldern" src="images/icon.png"></p>

<h1 align="center">Art Frame Studio</h1>

<p align="center"><strong>Deine SwitchBot AI Art Frames, gesteuert aus Home Assistant.</strong><br>Eine Bibliothek für alle Bilder, eine Wand, die zeigt, wo welcher Rahmen hängt, Diashows, Ruhezeiten und eine Akkuprognose.</p>

<p align="center"><a href="../README.md">English</a> · <b>Deutsch</b></p>

<p align="center">
<a href="https://github.com/dnlbbrg/art-frame-studio/releases"><img alt="Neueste Version" src="https://img.shields.io/github/v/release/dnlbbrg/art-frame-studio?style=flat-square&label=Version"></a>
<a href="https://github.com/dnlbbrg/art-frame-studio/actions/workflows/validate.yml"><img alt="Prüfung der Integration" src="https://img.shields.io/github/actions/workflow/status/dnlbbrg/art-frame-studio/validate.yml?branch=main&style=flat-square&label=Pr%C3%BCfung"></a>
<a href="#installieren"><img alt="Im Katalog des Marketplace von Home Assistant" src="https://img.shields.io/badge/Marketplace-im%20Katalog-41BDF5?style=flat-square"></a>
<img alt="Home Assistant 2026.12 oder neuer" src="https://img.shields.io/badge/Home%20Assistant-2026.12%2B-41BDF5?style=flat-square">
<a href="../LICENSE"><img alt="Lizenz Apache 2.0" src="https://img.shields.io/badge/Lizenz-Apache--2.0-blue?style=flat-square"></a>
<img alt="Sprachen: Deutsch und Englisch" src="https://img.shields.io/badge/Sprachen-DE%20%C2%B7%20EN-555?style=flat-square">
<a href="https://www.youtube.com/watch?v=YG9j3th_D0k"><img alt="Video auf YouTube, 26:42" src="https://img.shields.io/badge/Video-26%3A42-FF0000?style=flat-square&logo=youtube&logoColor=white"></a>
<a href="https://ko-fi.com/allesautomatisch"><img alt="Auf Ko-fi unterstützen" src="https://img.shields.io/badge/Ko--fi-unterst%C3%BCtzen-FF5E5B?style=flat-square&logo=kofi&logoColor=white"></a>
<a href="https://www.youtube.com/@alles-automatisch/join"><img alt="Kanalmitglied auf YouTube werden" src="https://img.shields.io/badge/YouTube-Mitglied%20werden-FF0000?style=flat-square&logo=youtube&logoColor=white"></a>
</p>

<p align="center"><img width="900" alt="Die Wand: vier Rahmen in echter Größe an einer Wohnzimmerwand, darunter die Bilder der Bibliothek und der Knopf Senden" src="images/de/wall.png"></p>

Art Frame Studio ist eine Integration für Home Assistant. Sie steuert den SwitchBot AI Art Frame (1. Generation) und den AI Art Frame 2. Die SwitchBot-App zeigt immer nur einen Rahmen. Hier hast du alle Rahmen im Haus, ihre Bilder und ihre Zeiten an einem Ort, auf Deutsch und Englisch.

- **Eine Bibliothek für alle Rahmen.** Einmal hochladen, in Alben sortieren, an jeden Rahmen senden. Die Bilder liegen auf deinem Server und in deinen Home-Assistant-Backups.
- **Eine Wand statt einer Liste.** Zieh deine Rahmen auf ein Foto deiner eigenen Wand und sieh, was jeder gerade zeigt.
- **Ein Bildstudio.** Schneide jedes Bild für Hochformat und Querformat zu, begradige es und passe Licht und Farbe an. Das Original bleibt unverändert.
- **Diashows im passenden Takt.** Jede Stunde, jedes zweite Wochenende oder passend zur Jahreszeit. Nachts ist Ruhe, auf Wunsch auch, solange niemand zu Hause ist.
- **Gemacht für Automationen.** Entitäten für jeden Rahmen, vierzehn Aktionen, fünf Ereignisse und ein Auslöser, bevor ein Akku leer wird.

<table align="center"><tr>
<td align="center" valign="top"><img width="440" alt="Die Bibliothek: links Alben und Quellen, rechts das Raster der Bilder mit Suche und Filtern" src="images/de/library.png"><br><sub>Bibliothek</sub></td>
<td align="center" valign="top"><img width="440" alt="Das Bildstudio mit einem Bild im Hochformat, Zuschnitt und Lineal in Zentimetern" src="images/de/image-studio.png"><br><sub>Bildstudio</sub></td>
</tr><tr>
<td align="center" valign="top"><img width="440" alt="Die Seite Diashows: der heutige Tag als Zeitleiste, darunter die Diashows mit dem nächsten Wechsel" src="images/de/slideshows.png"><br><sub>Diashows</sub></td>
<td align="center" valign="top"><img width="440" alt="Die Seite eines Rahmens mit Bild, Zustand, Akkuprognose und Diashow" src="images/de/frame-detail.png"><br><sub>Ein Rahmen im Detail</sub></td>
</tr></table>

## Installieren

Art Frame Studio steht im Standardkatalog des Marketplace. Du brauchst Home Assistant 2026.12 oder neuer.

1. Öffne **Einstellungen**, dann **Marketplace**. Such nach **Art Frame Studio**.
2. Öffne den Eintrag und wähle **Installieren**. Danach startet die Einrichtung von selbst.

Dieser Knopf öffnet die Seite direkt in deinem Home Assistant, auch wenn die Suche den Eintrag noch nicht findet:

[![Art Frame Studio im Marketplace deines Home Assistant öffnen](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=dnlbbrg&repository=art-frame-studio&category=integration)

Hast du es früher über den GitHub-Link hinzugefügt? Dann musst du nichts ändern. Nach einem Update braucht Home Assistant einen Neustart. Wie du es von Hand installierst, steht in der [englischen Anleitung](guide/setup.md#step-1-install-art-frame-studio).

## Schnellstart

1. **Token und Secret holen.** Öffne in der SwitchBot-App Profil, Einstellungen und Info. Tippe 5 bis 15 Mal schnell auf die App-Version, bis die Entwickleroptionen erscheinen. Dort stehen beide Werte.
2. **Verbinden.** Füge beide in das Formular ein. Art Frame Studio findet deine Rahmen selbst und lässt andere SwitchBot-Geräte in Ruhe.
3. **App-Konto verbinden, wenn du magst.** Dann siehst du die Bilder auf jedem Rahmen und ein voller Rahmen bekommt wieder Platz. Ein Rahmen der 1. Generation braucht es, damit er für ein neues Bild geweckt wird.
4. **Ein Bild senden.** Öffne **Art Frames** in der Seitenleiste. Beim ersten Besuch führt dich das Panel von deinen Rahmen bis zum ersten Bild.

[Einrichtung Schritt für Schritt](https://alles-automatisch.de/lernen/art-frame-studio-einrichten)

## Anleitung

| Ich will … | Abschnitt |
|---|---|
| loslegen | [Installieren](#installieren) · [Schnellstart](#schnellstart) · [Das erste Bild](#das-erste-bild) |
| wissen, was das App-Konto bringt | [App-Konto](#app-konto) |
| Bilder sammeln und zuschneiden | [Bibliothek](#bibliothek) · [Bildstudio](#bildstudio) |
| dass Bilder von selbst wechseln | [Diashows](#diashows) · [Ruhezeiten](#ruhezeiten) |
| Akku und Abrufe im Blick behalten | [Akku und Abrufe](#akku-und-abrufe) |
| Rahmen in Automationen nutzen | [Automationen](#automationen) |
| wissen, was nicht geht und wo meine Bilder liegen | [Gut zu wissen](#gut-zu-wissen) |
| ein Problem lösen | [Wenn etwas klemmt](#wenn-etwas-klemmt) |

Jeder Abschnitt nennt das Wichtigste. Alle Einzelheiten stehen auf [alles-automatisch.de](https://alles-automatisch.de/lernen/art-frame-studio).

## App-Konto

Das App-Konto ist freiwillig. Das Passwort dient nur der Anmeldung und wird nicht gespeichert.

| | Ohne App-Konto | Mit App-Konto |
|---|---|---|
| Bibliothek, Senden, Diashows, Ruhezeiten, Wand | ja | ja |
| Bilder sehen, die auf dem Rahmen liegen | nein | ja |
| Voller Rahmen (zehn Bilder) | nimmt nichts mehr an | ein älteres Bild wird gesichert und macht Platz |
| Bilder auf dem Rahmen behalten | nein | ja, bis zu sieben |
| Rahmen der 1. Generation | zeigt Neues erst, wenn er von selbst aufwacht | wird nach dem Senden geweckt |

Konten mit Bestätigungscode (Zwei-Faktor-Anmeldung) lassen sich nicht verbinden.

### Bluetooth

Ein Rahmen der 1. Generation holt ein neues Bild erst, wenn er geweckt wird. Hört Home Assistant ihn über Bluetooth (ein Adapter oder ein Bluetooth-Proxy, der Verbindungen aufbauen kann), weckt Art Frame Studio ihn darüber und zeigt das Bild, auch wenn die Cloud ihn offline nennt. Auf dem Rahmen, mit dem das getestet wurde (13,3 Zoll, Firmware 1.5), dauerte es zwischen 40 Sekunden und gut drei Minuten. Das braucht das App-Konto, aber keine andere SwitchBot-Integration und keine Einrichtung. Ist der Rahmen voll, entfernt Art Frame Studio höchstens ein Bild darüber: eines, das nicht mehr im Album und nicht zu sehen ist und dessen Kopie in der Bibliothek liegt. Auch der Akkustand kommt dann vom Rahmen selbst. Schließe dabei die SwitchBot-App, sie kann die Bluetooth-Verbindung belegen. Kommt der erste Adapter oder Proxy später dazu, lade die Integration einmal neu.

## Das erste Bild

1. Öffne **Art Frames** in der Seitenleiste. Beim ersten Besuch führt dich das Panel durch Rahmen, Wände, erstes Bild und Automatik.
2. Gib jedem Rahmen einen Namen und wähle Hochformat oder Querformat.
3. Häng die Rahmen an die **Wand**: Wähle einen Hintergrund oder ein Foto deiner eigenen Wand und zieh sie an ihren Platz.
4. Zieh ein Bild auf einen Rahmen. Oder wähle Rahmen und Bild aus und tippe auf **Senden**.

Meist erscheint das Bild in unter einer Minute. Schläft der Rahmen, dauert es länger. Unter **Aktivität** siehst du, wie weit es ist.

<p align="center"><img width="720" alt="Die Seite Rahmen: vier Rahmen mit Bild, nächstem Wechsel und Akkustand, rechts die Bibliothek" src="images/de/frames.png"><br><sub>Alle Rahmen auf einen Blick</sub></p>

### Bilder auf dem Rahmen behalten

Soll ein Bild auf dem Rahmen bleiben? Wähle in seinem Menü **Auf diesem Rahmen behalten** oder setz beim Senden das gleichnamige Häkchen. Bei nur einem Rahmen sendet die Bibliothek sofort, dann findest du das Häkchen auf der Seite des Rahmens unter **Bild wählen**. Ein behaltenes Bild trägt immer eine Stecknadel und macht keinem neuen Bild Platz. Mit **Löschen erlauben** endet das.

Ein Rahmen kann sieben Bilder behalten. Löschst du ein behaltenes Bild von Hand, fragt das Panel vorher eigens nach. Dafür brauchst du das App-Konto und Administratorrechte.

[Mehr zu Wand und Rahmen](https://alles-automatisch.de/lernen/art-frame-studio-wand-rahmen) · [Mehr zum Senden](https://alles-automatisch.de/lernen/art-frame-studio-bilder-senden)

## Bibliothek

Hier liegen die Bilder für alle Rahmen, auf deinem Server und in deinen Home-Assistant-Backups.

Zieh Dateien auf die Seite, um sie hochzuladen. Erlaubt sind JPEG, PNG, WebP, GIF, BMP und MPO bis 40 MB. HEIC vom iPhone klappt in Safari. Dieselbe Datei wird nur einmal gespeichert. Bei sehr ähnlichen Bildern bietet das Panel an, sie zusammenzuführen.

Alben sind die Grundlage für Diashows. Ein Bild darf in mehreren liegen.

> [!IMPORTANT]
> Fotos werden mit höchstens 2400 Pixeln an der langen Kante gespeichert. Behalte deine Originale also woanders. Bilder im Papierkorb werden nach 30 Tagen endgültig gelöscht.

[Mehr zur Bibliothek](https://alles-automatisch.de/lernen/art-frame-studio-bibliothek)

## Bildstudio

Öffne ein Bild und wähle **Bearbeiten**. Du kannst es zuschneiden, begradigen, drehen, Licht und Farbe ändern und einen Rand setzen. Hochformat und Querformat haben je einen eigenen Zuschnitt. Das Original bleibt unverändert.

**Füllen** schneidet das Bild auf den Rahmen zu, **Einpassen** zeigt es ganz mit Hintergrund. Die Vorschau zeigt, wie es auf dem E-Ink-Display aussehen wird.

[Mehr zum Bildstudio](https://alles-automatisch.de/lernen/art-frame-studio-bildstudio)

## Diashows

Eine Diashow wechselt die Bilder von selbst. Unter **Diashows** legst du mit **Neue Diashow** Rahmen und Album fest und beantwortest zwei Fragen:

- **Wie oft?** Alle 15 Minuten, stündlich, einmal am Tag oder seltener, höchstens alle 7 Tage.
- **Wann?** Immer oder nach Zeitplan, zum Beispiel jedes zweite Wochenende von Freitag 16:00 bis Sonntag 18:00.

Mehrere Rahmen teilen sich eine Diashow, wenn du statt eines Rahmens ihre Wand wählst. Bei **Zufällig** zeigt dann jeder ein anderes Bild, solange es genug Bilder in ihrer Ausrichtung gibt, bei **Passend** solange genug davon gerade passen. Ein Rahmen mit eigener Diashow macht dabei nicht mit.

Die Bilder kommen zufällig, der Reihe nach oder **Passend**: Dann zählen Jahreszeit, Tageszeit und Anlass, also Schnee im Winter und der Weihnachtsbaum im Dezember. Unter **Eure Tage** trägst du Daten wie den Hochzeitstag ein, jeweils mit einem Album.

**Jetzt wechseln** im Menü einer Diashow wechselt das Bild einmal sofort auf jedem Rahmen, den sie erreicht, mit den Bildern und der Reihenfolge, die gerade gelten. Außerhalb aller Zeitpläne nimmt sie ihre übliche Quelle. Das geht wie ein Bild, das du von Hand sendest: Abstand, Zeitplan, Bedingungen, eine Pause nach dem Senden und Ruhezeiten halten es nicht auf, auch nicht, wenn niemand zu Hause ist. Wird auf dem Rahmen gerade etwas nur vorübergehend gezeigt, endet das. Ein Rahmen, der offline ist, bekommt ein Bild aus einem Album oder der Bibliothek, sobald er wieder online ist. Ein Weiterschalten bei den Bildern auf dem Rahmen wird nicht erneut gesendet: Kommt es nicht an, wähle später noch einmal **Jetzt wechseln**.

Danach beginnt der Abstand von vorn: Der nächste automatische Wechsel kommt einen vollen Abstand später. Die Einstellungen bleiben, wie sie sind. Ist die Diashow aus, lässt sich der Eintrag nicht wählen. Eine Diashow, die ein Bild behält, hat ihn nicht.

Auf Wunsch schaut eine KI deine Bilder dafür an. Das ist aus, bis du zustimmst. Das Panel nennt dir vorher, welche KI die Bilder bekommt.

<p align="center"><img width="720" alt="Der Editor einer Diashow mit einem Zeitplan für jedes zweite Wochenende und der Monatsansicht" src="images/de/slideshow-editor.png"><br><sub>Ein Zeitplan für jedes zweite Wochenende</sub></p>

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
| `keep_on_frame` | ein Bild auf dem Rahmen behalten oder sein Löschen wieder erlauben |
| `import_media`, `tidy_library` | Bilder in die Bibliothek holen, Bibliothek aufräumen |

Alle [Felder](guide/automations.md#actions-reference) und [Ereignisse](guide/automations.md#events-and-triggers) stehen in der englischen Referenz, fertige Beispiele auf [alles-automatisch.de](https://alles-automatisch.de/lernen/art-frame-studio-automationen).

## Wenn etwas klemmt

| Was du siehst | Was hilft |
|---|---|
| Token oder Secret wird abgelehnt | Beide neu aus der App kopieren. Wer sich in der App abmeldet, bekommt ein neues Token. |
| Bild gesendet, aber nicht zu sehen | Unter **Aktivität** steht der Grund. Prüf, ob der Rahmen online ist und Platz hat. |
| Rahmen ist voll | App-Konto verbinden oder in der SwitchBot-App ein Bild löschen. Sollen alle Bilder dort bleiben, erlaube bei einem das Löschen. |
| Rahmen ist offline | Akku und WLAN prüfen, dann **Erneut prüfen**. Das Bild erscheint, sobald er sich wieder meldet. Bei einem Rahmen der 1. Generation hilft [Bluetooth](#bluetooth). |
| Diashow wechselt nicht | Ruhezeiten, Zeitplan und Bedingungen unter **Nur wenn** ansehen. |
| Bild steht auf dem Kopf | Am Rahmen: in der SwitchBot-App den Montagewinkel einstellen und neu senden. Nur in der Vorschau: auf der Seite des Rahmens **Umdrehen** wählen. |
| Abrufe für heute verbraucht | Ab Mitternacht geht es weiter. Seltener wechseln oder den Anteil erhöhen. |

Hinweise von Art Frame Studio findest du auch in Home Assistant unter Reparaturen. [Alle Meldungen und Lösungen](https://alles-automatisch.de/lernen/art-frame-studio-fehlerbehebung)

## Gut zu wissen

- **Es läuft über die SwitchBot-Cloud.** Bilder, die du an einen Rahmen sendest, liegen auch dort. Bibliothek, Wände und Diashows bleiben auf deinem Server.
- **Ein Rahmen fasst zehn Bilder.** Ohne App-Konto wird auf einem Rahmen nie etwas gelöscht. Ein voller Rahmen nimmt dann keine neuen Bilder an.
- **Das App-Konto nutzt eine inoffizielle Schnittstelle.** SwitchBot kann sie jederzeit ändern. Konten mit Zwei-Faktor-Anmeldung lassen sich nicht verbinden.
- **Abrufe sind begrenzt.** SwitchBot erlaubt 10 000 am Tag pro Konto. Art Frame Studio nutzt davon höchstens 5 000, solange du das nicht änderst.
- **Beim Entfernen bleiben deine Bilder.** Sie liegen im Ordner `/config/artframe_studio`. Lösch ihn, wenn du sie nicht mehr brauchst.

Mehr dazu auf Englisch: [Privacy and limits](guide/privacy-and-limits.md).

## Videos

<table align="center"><tr>
<td align="center" valign="top"><a href="https://www.youtube.com/watch?v=YG9j3th_D0k"><img width="440" alt="Video auf YouTube, 26:42: E-Ink Bilderrahmen automatisch: SwitchBot Art Frame in Home Assistant" src="images/video-art-frame-studio.webp"></a><br><sub>Art Frame Studio in Home Assistant</sub></td>
<td align="center" valign="top"><a href="https://www.youtube.com/watch?v=rNkDUXucO5I"><img width="440" alt="Video auf YouTube, 13:43: SwitchBot KI Art Frame im Test: E-Ink Bilderrahmen mit Home Assistant" src="images/video-art-frame-test.webp"></a><br><sub>Der SwitchBot AI Art Frame im Test</sub></td>
</tr></table>

## Hilfe und Unterstützung

Fragen und Fehler kannst du auf Deutsch als [Issue](https://github.com/dnlbbrg/art-frame-studio/issues) melden. Häng die Diagnose von der Seite der Integration an und sieh vorher nach, dass nichts Privates darin steht. Das ist ein Hobbyprojekt, Support kann ich deshalb nicht versprechen.

Macht es deine Wände ein bisschen schöner? Dann [spendier mir einen Kaffee](https://ko-fi.com/allesautomatisch) oder [werde Kanalmitglied auf YouTube](https://www.youtube.com/@alles-automatisch/join).

Du willst etwas bauen oder ändern? Fang mit [CONTRIBUTING.md](../CONTRIBUTING.md) und [MANUAL.md](../MANUAL.md) an. Was sich je Version geändert hat, steht im [Changelog](../CHANGELOG.md). Sicherheitslücken meldest du über [SECURITY.md](../SECURITY.md). Diese vier Dateien sind auf Englisch.

## Lizenz

[Apache License 2.0](../LICENSE). Ortsnamen: [GeoNames](https://www.geonames.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Die Screenshots zeigen Demodaten. Die Fotos darin sind in [CREDITS.md](../frontend/lab/demo/CREDITS.md) nachgewiesen.
