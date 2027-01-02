<p align="center"><img width="96" alt="Art Frame Studio icon: a picture frame with a mountain landscape and a row of six colour swatches" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/icon.png"></p>

<h1 align="center">Art Frame Studio</h1>

<p align="center"><strong>Your SwitchBot AI Art Frames, run from Home Assistant.</strong><br>One picture library, a wall that shows where each frame hangs, slideshows, sleep times and a battery forecast.</p>

<p align="center"><b>English</b> · <a href="https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide.de.md">Deutsche Anleitung</a></p>

<p align="center">
<a href="https://github.com/dnlbbrg/art-frame-studio/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/dnlbbrg/art-frame-studio?style=flat-square"></a>
<a href="https://github.com/dnlbbrg/art-frame-studio/actions/workflows/validate.yml"><img alt="Validate" src="https://img.shields.io/github/actions/workflow/status/dnlbbrg/art-frame-studio/validate.yml?branch=main&style=flat-square&label=validate"></a>
<a href="#install"><img alt="In the Marketplace catalog of Home Assistant" src="https://img.shields.io/badge/Marketplace-in%20the%20catalog-41BDF5?style=flat-square"></a>
<img alt="Home Assistant 2026.12 or newer" src="https://img.shields.io/badge/Home%20Assistant-2026.12%2B-41BDF5?style=flat-square">
<a href="LICENSE"><img alt="Apache 2.0 license" src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square"></a>
<img alt="Languages: German and English" src="https://img.shields.io/badge/languages-DE%20%C2%B7%20EN-555?style=flat-square">
<a href="https://www.youtube.com/watch?v=YG9j3th_D0k"><img alt="Video on YouTube, German, 26:42" src="https://img.shields.io/badge/video-German%20%C2%B7%2026%3A42-FF0000?style=flat-square&logo=youtube&logoColor=white"></a>
<a href="https://ko-fi.com/allesautomatisch"><img alt="Support on Ko-fi" src="https://img.shields.io/badge/Ko--fi-support-FF5E5B?style=flat-square&logo=kofi&logoColor=white"></a>
<a href="https://www.youtube.com/@alles-automatisch/join"><img alt="Join the YouTube channel" src="https://img.shields.io/badge/YouTube-join-FF0000?style=flat-square&logo=youtube&logoColor=white"></a>
</p>

<p align="center"><img width="900" alt="The wall view: four frames of different sizes hanging at real size on a living room wall, the library strip underneath and a Send button" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/wall.png"></p>

Art Frame Studio is a Home Assistant integration for the SwitchBot AI Art Frame (first generation) and the AI Art Frame 2. The SwitchBot app shows one frame at a time. Here every frame of the house, its pictures and its timing are in one place, in English and German.

- **One library for all frames.** Upload once, sort into albums, send to any frame. The pictures are on your server and in your Home Assistant backups.
- **A wall instead of a list.** Drag your frames onto a photo of your own wall and see what each one shows.
- **An image studio.** Crop, straighten and adjust each picture for portrait and landscape frames. The original stays untouched.
- **Slideshows with a rhythm.** Every hour, every second weekend or whatever fits the season, with quiet nights and a pause while nobody is home.
- **Made for automations.** Entities for every frame, fourteen actions, five events and a trigger before a battery runs out.

<table align="center"><tr>
<td align="center" valign="top"><img width="440" alt="The library: albums on the left, a grid of pictures on the right, a search field and filters" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/library.png"><br><sub>Library</sub></td>
<td align="center" valign="top"><img width="440" alt="The image studio with a portrait picture, the crop tool and rulers in centimetres" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/image-studio.png"><br><sub>Image studio</sub></td>
</tr><tr>
<td align="center" valign="top"><img width="440" alt="The slideshows page: a timeline of today and the list of slideshows with the next change of each" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/slideshows.png"><br><sub>Slideshows</sub></td>
<td align="center" valign="top"><img width="440" alt="The page of one frame: its picture, state, battery forecast and slideshow" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/frame-detail.png"><br><sub>A frame in detail</sub></td>
</tr></table>

## Install

Art Frame Studio is in the default catalog of the Marketplace. You need Home Assistant 2026.12 or newer.

1. Open **Settings**, then **Marketplace**, and search for **Art Frame Studio**.
2. Open it and choose **Install**. The setup starts right afterwards.

This button opens the page in your own Home Assistant, also if the search does not find it yet:

[![Open Art Frame Studio in the Marketplace of your Home Assistant](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=dnlbbrg&repository=art-frame-studio&category=integration)

If you added it from its GitHub link before, there is nothing to change. Installing by hand is described in [Setup](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md#step-1-install-art-frame-studio).

## Quick start

1. **Get token and secret.** In the SwitchBot app open Profile, Settings, About and tap App version 5 to 15 times. Copy both from the Developer options that appear.
2. **Connect.** Paste them into the setup form. Your frames are found on their own.
3. **Add the app account if you want.** It shows the pictures stored on each frame and makes room on a full one. A first generation frame needs it to be woken for a new picture, through the cloud or [over Bluetooth](docs/guide/sending.md#bluetooth-for-first-generation-frames).
4. **Send a picture.** Open **Art Frames** in the sidebar. The first visit leads you from your frames to the first picture.

## Guide

| Chapter | What you find there |
|---|---|
| <a id="setup"></a><a id="step-2-get-token-and-secret-from-the-switchbot-app"></a><a id="uninstall"></a>[**Setup**](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/setup.md) | Token and secret, the app account, first run, updates of the sign-in, removal |
| <a id="wall-and-frames"></a>[**Wall and frames**](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/wall-and-frames.md) | Place frames on a picture of your wall, read their state, change their settings |
| <a id="library"></a>[**Library**](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/library.md) | Upload, albums, duplicates, tidying, trash and backups |
| <a id="image-studio"></a>[**Image studio**](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/image-studio.md) | Crop, straighten, light and colour, border, E-Ink preview |
| <a id="sending-images"></a>[**Sending images**](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/sending.md) | Send now or for a while, what each phase means, room on a full frame |
| <a id="slideshows-and-sleep-times"></a><a id="pictures-that-fit-the-day"></a><a id="sleep-times"></a>[**Slideshows and sleep times**](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/slideshows.md) | Schedules, pictures that fit the day, conditions, nights and holidays |
| <a id="battery-and-requests"></a>[**Battery and requests**](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/battery-and-requests.md) | The daily share of cloud requests and the battery forecast |
| <a id="automations"></a><a id="entities"></a><a id="actions-reference"></a>[**Automations**](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/automations.md) | Every action, entity and event, with examples |
| <a id="troubleshooting"></a><a id="notices-under-repairs"></a><a id="saved-data-from-a-newer-version"></a>[**Troubleshooting**](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/troubleshooting.md) | Find the message or the symptom, then the fix |
| <a id="data-and-privacy"></a><a id="honest-limits"></a>[**Privacy and limits**](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/privacy-and-limits.md) | What is stored where, what SwitchBot receives, what does not work |

Auf Deutsch: [die Anleitung auf einer Seite](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide.de.md) und [ausführlich mit Bildern auf alles-automatisch.de](https://alles-automatisch.de/lernen/art-frame-studio).

## Good to know

- **It goes through the SwitchBot cloud.** Pictures you send to a frame are also stored there. The library itself stays on your server.
- **A frame holds ten pictures.** Without the app account nothing is ever deleted on a frame, so a full one refuses new pictures. With it, an older picture is saved and makes room.
- **The app account uses an unofficial interface.** SwitchBot can change it at any time. Accounts with two-factor sign-in cannot be connected.
- **Requests are limited.** SwitchBot allows 10 000 a day per account. Art Frame Studio uses at most 5 000 of them unless you change that.

More under [Privacy and limits](https://github.com/dnlbbrg/art-frame-studio/blob/main/docs/guide/privacy-and-limits.md).

## Videos

Both videos are in German.

<table align="center"><tr>
<td align="center" valign="top"><a href="https://www.youtube.com/watch?v=YG9j3th_D0k"><img width="440" alt="Video on YouTube, 26:42, German: E-Ink Bilderrahmen automatisch: SwitchBot Art Frame in Home Assistant" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/video-art-frame-studio.webp"></a><br><sub>Art Frame Studio in Home Assistant</sub></td>
<td align="center" valign="top"><a href="https://www.youtube.com/watch?v=rNkDUXucO5I"><img width="440" alt="Video on YouTube, 13:43, German: SwitchBot KI Art Frame im Test: E-Ink Bilderrahmen mit Home Assistant" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/video-art-frame-test.webp"></a><br><sub>The SwitchBot AI Art Frame in a hands-on test</sub></td>
</tr></table>

## Help and support

Questions and bugs go to [Issues](https://github.com/dnlbbrg/art-frame-studio/issues). Attach the diagnostics from the integration page and check first that nothing private is in them. This is a hobby project, so there is no support promise.

If it makes your walls a little better, you can [buy me a coffee](https://ko-fi.com/allesautomatisch) or [join the YouTube channel](https://www.youtube.com/@alles-automatisch/join).

Want to build or change something? Start with [CONTRIBUTING.md](CONTRIBUTING.md) and [MANUAL.md](MANUAL.md). Changes per version are in the [changelog](CHANGELOG.md), security reports go through [SECURITY.md](SECURITY.md).

## License

[Apache License 2.0](LICENSE). Place names: [GeoNames](https://www.geonames.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The screenshots show demo data; the photographs in them are credited in [CREDITS.md](frontend/lab/demo/CREDITS.md).
