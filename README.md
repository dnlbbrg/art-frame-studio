<p align="center"><img width="96" alt="Art Frame Studio icon: a picture frame with a mountain landscape and a row of six colour swatches" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/icon.png"></p>

<h1 align="center">Art Frame Studio</h1>

<p align="center"><strong>Your SwitchBot AI Art Frames, run from Home Assistant.</strong><br>A picture library, a wall that shows where each frame hangs, slideshows, sleep times and a battery forecast, with entities and actions for your automations.</p>

<p align="center">
<a href="https://github.com/dnlbbrg/art-frame-studio/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/dnlbbrg/art-frame-studio?style=flat-square"></a>
<a href="https://github.com/dnlbbrg/art-frame-studio/actions/workflows/validate.yml"><img alt="Validate" src="https://img.shields.io/github/actions/workflow/status/dnlbbrg/art-frame-studio/validate.yml?branch=main&style=flat-square&label=validate"></a>
<a href="#install"><img alt="Marketplace: custom repository" src="https://img.shields.io/badge/Marketplace-custom%20repository-41BDF5?style=flat-square"></a>
<img alt="Home Assistant 2026.12 or newer" src="https://img.shields.io/badge/Home%20Assistant-2026.12%2B-41BDF5?style=flat-square">
<a href="LICENSE"><img alt="Apache 2.0 license" src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square"></a>
<img alt="Languages: German and English" src="https://img.shields.io/badge/languages-DE%20%C2%B7%20EN-555?style=flat-square">
<a href="https://www.youtube.com/watch?v=YG9j3th_D0k"><img alt="Video on YouTube, German, 26:42" src="https://img.shields.io/badge/video-German%20%C2%B7%2026%3A42-FF0000?style=flat-square&logo=youtube&logoColor=white"></a>
<a href="https://ko-fi.com/allesautomatisch"><img alt="Support on Ko-fi" src="https://img.shields.io/badge/Ko--fi-support-FF5E5B?style=flat-square&logo=kofi&logoColor=white"></a>
<a href="https://www.youtube.com/@alles-automatisch/join"><img alt="Join the YouTube channel" src="https://img.shields.io/badge/YouTube-join-FF0000?style=flat-square&logo=youtube&logoColor=white"></a>
</p>

<p align="center"><img width="900" alt="The wall view: four frames of different sizes and orientations hanging at real size on a living room wall, the library strip underneath and a Send button" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/wall.png"></p>

<p align="center"><sub><a href="#why-art-frame-studio">Why</a> · <a href="#screenshots">Screenshots</a> · <a href="#videos">Videos</a> · <a href="#install">Install</a> · <a href="#quick-start">Quick start</a> · <a href="#setup">Setup</a> · <a href="#troubleshooting">Troubleshooting</a> · <a href="#wall-and-frames">Wall</a> · <a href="#library">Library</a> · <a href="#image-studio">Image studio</a> · <a href="#slideshows-and-sleep-times">Slideshows</a> · <a href="#automations">Automations</a> · <a href="#entities">Entities</a> · <a href="#actions-reference">Actions</a> · <a href="#data-and-privacy">Privacy</a> · <a href="#what-is-checked-and-how">Checks</a> · <a href="#honest-limits">Limits</a> · <a href="#uninstall">Uninstall</a> · <a href="#support-the-project">Support</a></sub></p>

## Why Art Frame Studio

Art Frame Studio is a Home Assistant integration for the SwitchBot AI Art Frame (first generation) and the AI Art Frame 2. The SwitchBot app shows one frame at a time; this puts every frame of the house, its pictures and its timing in one place in Home Assistant.

- **One library for all frames.** Upload once, group pictures in albums, send them to any frame. Every picture is stored once on your server, in your Home Assistant backups.
- **A wall instead of a list.** Pick a supplied background or a photo of your own wall, drag the frames to where they hang and see what each one shows right now.
- **An image studio.** Crop, straighten, correct perspective, rotate and flip, adjust light and colour and add a mat. The original stays untouched; each frame gets a variant for its orientation.
- **You choose what each frame shows.** One picture that stays, or a shuffled or ordered change through albums, the whole library or the pictures already on the frame. A slideshow can also pick what fits the season, the time of day and your anniversaries.
- **Slideshows and sleep times.** Change pictures as often as you like, on repeating schedules such as every second weekend, let frames sleep at night or while you are away, and keep inside your daily share of SwitchBot requests.
- **Built for automations.** Entities for every frame, thirteen actions, five events and a device trigger for a battery that runs out soon.
- **German and English.** The panel and the setup follow the language of Home Assistant.

## Screenshots

All screenshots show the English interface. They are rendered from the panel's lab build with mock data, never from a real home: the frame, room and album names come from the demo data (some of them are German words), and the pictures are the demo photographs in [`frontend/lab/demo`](frontend/lab/demo/CREDITS.md), taken by the maintainer and published on Unsplash. The script is [`frontend/lab/readme-shots.mjs`](frontend/lab/readme-shots.mjs); the commands are under [Development](#development).

**Wall.** Frames drawn at their real size on a picture of your wall, in light and dark.

<table align="center"><tr>
<td align="center" valign="top"><img width="440" alt="The wall view in the light theme with four frames at real size on a living room wall" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/wall.png"><br><sub>Wall, light</sub></td>
<td align="center" valign="top"><img width="440" alt="The wall view in the dark theme" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/wall-dark.png"><br><sub>Wall, dark</sub></td>
</tr></table>

**Frames.** The list of frames with their picture, state and battery, and one frame in detail.

<table align="center"><tr>
<td align="center" valign="top"><img width="440" alt="The frames page: four frames with their picture, next change and battery forecast, and the library on the right" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/frames.png"><br><sub>Frames</sub></td>
<td align="center" valign="top"><img width="440" alt="The detail page of one frame: its picture in a frame, state, battery, the Slideshow section and the pictures on the frame" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/frame-detail.png"><br><sub>A frame in detail</sub></td>
</tr></table>

**What a frame shows.** The Slideshow section says in one sentence what a frame displays and why. Change opens the editor: the mode (Off, Shuffled, In order, Fitting) and the source (Albums, Whole library or Pictures on the frame).

<p align="center"><img width="720" alt="The detail page of a frame with the Slideshow on Sofa panel open on the right: the modes Off, Shuffled and In order, and the source Albums with a list of albums" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/frame-shows.png"><br><sub>The slideshow editor on a frame</sub></p>

**Library and image studio.**

<table align="center"><tr>
<td align="center" valign="top"><img width="440" alt="The library: albums and sources on the left, a grid of pictures on the right, a search field and filters" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/library.png"><br><sub>Library</sub></td>
<td align="center" valign="top"><img width="440" alt="The image studio with a portrait picture, the crop tool and rulers in centimetres" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/image-studio.png"><br><sub>Image studio, crop</sub></td>
</tr></table>

**Slideshows and sleep times.** The list says for every slideshow how often it changes, when it runs and when the next change comes. The editor asks "How often?" and "When?"; every schedule is one repeating time with a month view to skip a time or add one.

<p align="center"><img width="720" alt="The slideshows page: the list of slideshows, each with how often it changes, its schedules and the time of the next change" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/slideshows.png"><br><sub>The slideshows and when each one changes next</sub></p>

<p align="center"><img width="720" alt="The slideshow editor with the schedule every second weekend open: repeat, days, from and to, the start date with the first time, and the month view" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/slideshow-editor.png"><br><sub>A schedule every second weekend, with its month view</sub></p>

**Pause when nobody is home.** One switch in the settings of a frame stops its changes while nobody is home and saves battery.

<p align="center"><img width="720" alt="The frame settings with the switch Pause when nobody is home turned on" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/frame-settings.png"><br><sub>Frame settings with Pause when nobody is home</sub></p>

## Videos

The Alles Automatisch YouTube channel shows Art Frame Studio from installation to automations, and tested the SwitchBot AI Art Frame itself before. The videos are in German. Every step of Art Frame Studio is also written up in the German guide, [alles-automatisch.de/lernen/art-frame-studio](https://alles-automatisch.de/lernen/art-frame-studio), with the same sections as this README.

<p align="center"><a href="https://www.youtube.com/watch?v=YG9j3th_D0k"><img width="760" alt="Video on YouTube, 26:42, German: E-Ink Bilderrahmen automatisch: SwitchBot Art Frame in Home Assistant" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/video-art-frame-studio.webp"></a><br><sub><b>Art Frame Studio in Home Assistant</b>: your own pictures on both frame generations, automatically · <a href="https://www.youtube.com/watch?v=YG9j3th_D0k">watch on YouTube</a> · <a href="https://alles-automatisch.de/videos/switchbot-art-frame-studio">written guide</a></sub></p>

<p align="center"><a href="https://www.youtube.com/watch?v=rNkDUXucO5I"><img width="480" alt="Video on YouTube, 13:43, German: SwitchBot KI Art Frame im Test: E-Ink Bilderrahmen mit Home Assistant" src="https://raw.githubusercontent.com/dnlbbrg/art-frame-studio/main/docs/images/video-art-frame-test.webp"></a><br><sub><b>The SwitchBot AI Art Frame in a hands-on test</b>: the e-ink frame and its AI pictures · <a href="https://www.youtube.com/watch?v=rNkDUXucO5I">watch on YouTube</a> · <a href="https://alles-automatisch.de/videos/switchbot-ki-art-frame-test">written guide</a></sub></p>

## Install

Art Frame Studio is a custom integration that is not in the default catalog yet. Add it from its GitHub link as a custom repository. Home Assistant 2026.12.0 or newer is required (`hacs.json`).

### Marketplace

The Marketplace is part of Home Assistant since 2026.11 and took the place of HACS.

1. Open **Settings**, then **Marketplace**. On the first visit, accept the risks and choose **Continue**.
2. Choose **Add from link**, enter `https://github.com/dnlbbrg/art-frame-studio` and choose **Add**. If a **Type** field appears, pick **Integration**.
3. Open **Art Frame Studio**, choose **Install**, then restart Home Assistant.

The button below opens the repository in the Marketplace of your Home Assistant:

[![Open the repository in the Marketplace of your Home Assistant](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=dnlbbrg&repository=art-frame-studio&category=integration)

### Manual

Download the source of the [latest release](https://github.com/dnlbbrg/art-frame-studio/releases/latest), copy the folder `custom_components/artframe_studio` into `/config/custom_components/` and restart Home Assistant.

## Quick start

1. Go to **Settings**, **Devices and services**, **Add integration** and pick **Art Frame Studio**.
2. Paste the token and secret from the SwitchBot app (see [Step 2](#step-2-get-token-and-secret-from-the-switchbot-app)). Optionally connect your SwitchBot app account for albums on the frames.
3. Open **Art Frames** in the sidebar and walk through the four setup chapters: frames, walls, a first image and automation.

The integration allows one entry, and the panel is one page for everything. Setup in detail follows.

## Setup

### Step 1: Install Art Frame Studio

[Install](#install) Art Frame Studio from the Marketplace and restart Home Assistant. Then go to Settings, Devices and services, Add integration and pick Art Frame Studio.

### Step 2: Get token and secret from the SwitchBot app

Open the SwitchBot app (version 6.24 or newer), tap Profile, then Settings and About. Tap App version quickly 5 to 15 times until Developer options appear. Open them, copy token and secret and paste both into the setup form. SwitchBot also has a [support article with pictures](https://support.switch-bot.com/hc/articles/12822710195351).

### Daily share of requests

Your SwitchBot account allows 10 000 cloud requests a day for all integrations and the app together. Under Advanced you set how many of them Art Frame Studio may use: between 1 000 and 9 500, 5 000 by default. You can change it later in the options of the integration.

### Step 3: Frames found

After token and secret are checked, the setup lists every AI Art Frame the cloud reports. Each one becomes a device in Home Assistant with its own entities. Other SwitchBot devices on the account are named but left alone.

### No frame found

The sign-in worked but the cloud reports no AI Art Frame. Check in the SwitchBot app that the frame is added to the same account and is online, then search again. You can also finish without a frame: frames added later appear after the integration is reloaded.

### Step 4: What the app account unlocks

The cloud API has no album access. With your SwitchBot app account (email and password) Art Frame Studio can show the album on each frame with thumbnails, save a copy of a picture before it makes room on a full frame, and copy the pictures that are already on your frames into the library. It is also the only way to wake a first generation AI Art Frame, which fetches a new picture only when it is woken. The password is used only to sign in and is not stored.

### Without an app account

Everything else works without it: library, sending, slideshows, sleep times, wall and battery forecast. One exception: a first generation AI Art Frame then shows a new picture only when it wakes by itself, which can take hours. Without an app account the album on the frame stays hidden, nothing is ever deleted on a frame, and a full frame refuses new pictures until you make room in the SwitchBot app.

### Two-factor sign-in

App accounts that sign in with a confirmation code cannot be connected. Leave both fields empty and continue without an app account.

### Step 5: First run in the panel

After setup, Art Frames appears in the sidebar. The first visit walks you through four chapters: frames, walls, a first image and automation. Every "Learn more" link in the panel sits right after the sentence it explains and opens the matching section of this README. The views share one page edge, so the wall picture uses the full width.

### Name and orient the frames

Give each frame a name, tell the panel whether it hangs in portrait or landscape and pick its size and frame colour, so the wall and the image studio draw it true to life.

### Create walls

A wall is a picture of a place with your frames on it. Pick a supplied background or upload a photo of your own wall, then drag the frames to where they hang.

### The first image

Pick a picture from the library or upload one and send it to a frame. The panel follows the job until the frame shows it.

### The first slideshow

The last chapter offers a first slideshow for your frames and shows the actions you can use in automations.

### Change or disconnect the app account

In the options of the integration you can connect a different app account or disconnect it. After disconnecting, albums and the backup before making room are off. The pictures on the frames stay as they are.

### Renew token and secret

SwitchBot creates a new token when you sign out and in again in the SwitchBot app. Home Assistant then asks you to re-authenticate: copy the new token and secret from the developer options. Library, walls and slideshows are kept.

### Sign in to the app account again

When the stored app sign-in stops working, a repair asks for the password once. Until then the albums on your frames and the backup before making room are missing.

### Who may do what: admins and other users

Every Home Assistant user can open the panel, look at frames, walls and activity and send pictures. Setting up, changing slideshows, sleep times, walls and frame settings in the panel, uploading and the options of the integration are for admins. The entities of a frame follow Home Assistant's own entity permissions instead: every normal user can operate Rotation, Rotation album, Rotation interval, Orientation, Turn upside down, Pause when nobody is home, Sleep mode and the sleep time switches, for example on a dashboard. The action `stop_rotation` stays admin only.

### Remove Art Frame Studio

Remove the integration under Settings, Devices and services. The library under /config/artframe_studio is kept on purpose; a repair tells you where it is so you can delete the folder if you no longer need it.

## Troubleshooting

### Token or secret is not accepted

Copy both again from the SwitchBot app: Profile, Settings, About, Developer options. Signing out and in again in the app creates a new token, so an older copy stops working.

### The Home Assistant clock is wrong

The SwitchBot cloud refuses every request with a wrong time. Token and secret are fine. Fix the clock of the Home Assistant host (time sync) and try again.

### SwitchBot cloud not reachable

Home Assistant gets no answer from the cloud. It is usually the internet connection or a short outage at SwitchBot. Try again in a few minutes.

### Daily limit reached during setup

The account has used its 10 000 requests for today. From midnight it works again.

### The cloud reports no frame

The account you signed in with has no AI Art Frame. Check that the frame is added in the SwitchBot app under the same account, then search again.

### The app account cannot be connected

Email or password is not accepted, or the sign-in service of the SwitchBot app does not answer. Check both by signing in to the SwitchBot app, or leave both fields empty to continue without an app account.

### App sign-in expired

SwitchBot no longer accepts the stored app sign-in. The panel shows a banner and Home Assistant a repair. Sign in again through the repair or the options of the integration.

### Something unexpected happened

The details are in the Home Assistant log under custom_components.artframe_studio. Try again; if it keeps happening, download the diagnostics and attach them to an issue.

### Image sent but not shown

A job ends as failed when the frame never got or never showed the picture. The activity row names the reason. Check that the frame is online and has room, then send again.

### Not confirmed

After the upload Art Frame Studio asks the frame what it shows at 10, 20, 30, 45, 60, 90, 120 and 180 seconds. If the reported picture never matches, the job ends as not confirmed. The picture may still have arrived; check the frame.

A first generation AI Art Frame (13.3 inch and others) needs one more step: SwitchBot reports a picture as selected before the frame has fetched it. Art Frame Studio therefore wakes the frame after the upload, looks into its memory and says shown only when the picture is there. The activity row names what is missing:

- The frame has not fetched it: it was offline or slept through the wake calls. The picture appears at its next wake. Bring the frame closer to the router or charge it when this happens often.
- The memory is full: delete a picture from the frame.
- No app account: without it nothing can wake the frame or look into its memory. Connect the account in the options of the integration.

### Replaced by another image

A newer job for the same frame took the place of this one before it was shown.

### Not delivered after 30 minutes

A job that waited more than 30 minutes behind another job for the same frame expires. The frame keeps its previous picture. An offline or sleeping frame alone does not make a job expire.

### Frame full or error 402 and 7301

A frame holds ten pictures. To make room, Art Frame Studio deletes the oldest one that is not on display, but only with a connected app account and only after saving a copy. On a first generation frame, pictures still waiting for a place can go too. Without that, the job fails and a repair asks you to connect the app account or delete a picture in the SwitchBot app.

A first generation frame can stop taking pictures before it holds ten. When three wakes in a row bring nothing in, Art Frame Studio makes room before the next picture, as if the frame were full.

### Picture too large for the frame

Each picture is sent as a variant of 1200×1600 or 1600×1200 pixels of at most 650 KB. If it cannot be compressed below that, the job fails. Simplify the picture or crop it differently.

### Upload on Gen 1 missing from the slideshow

On first generation frames an uploaded picture does not join the frame's own slideshow. Use a slideshow in Art Frame Studio instead.

### Picture upside down or turned

Tell the frame how it hangs: in the frame settings turn on Mounted upside down, or change the orientation in the frame detail.

### Frame is offline

The cloud reports the frame offline. Check the power or battery and the Wi-Fi, then use Check again. After a day offline a repair in Home Assistant names the frame. A picture you send meanwhile still goes to the cloud. The frame shows it as soon as it checks in. A first generation frame may only be asleep, so with the app account Art Frame Studio tries to wake it up to twice per picture. When the cloud stores a picture you sent without selecting it, it is sent once more first.

### HEIC is refused

The server does not read HEIC. The panel converts HEIC in the browser where it can, in practice Safari. Other browsers show "This browser cannot convert HEIC. Open the panel in Safari or export the photo as JPEG." Export the picture as JPEG on the phone or set the iPhone camera to Most compatible.

### File too large or too many megapixels

Uploads are limited to 40 MB and 80 megapixels per file. Scale the picture down before uploading.

### No space on the server

Below 5 GB free on the server a repair warns you; below 1 GB Art Frame Studio accepts no new pictures. Empty the trash of the library or free space on the server.

### The library makes backups large

The library lives under /config/artframe_studio and is part of every Home Assistant backup. From 10 GB a repair asks you to check that your backup target has room.

### An image cannot be moved to the trash

Pictures that a slideshow or a frame still uses are protected. Remove them from the album or slideshow first.

### A media source delivers no images

The import only lists image files. Check in the Home Assistant media browser that the source holds pictures and that Home Assistant can read it.

### Pictures from the frames are not saved

Saving the frames' pictures needs a connected app account. It downloads at most 200 pictures a day and retries after 15 minutes when SwitchBot does not answer.

### The library is still there after removal

The library folder is kept when you remove the integration. Delete /config/artframe_studio if you no longer need the pictures.

### Request budget used up

The day's share is used up. Status reads and confirmations stop until midnight; 500 requests stay in reserve for commands. Raise the share in the options of the integration or wait.

### A slideshow cannot be saved

The panel names the reason under the form, for example an interval below the shortest allowed one or an album without pictures.

### A slideshow never changes

The sleep times of its frames cover every time of the slideshow. Shorten a sleep time or change the slideshow's times.

### A slideshow is paused

A slideshow pauses while its frames are asleep or the request budget is used up, and continues on its own afterwards. For an offline frame it keeps sending: the frame shows the latest picture once it is back.

### Quiet hours now apply to several slideshows

Former per slideshow quiet hours became sleep times for the whole frame, so other slideshows on that frame also stop during that time. Check the sleep times.

### Deprecated quiet hours fields

An automation passes quiet_hours_start or quiet_hours_end to artframe_studio.start_rotation. The fields still work but will be removed. Create a sleep time instead.

### Saved data from a newer version

You went back to an older version of Art Frame Studio after a newer one wrote its saved data. The older version cannot read that data and does not start, so it overwrites nothing. A repair names the file. Install the newer version again, or restore a Home Assistant backup made with the version you run now.

### What the integration cannot do

It cannot change frame settings such as brightness, it cannot read the album without the app account, and it cannot show a picture faster than the frame wakes up and downloads it.

### Notices under Repairs

Art Frame Studio raises these repairs in Home Assistant under Settings, System, Repairs. Each one links to the matching section here.

| Repair | Severity | When it appears | Goes away |
|---|---|---|---|
| A frame is full | Warning | A frame refused an upload because its album holds ten pictures. | After the next picture was shown on that frame. |
| A frame is offline | Warning | The cloud reports the frame offline for more than a day. | When the frame is online again. |
| App account sign in failed | Warning, fixable | SwitchBot no longer accepts the saved app sign-in. The repair asks for the password once. | After a successful sign in. |
| Home Assistant's clock is off | Error | SwitchBot rejects the signed requests. | After a signed request went through again. |
| Today's request budget is used up | Warning | The day's share is used. | After local midnight. |
| Your library is still here | Warning | You removed the integration; the library folder stays. | When the integration is set up again. |
| Little storage left on the server | Warning | Less than 5 GB are free. | When enough space is free again. |
| The library makes backups large | Warning | The library passed 10 GB. | When it is smaller again. |
| A slideshow never changes the picture | Warning | Sleep times cover every time of an enabled slideshow. | When the slideshow can run again. |
| Sleep times now apply to more than one slideshow | Warning | Former quiet hours became sleep times of the whole frame. Review your slideshows. | Informational, not tied to a state. |
| Quiet hours fields are deprecated | Warning | An automation passes `quiet_hours_start` or `quiet_hours_end`. | Remove the fields from the automation and create a sleep time. |
| A slideshow condition is missing | Warning | The switch, helper or schedule of an "Only when" condition is gone from Home Assistant, so the slideshow waits. | When you choose another entity, remove the condition or the entity is back. |
| Saved data from a newer version | Error | See [Saved data from a newer version](#saved-data-from-a-newer-version). | After the newer version runs again. |

## Wall and frames

### The wall

The wall shows your frames on a picture of the place where they hang, with what each one shows right now.

### Places and the overview

Each place is a tab, in one row. Rooms from Home Assistant do not regroup the walls: every wall keeps its own tab.

### Edit the wall

Admins can drag frames, add frames, change the background and undo or redo until they save.

### Scale and real size

The scale says how wide the wall is in metres, so frames are drawn at their real size. Correct it if your photo shows more or less wall.

### Background and your own wall photo

Pick one of the supplied backgrounds or upload a photo of your own wall.

### Send an image from the wall

Tap a frame or use the list of frames under the wall to pick a picture for it.

### Present

Present shows the wall full screen without controls, for a tablet on the wall or a spare screen. Start it with the full screen button in the wall toolbar (on a narrow screen in the page toolbar) or the key F. With several walls, swipe or use the arrow keys to move from one to the next; the controls fade out after a few seconds without input. Esc or F ends it. The panel asks the browser to keep the screen on while it presents, where the browser allows it.

### The frames list

The frames page lists every frame by floor and room with its picture, state and battery.

### What the states mean

Online and offline come from the cloud. Asleep means a sleep time, away, the sleep switch or a pause while nobody is home holds the frame. A running job shows its phase.

### Rooms from Home Assistant

Assign each frame device to an area in Home Assistant and the panel groups frames by floor and room.

### A frame in detail

The detail page shows the current picture, notices, the next change, the album, the history, size and orientation, battery and device data.

### Check again

Check again asks the cloud for the frame's status now. It costs one request of the day's share.

### The More menu

Show only for a while, pause or resume the slideshow, download the current image, open the frame settings, delete the oldest image or open the guide to this menu. Editing the shown picture is the separate Edit button in the control bar.

### On the frame: the album

With an app account the panel lists the pictures stored on the frame, at most ten. A tap on one opens its library copy ("Open in the library") and the way back leads to the frame. A picture that is in the library trash but still on the frame is dimmed and marked.

Administrators get a "…" menu on every picture (on a touch screen a tap on the picture opens it): "Open in the library" and "Delete from frame". Deleting is held, not tapped: keep pressing until the entry is filled. Before a picture leaves the frame, Art Frame Studio checks its copy in the library, and the copy stays there. The picture on display is never deleted ("On display right now. Send another picture first."). A frame that is asleep lets go at its next wake: the picture is dimmed with a moon until then, and the panel says so instead of claiming it is gone. When pictures lie in the trash but are still on the frame, the notice under the strip offers "Delete from the frame too", which deletes them one after the other and says how many are left if one fails. Pictures that take a place on the frame but are in no album are only counted in a notice and are never deleted. Trashing the library's copy of a frame picture offers the same, unchecked: "Delete from <frames> too".

### History

The last jobs of this frame; the activity page has all of them.

### Orientation and mounting

Portrait or landscape decides which variant is sent. Upside down turns the picture by 180 degrees.

### Size, frame colour and mat

Size, frame colour and mat only change how the panel draws the frame. Until you set them, the panel assumes a size.

### Frame settings

Name, orientation, "Mounted upside down", the white border and the background when fitting of one frame. It also holds "Pause when nobody is home" (see [Pause when nobody is home](#pause-when-nobody-is-home)). Size and frame colour sit under "Size and frame" on the frame's page.

### Device data

Model, generation, firmware, resolution, mounting, requests today and the device ID.

## Library

### Upload images

Drop files on the library or use the upload button. In an open album, "Add images" and a file dropped on the page put the new pictures straight into that album. Every picture is stored once on the server. A photo is stored at most 2400 pixels on the long edge, at quality 88, and a picture that is smaller is never enlarged. The original you download is that stored file: the location in the photo's EXIF data is not kept.

### File formats and limits

The server accepts JPEG, PNG, WebP, GIF, BMP and MPO up to 40 MB and 80 megapixels per file. HEIC is converted in the browser (see below); importing from a media source does not take HEIC.

### HEIC from the iPhone

HEIC photos are converted in the browser, in practice in Safari, before they are uploaded. Other browsers cannot read HEIC; export the photo as JPEG there.

### Duplicate images

A file that is already in the library is not stored a second time. It joins the album you uploaded it to, and the panel says that the picture was there already. A picture you had moved to the trash comes back instead of being stored again. When a new picture only looks like one that is in the library (another export of the same photo), the panel offers to merge them. Merging keeps the better version, gives it the albums of the other and moves the other to the trash, where you can restore it. "Keep both" is remembered, so the pair is not offered again.

### Tidy the library

A one-time job that tidies the pictures you had before. It stores photos at most 2400 pixels on the long edge at quality 88 (graphics stay as they are), gives pictures a title from place and date, and merges duplicates into the best version, which takes over the albums, edits and the link to the frames. Administrators see a notice above the grid on "All images". "See preview" checks the library without changing anything and shows what would change: the storage saved, the new titles and every group of duplicates. A group you do not want merged can be kept apart. "Tidy up" then runs in Home Assistant, so you can close the panel, and it can be paused and continued. What was merged lies in the trash and can be restored for at least 30 days. Copies from a frame stay there as the frame's backup until you empty the trash; the picture that stays can be deleted like any other.

### Place names

Titles name the nearest town of the photo's GPS position from a list that ships with the integration. Nothing is looked up on the network. Place names: [GeoNames](https://www.geonames.org) (geonames.org), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

### Storage on the server

Settings shows how much the library uses and how much is free on the server. The About list there has the entries "Documentation", "Actions for automations", "Automation examples", "What Art Frame Studio cannot do" and "Report a problem"; administrators also find "Open integration options" and "Download diagnostics".

### Albums

Albums group pictures for sending and slideshows. A picture can be in several albums. An album is renamed in a dialog.

### Search, sort, filter

Search by title, filter by format and source. A picture you sent to a frame stays in the library once; the original carries a quiet mark with the frame's name ("on Sofa", or just "Sofa" while the frame shows it). "From frames" lists only pictures that exist on a frame alone. When you update, a one-time merge moves frame copies of pictures that are already in the library to the trash and links the frame to the library picture.

### Select several images

Select several pictures to send, add to an album or move to the trash together.

### Import from Home Assistant media

Admins can import pictures from Home Assistant media sources into the library.

### Save the pictures from the frames

With an app account the pictures already on your frames are copied into the library. A picture you sent from the library is not copied again: its tile names the frame that holds it, and "From frames" lists only pictures that exist on a frame alone. Copies saved before this lie in the trash once their picture is found in the library, and their frame link moves to that picture.

### Trash

Pictures in the trash are deleted for good after 30 days.

### Download and ZIP

Download a single picture from its menu, or a whole album as ZIP from the album's menu or from Settings.

### The library in the media browser

The library also shows up as a media source in the Home Assistant media browser.

### Library and backup

The library lives under /config/artframe_studio and is included in every Home Assistant backup.

## Image studio

### Open the image studio

Open a picture and choose Edit. Changes are stored as a recipe; the original stays untouched.

### Which frame you edit for

Portrait and landscape frames have their own crop. Pick the frames you edit for at the top.

### Crop

Drag the frame or its corners, rotate in 90 degree steps or mirror.

### Straighten and perspective

Straighten tilts the picture; perspective corrects converging lines.

### Zoom, position and resolution

Zoom and position move the crop. The panel warns when the crop has fewer pixels than the frame shows.

### Fill or fit in

Fill crops to the frame. Fit in shows the whole picture with a background around it.

### Light and colour

Exposure, contrast, highlights, shadows, saturation, warmth and sharpness, plus two helpers.

### Border

A mat around the picture with its own width and colour.

### E-Ink preview

The preview shows the picture as the frame's colour display will.

### Save and send

Save keeps the recipe. Send renders the variant and sends it to the chosen frames.

### What happens to the image when sending

The picture is rendered at 1200×1600 or 1600×1200 pixels and compressed to at most 650 KB.

### Keyboard shortcuts

The studio lists its shortcuts in its More menu.

## Sending images

### The send window

Pick frames, fill or fit in, and optionally only for a while.

### Only for a while

Shows the picture for a set time, then restores the previous one.

### Offline and sleeping frames

An offline or sleeping frame does not hold a job back: the cloud takes the picture and the frame shows it when it next checks in or wakes.

### The phases of a job

Queued, preparing, backing up, making room, uploading, confirming, then shown, replaced, not confirmed, failed, cancelled or expired.

### How confirmation works

After the upload the frame is asked what it shows. A picture counts as shown when its image hash differs by at most 6. A first generation frame is also woken, up to four times in about 80 minutes, and must hold the picture in its own memory; that takes the app account. When the cloud does not select the picture within about three minutes, it only waits in the album: Art Frame Studio then takes it out and sends it once more.

### Showing, replaced, not confirmed

The frame's own report can lag behind. Check again asks the cloud for the current state.

### How long an image change takes

Usually under a minute, longer when the frame has to wake up first.

### Cancel and expiry after 30 minutes

A job can be cancelled until the upload starts. A job that waits more than 30 minutes behind another job for the same frame expires.

### Frame full: ten images and making room

A frame holds ten pictures. With an app account the oldest one is saved and deleted to make room.

### Delete the oldest image from the frame

The More menu deletes the oldest picture on the frame by hand, the one added first (its position in the frame's album, not a number on the frame). The dialog shows it first, its copy in the library is checked before it goes and stays there.

### The frame's slideshow

The frame's own slideshow can override the slideshow set in Art Frame Studio. Set it to Static in the SwitchBot app.

### Next and previous on the frame

Steps through the pictures stored on the frame.

### Activity

Every job of every frame with its phases and reason. The filters sit on one line above the list: the result, the frame and a search field. With long frame names the search wraps below the filters.

## Slideshows and sleep times

### What a slideshow does

A slideshow changes the picture on its frames from an album, the whole library or the pictures on the frame. You decide how often it changes and when it runs.

### Create a slideshow

Pick frames, album and order, then answer two questions: how often the picture changes and when the slideshow runs.

### How often the picture changes

"How often?" in the slideshow editor is one choice: every 15 minutes, every 30 minutes, hourly, every 3 hours, every 6 hours, every 12 hours, once a day, or "Other". "Other" takes a number and a unit (minutes, hours or days) from 15 minutes up to 7 days. For less often than every 7 days, add a schedule under "When?" instead.

"Once a day" means every 24 hours. A longer whole number of days is worded as its days: 48 hours reads "every 2 days", 7 days "once a week".

Every row shows about how many pictures a day it makes. A slideshow with schedules shows "Up to", because it is counted by its busiest day and not by the average of the week: a weekend of all-day changes uses its whole share on those days. With a condition under "Only when" the figure says "at most", because nobody can know in advance when the condition holds.

The shortest interval grows with the number of frames of the slideshow: max(15, ceil(n × 7.5 / 5) × 5) minutes. A row below it is off and says how many frames it is too often for.

### When a slideshow runs

"When?" is the second question of a slideshow, after "How often?". It has two choices:

- "Always" (the default): the slideshow runs all the time, except in the sleep times of its frames.
- "On a schedule": the slideshow runs only in the times of its schedules. Outside them it sends nothing: the frame keeps its picture and is not woken, which saves battery.

A schedule is one repeating time. You set:

- **Repeat**: every N days, every N weeks on the days you tick, or every N months on a day of the month ("the 15th", "the last day") or on a weekday ("the first Sunday", "the last Friday").
- **All day**, or **From** and **To**. "To" may be on the next day or up to 7 days later, so "Friday 16:00 to Sunday 18:00" is one schedule. A schedule lasts at most 7 days in a row.
- **From** (start date): where the counting starts. For "every 2nd week" the week of the start date is the first counted one. The editor names that week and the first time under the field, so you see which weekend counts first. Nothing runs before 00:00 of the start date, so a weekend that began before it only runs from there.
- **Ends on** (end date): optional. A time that starts on or before that date keeps its whole window.
- **Album at this time**: optional. "Same as the slideshow", or an album that replaces the slideshow's pictures while this schedule runs. It works with the sources albums and library.

The editor writes every schedule as a sentence and the whole slideshow as one sentence at the top, for example „Wechselt stündlich zu einem zufälligen Bild aus dem Album Kinderzimmer, jede 2. Woche von Freitag 16:00 bis Sonntag 18:00 ab 19. Dezember 2026 und jeden Mittwoch von 14:00 bis 18:00.“ Read it before you save. Under the schedules, "Coming up" lists the next times in words, and every schedule appears in it at least once.

**Skip a time or add one.** Each schedule has a month view. Tap a time to skip it. Tap a free day to start an extra time there with the same hours. Times that no longer fit after you change the rhythm stay stored and have no effect; the schedule names them, and "Remove" deletes them. Changing the rhythm back brings them back. A skipped time and an extra time are exceptions, and the sentence says "mit Ausnahmen" while one has an effect.

**Several schedules.** The slideshow runs while any of them is running. They may overlap. When overlapping schedules have an album each, the first schedule in the list that has one decides which album is shown.

**Outside the times.** "Picture stays" (the default) sends nothing. "Pictures from the slideshow's source" keeps the slideshow running with its own pictures between the schedules; it is available once a schedule has its own album, so that one slideshow shows Kim's album while Kim is here and the family album otherwise.

**Editing a running time.** The saved schedules decide from the moment you save. If your edit ends the time that is running now (you skip it, move the start date past it or set an earlier end date), the slideshow stops at once, and the editor says so before you save. A schedule that is running when you save it changes the picture right away if the last change is older than the interval.

**Daylight saving time.** Times are wall clock times in Home Assistant's time zone. A night window from 22:00 to 6:00 lasts 7 hours on the night the clocks go forward and 9 hours on the night they go back. The repeated hour counts both times it passes.

**Examples** (the sentences are shown as the German panel writes them):

1. **A guest, Kim, comes every second weekend and every Wednesday afternoon.** Under "How often?" choose "Hourly", under "When?" choose "On a schedule" and add two schedules. First: repeat every 2 weeks on Friday, from Friday 16:00 to Sunday 18:00, start date Saturday 19 December 2026. Its sentence is „Jede 2. Woche von Freitag 16:00 bis Sonntag 18:00, ab 19. Dezember 2026“. The first weekend starts on that Saturday at 0:00, because the Friday before the start date is cut off; the next ones are Friday 1 January and every second week after. Second: every week on Wednesday from 14:00 to 18:00, „Jeden Mittwoch von 14:00 bis 18:00“. Outside these times the frame keeps its picture.
2. **Kim comes a week later in January.** Open the first schedule, go to January in its month view, tap Friday 15 January (it is skipped) and Friday 22 January (an extra time starts there). The sentence becomes „…, außer am 15. Januar 2027, zusätzlich am 22. Januar 2027“, and 29 January stays, because an exception does not shift the rhythm.
3. **A new picture every 3 days.** Under "How often?" choose "Other" and 3 days; "When?" stays "Always". The sentence says „Wechselt alle 3 Tage zu einem zufälligen Bild aus dem Album Familie.“ To let albums take turns, use "Once a day" and two schedules that repeat every 6 days, all day for 3 days: the first starts on 1 January 2027 with the album Urlaub, the second on 4 January with the album Familie. Each sentence reads „Alle 6 Tage ganztägig für 3 Tage, ab 1. Januar 2027“ (and „…, ab 4. Januar 2027“). Urlaub runs 1 to 3 January, Familie 4 to 6 January, Urlaub 7 to 9 January, and so on. With three albums repeat every 9 days and start on 1, 4 and 7 January.
4. **Weekday mornings.** One schedule, every week on Monday to Friday, from 7:00 to 9:00: „Werktags von 7:00 bis 9:00“.
5. **The first Sunday of the month.** One schedule, repeat every month on the first Sunday, all day, start date 1 January 2027: „Jeden ersten Sonntag im Monat ganztägig, ab 1. Januar 2027“. The times are 3 January, 7 February, 7 March, 4 April and 2 May 2027.
6. **A holiday stay.** One schedule, every day, all day, from 19 July to 1 August 2027: „Jeden Tag ganztägig, vom 19. Juli bis zum 1. August 2027“. After the end date the row on the Slideshows page says "Over" and the slideshow stays enabled, so you can extend the end date.

### Only when

"Only when" narrows a slideshow further: it runs while its schedules (if it has any) say so and every condition holds. A slideshow can have each kind once:

- **Home**: "When someone is home" or "When nobody is home" (after 15 minutes with nobody home). "Who counts?" picks persons from Home Assistant; with nobody picked every person counts. A person whose state is unknown counts as home, so a broken tracker never stops a frame.
- **Switch**: runs while a switch, helper (toggle), binary sensor or schedule of Home Assistant is on, or while it is off.

While a condition does not hold the slideshow sends nothing and the frame keeps its picture and saves battery. When the condition holds again, the picture changes once right away if the last change is older than the interval. A condition cannot be predicted, so the cost line says "at most".

If the entity of a condition is gone from Home Assistant, the slideshow waits, its row and editor say "Condition missing" and a notice appears under Repairs. Choose another entity or remove the condition; the notice clears itself.

### Pause when nobody is home

In the settings of a frame, "Pause when nobody is home" (off by default) stops every change of that frame while nobody is home: the frame keeps its picture and is not woken. As soon as someone comes home, it carries on with at most one change. "Counts" names the persons that count; "Change" opens "Who counts?", one list for all frames, saved on each tap, and with nobody picked every person counts. "Nobody home" is decided after 15 minutes without anyone home.

A picture that an automation sends to such a frame in the meantime is kept: the newest one per frame is sent when someone comes home, and the action answers that it was held. Pictures you send from the panel go out at once. A picture sent later wins over an older kept one, whether you or an automation sent it, and a picture you send by hand wins over the automatic changes of a slideshow. A kept picture does not cut a temporary show short: it is shown when the show ends. Under the switch the frame settings count the changes skipped in the last 30 days. The switch is disabled until Home Assistant knows a person with a device tracker.

### Shuffled or in order

Shuffled picks at random without repeats; in order follows the album.

### Pictures that fit the day

With "Fitting" a slideshow picks from its albums or the library what fits now: snow in winter, evening light in the evening, Christmas trees in December, a picture taken on this day some years ago. Pictures still take turns, so none comes back before the others that fit had theirs. When fewer than two pictures fit, chance decides among the others too; a picture of another occasion, such as a Christmas tree in July, stays out as long as two others are left. The pictures on a frame cannot be used for it, they only go in order.

The editor shows what would run now. A picture that was picked for a reason says so below it. You can also look ahead to this evening, Christmas Eve and midsummer. The page of a frame says why its picture was picked.

**Understand the pictures.** Without any AI, the date and time a picture was taken count. If Home Assistant has an AI Task entity that can look at pictures (for example from Google Gemini, OpenAI or a local Ollama), you can let it look at your pictures. It notes season, time of day and occasion, nothing else.

- It is off until you agree. The panel names the AI that receives the pictures.
- Only pictures of fitting slideshows are sent, as a reduced copy, one at a time and at most 300 a day.
- A picture the AI has understood is not sent again unless it changes. After an unusable answer it is tried a second time, then its date and time count. A change of picture never waits for the AI: if it does not answer, the slideshow keeps running with what is known.
- Your provider may charge for the requests.

**Your days.** Under "Your days" you enter dates of your household, for example a wedding anniversary, each with an album. On that day every fitting slideshow shows only pictures from that album. With a year the frame counts along: "Wedding anniversary, 12 years". 29 February counts on 28 February in other years.

### Shortest interval

At least 15 minutes, longer with more frames: max(15, ceil(n × 7.5 / 5) × 5) minutes.

### When the request budget is not enough

A change usually costs up to 11 requests (a status read, the upload, the confirmation checks and the delete of the picture it replaces), 3 when it only steps on the frame's own pictures. Now and then the cloud passes a picture over on a first generation frame with a SwitchBot app account: it is then sent once more and that change costs up to about 20. An upload the cloud reports as failed, or that did not reach the album after an unclear answer, is tried again and counts each time. The estimates leave these rare cases out. The editor warns when a slideshow would use more than the share. A slideshow with schedules is counted by its busiest day, not by the average of the week.

### The suggestion to start with

Every 180 minutes, quiet from 22:00 to 7:00.

### What moves a change

Sleep times and a used up budget pause or shift changes.

### Sleep times

A frame sleeps during its sleep times, when you are away and while the sleep switch is on. A frame that pauses while nobody is home rests then as well.

### Create a sleep time

Pick days, from and to, and frames.

### Past midnight and daylight saving time

A sleep time past midnight belongs to the day it starts.

### Away

Away puts every frame to sleep until the day you come back. On the Slideshows page, in the sleep times, choose Away, pick the date under Back on and turn it on; the page shows how many planned changes it skips. The frames wake at 0:00 on that day, unless a sleep time still runs then. You can end it early on the same page. An automation can hold frames asleep until a time with the action `artframe_studio.sleep` and its `until` field.

### Sleep mode by switch

The sleep switch holds frames asleep until it is turned off.

### What a sleep time saves and what it does not

No changes during sleep save requests and battery. On waking a frame changes at most once. Manual sends still go out.

## Battery and requests

### The request budget

Art Frame Studio uses at most its daily share of the account's 10 000 requests.

### What counts and what does not

Cloud requests count. App account calls have their own limit and do not count.

### Daily share and reserve

Between 1 000 and 9 500, 5 000 by default. 500 stay in reserve for commands.

### How often the frames are polled

Every 5 minutes for 10 minutes after a command, every 15 minutes otherwise, every 30 minutes when more than 70 % of the share is used.

### Tight and used up

From 85 % the budget is tight. Used up means status reads stop until midnight.

### A worked example

Settings shows "Requests today" against one base, your daily share, for example 1,400 of 5,000 (28 %). Each frame row shows its absolute number of requests, and a line such as "Plus 12 requests without a frame (device list), 1,412 in all" adds the calls that belong to no frame. The week chart is titled "Recent days".

### The battery forecast

Estimates how long the battery lasts from the recent drop.

### Where the forecast gets its numbers

From the battery readings of the last days.

### What the forecast shows

An estimate, a lower bound or not enough data yet.

### Vendor figures

SwitchBot's stated runtime, linked to its source.

### Charge soon: the trigger

A device trigger fires when the battery lasts less than a set number of days.

### Low battery lengthens the interval

Below 30 % the shortest time a picture stays (15 minutes) doubles to 30 minutes. A longer interval, such as 3 hours, stays as set. When the forecast knows the battery would not last about 14 days at your interval, the shortest time also grows, up to 24 hours. The editor says so.

## Automations

### Actions

show_image, show_random, show_temporarily, restore, next, previous, import_media, start_rotation, stop_rotation, delete_from_frame, sleep, wake and tidy_library.

### Show an image

artframe_studio.show_image sends a library picture, a media item or a web address to a frame. Give exactly one of `image_id`, `media_content_id` or `url`.

```yaml
actions:
  - action: artframe_studio.show_image
    target:
      device_id: "<device ID of the frame>"
    data:
      image_id: "<ID of a library image>"
      fit: contain
```

### Show a random image

artframe_studio.show_random picks a picture from an album.

### Show for a while and restore

artframe_studio.show_temporarily shows a picture for a duration (30 minutes by default); restore brings the previous one back.

### Sleep and wake

artframe_studio.sleep and artframe_studio.wake, or the sleep switches.

### Entities per frame

Every frame is a device with the entities listed under [Entities](#entities).

### Events and triggers

Five events fire on the Home Assistant event bus. Use them in an automation as an event trigger. All payloads carry `device_id`, the ID the SwitchBot cloud gives the frame, not the device ID of Home Assistant.

| Event | Fires when | Data |
|---|---|---|
| `artframe_studio_image_shown` | A picture was confirmed on the frame. | `device_id`, `delivery_id`, `image_id`, `source` |
| `artframe_studio_delivery_finished` | A job ended, in any final phase: shown, replaced, not confirmed, failed, cancelled or expired. | `device_id`, `delivery_id`, `image_id`, `phase`, `source`, `error` |
| `artframe_studio_sleep_started` | A frame fell asleep. | `device_id`, `reasons` (a list of `plan`, `away`, `nobody_home` or `hold`), `until` (ISO time or `null`) |
| `artframe_studio_sleep_ended` | A frame woke up. | `device_id`, `slept_from` (ISO time), `skipped` (planned changes it missed), `wake_change` (whether it changed once on waking) |
| `artframe_studio_send_held` | An automation tried to send to a frame that pauses while nobody is home. | `device_id`, `reason` (`nobody_home`), `kept` (whether the picture is kept for when someone comes home) |

Each frame also has an event entity, Image, that fires `shown`, `replaced` or `failed` with `delivery_id`, `image_id`, `source` and `error`; it is the easier choice in the automation editor.

```yaml
triggers:
  - trigger: event
    event_type: artframe_studio_delivery_finished
    event_data:
      phase: failed
actions:
  - action: notify.notify
    data:
      message: "A picture did not reach its frame: {{ trigger.event.data.error }}"
```

### Device trigger: battery runs out

Frames with a battery offer a device trigger that watches the Battery runtime sensor of the frame and fires once when the forecast falls below the number of days you choose: 1 to 60, 7 by default. In the automation editor pick the frame as the device; the trigger reads "Battery runtime lasts less than 7 days" with the frame name in front.

### Examples

The activity page lists copyable examples. The [action reference](#actions-reference) lists every field.

### Diagnostics and log

Download diagnostics from the integration page. The log is under custom_components.artframe_studio.

## Entities

The integration has no YAML. It creates devices, one per frame plus one for the integration itself. Entity ids follow the names you give in Home Assistant. A frame only gets the entities its model and your setup support, for example no Display mode on a first generation frame and no Images on frame without the app account.

### Per frame

| Entity | Type | What it tells or does |
|---|---|---|
| Online | Binary sensor | Whether the SwitchBot cloud reports the frame online. |
| Asleep | Binary sensor | On while a sleep time, away or the sleep switch holds the frame. Attributes: `reason`, `plan_ids`, `until`. Works without the cloud. |
| Battery | Sensor, % | Battery level. |
| Battery runtime | Sensor, days | The forecast. Attribute `status`: `estimate`, `lower_bound`, `collecting`, `rising`, `not_draining`, `stale` or `no_history`. |
| Images on frame | Sensor | How many pictures the frame stores. Needs the app account. |
| Last image change | Sensor, timestamp | When the shown picture last changed. |
| Delivery | Sensor, enum | The phase of the latest job: `queued`, `preparing`, `backing_up`, `evicting`, `uploading`, `confirming`, `shown`, `replaced`, `unconfirmed`, `failed`, `cancelled` or `expired`. Attributes: `delivery_id`, `image_id`, `source`, `error`. |
| Current image | Image | The picture the cloud reports for the frame. Attribute `reported_may_lag`. |
| Image | Event | `shown`, `replaced` or `failed` after each job. |
| Rotation | Switch | Turns the frame's slideshow on or off. |
| Sleep mode | Switch | Holds the frame asleep until you turn it off. An away date stays when you turn it off. |
| Pause when nobody is home | Switch | Stops this frame's changes while nobody is home (see [Pause when nobody is home](#pause-when-nobody-is-home)). |
| Rotation interval | Number, 15 to 10080 min | Minutes between changes (configuration). |
| Rotation album | Select | The library album the slideshow draws from (configuration). |
| Orientation | Select | Portrait or landscape (configuration). |
| Next image, Previous image | Button | Step through the pictures stored on the frame. |
| Turn upside down | Button | Turns the mounting by 180 degrees (configuration). |
| Firmware | Sensor | Firmware version (diagnostic). |
| Display mode | Sensor | Display mode as the cloud reports it (diagnostic, not on first generation frames). |
| Data age | Sensor, seconds | Age of the last status (diagnostic, off until you enable it). |

### On the integration device

| Entity | Type | What it tells or does |
|---|---|---|
| SwitchBot cloud | Binary sensor | Whether the last status reads reached the cloud (diagnostic). |
| App login | Binary sensor | On while the app account needs a new sign in. Only exists with an app account (diagnostic). |
| API calls today | Sensor | Requests counted today against your share. Attributes: `status_reads`, `commands`, `confirmations`, and `app_calls` with an app account (diagnostic). |
| Daily budget | Sensor, enum | `ok`, `warning`, `exhausted` or `blocked` (SwitchBot refuses the account). Attributes: `used`, `daily_share`, `remaining` (diagnostic). |
| Images in library | Sensor | Pictures in the library, the trash not counted. |
| Sleep mode | Switch | Holds every frame asleep until you turn it off. |
| Sleep time (name) | Switch | One per sleep time; turns that sleep time on or off. |

The library is also a media source in the Home Assistant media browser.

## Actions reference

Every action takes a target: pick frames or devices as the action's target, or give `place_id` to address every frame of a wall place. The actions that show pictures return the created jobs as optional response data. Who may call what: `show_image` and `show_temporarily` are open to every user with a library image (`image_id`) and need an administrator for a web address or media item; `show_random`, `restore`, `next`, `previous`, `sleep` and `wake` are open to every user; `start_rotation`, `stop_rotation`, `delete_from_frame`, `import_media` and `tidy_library` are for administrators. Calls without a user (automations, scripts) are trusted.

`fit` is `cover` (the picture is cropped to fill the frame) or `contain` (the whole picture with a border), `cover` by default.

| Action | Field | Required | Description |
|---|---|---|---|
| `show_image` | `place_id` | no | Also address every frame of this place. |
| | `image_id` | one of three | ID of a library image. |
| | `media_content_id` | one of three | An image from the media browser. |
| | `url` | one of three | Public http or https address of an image. |
| | `fit` | no | `cover` or `contain`. |
| `show_random` | `place_id` | no | As above. |
| | `album_id` | yes | The library album to pick from. |
| | `fit` | no | `cover` or `contain`. |
| `show_temporarily` | `place_id`, `image_id`, `media_content_id`, `url`, `fit` | as `show_image` | As for `show_image`. |
| | `duration` | yes | How long the picture stays, 10 seconds to 24 hours, 30 minutes in the editor. Then the previous picture returns. |
| `restore` | `place_id` | no | Brings back the picture shown before a temporary one. |
| `next` | `place_id` | no | Shows the next picture of the frame's own album. |
| `previous` | `place_id` | no | Shows the previous picture of the frame's own album. |
| `import_media` | `media_content_id` | one of two | An image from the media browser. No target. |
| | `url` | one of two | Public http or https address of an image. |
| | `album_id` | no | Adds the new image to this album. |
| | `title` | no | Title of the new image. |
| `start_rotation` | `place_id` | no | As above. |
| | `album_id` | yes | The album the slideshow draws from. |
| | `interval_minutes` | no | Minutes between changes, 15 to 10080, 60 by default. |
| | `order` | no | `shuffle` (without repeats), `sequential` or `fitting` (what fits the day, not with the pictures on the frame), `shuffle` by default. |
| | `quiet_hours_start`, `quiet_hours_end` | no | Deprecated: use sleep times. Both or none. |
| `stop_rotation` | `place_id` | no | Pauses the slideshow, its settings are kept. |
| `delete_from_frame` | `place_id` | no | As above. |
| | `which` | no | `oldest`, `newest` or `random`. Give either this or `image_id`. |
| | `image_id` | no | The library picture to delete from the frame. Needs the app account. Its copy is verified first, and the picture on display is refused. |
| `sleep` | `place_id` | no | Without any target the whole home sleeps. |
| | `until` | no | When the frames wake, at most a year ahead. Empty: until woken. |
| `wake` | `place_id` | no | Ends every sleep hold that reaches these frames. Weekly sleep times and the pause while nobody is home stay. |
| `tidy_library` | `action` | yes | `check` reports what the library tidy would change, `apply` tidies now, `stop` pauses a running tidy. No target. Answers the status as response data. |

Sending a picture by hand still works while a frame sleeps.

## What is checked and how

Everything runs locally, in git hooks and gates; the only GitHub workflow validates the repository for HACS and hassfest. Nothing below talks to a real SwitchBot account.

- **Python:** ruff and ruff format, mypy on the integration and pytest (`tests/`, with fake cloud clients and the Home Assistant test harness).
- **Panel:** TypeScript type check and vitest unit tests (`frontend/test`), including a test that every help link in the panel and in the setup texts points to an existing heading of this README.
- **Look and layout:** the lab (`frontend/lab`) renders every screen with mock data in headless Chromium at desktop and phone sizes, in light and dark and in both languages. Gates check alignment, rhythm, hover states, fields, tooltips and empty or error states.
- **Budgets:** size limits for the bundle and for source files, a check that the committed bundle equals a fresh build, and one version number everywhere.
- **Private data and secrets:** a scan for real device serials and names, and gitleaks.
- **Copy:** German texts are checked for umlauts, dashes and English leftovers.

This is no replacement for a long run with real frames: see Honest limits. Commands are in [`MANUAL.md`](MANUAL.md) and [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Data and privacy

What is stored on your Home Assistant host:

| What | Where |
|---|---|
| Pictures, their variants and the trash | `/config/artframe_studio/library` |
| Token and secret | In the config entry of Home Assistant (`.storage/core.config_entries`), like every integration's settings. Diagnostics redact them. |
| Library index, walls (places), frame settings, slideshows, sleep times, deliveries, battery readings, request counters | Files named `artframe_studio.<name>` in `/config/.storage` |
| App account sign in tokens | A separate private file in `/config/.storage`. The key in it is a hash of the email. |
| The app account email | In the options of the integration. |
| The app account password | Not stored. It is sent to SwitchBot once to sign in; a repair asks for it again when the sign in expires. |

What goes to SwitchBot:

- **The public OpenAPI** (`api.switch-bot.com`), signed with your token and secret: the list of your devices, status reads, commands (next, previous, delete) and the pictures you send. A picture leaves your server as a JPEG of 1200 by 1600 or 1600 by 1200 pixels, at most 650 KB, rendered for that frame.
- **The app account API** (`api.switchbot.net`), only if you connect the app account: reads the frames' albums and device data, and downloads pictures to save them. It is read only.
- Nothing else. The panel's own code loads no fonts or scripts from the internet. A web address you give to `show_image` or `import_media` is fetched by Home Assistant itself.

If you agreed to it under "Understand the pictures", a reduced copy of every picture in a fitting slideshow goes to the AI Task entity you chose. Whether it leaves your home depends on that AI: a cloud service receives the pictures, a local model does not pass them on. See [Pictures that fit the day](#pictures-that-fit-the-day).

The app account API is the private API of the SwitchBot phone app. SwitchBot does not document it and can change or close it at any time. Art Frame Studio keeps it optional for that reason: without it, library, sending, slideshows, sleep times, the wall and the battery forecast work as before.

Pictures you send to a frame also live in the SwitchBot cloud, on SwitchBot's terms. Home Assistant backups contain the library; keep them as private as the pictures themselves.

## Honest limits

- It is a custom integration, not yet in the default catalog. It is added from its GitHub link.
- The SwitchBot app account API is unofficial and may break without notice. Albums on the frames, the backup before making room and saving the frames' pictures depend on it.
- Accounts that sign in with a verification code (two-factor) cannot be connected as an app account.
- SwitchBot allows 10 000 cloud requests a day for all integrations and the app together. Art Frame Studio uses a share of 5 000 by default and stops status reads when it is used up. Pictures can take up to a minute or longer to arrive, because the frame has to wake up and download them.
- A frame holds ten pictures. Without the app account the integration never deletes anything on a frame, and a full frame refuses new pictures.
- The picture the cloud reports can lag behind what the frame shows, especially while the frame's own slideshow runs. First generation frames cannot tell which mode they are in. An upload on a first generation frame does not join the frame's slideshow.
- It cannot change frame settings such as brightness, because the cloud API offers no such command.
- Frame size, colour and mat only change how the panel draws the frame. SwitchBot does not report them, so the panel assumes a size until you set it.
- One integration entry only. Setting up, slideshows, sleep times, walls, frame settings, uploads and options are for administrators in the panel and the actions. The entities of a frame (Rotation, Rotation album, Rotation interval, Orientation, Turn upside down, Pause when nobody is home, Sleep mode and the sleep time switches) follow Home Assistant's entity permissions, so every normal user can operate them.
- The panel exists in German and English. Another Home Assistant language shows English.
- Frame, room and picture names come from your Home Assistant and from you, and are shown as they are.
- The checks above run against fakes and mock data. Real frames, firmware and houses differ; please open an issue when something behaves differently, and hide private names and serials in what you attach.

## Uninstall

1. Remove the integration under Settings, Devices and services (see [Remove Art Frame Studio](#remove-art-frame-studio)). Its settings, slideshows, counters and the app login are deleted.
2. Your library stays in `/config/artframe_studio` on purpose, and a repair tells you where. Delete the folder if you no longer need the pictures.
3. Remove Art Frame Studio in the Marketplace (tab **Installed**). For a manual install, delete `/config/custom_components/artframe_studio`. Restart Home Assistant.
4. Pictures that are on the frames stay there and in the SwitchBot cloud. Delete them in the SwitchBot app, or with `delete_from_frame` before you remove the integration.

## Documentation

- [`MANUAL.md`](MANUAL.md): build, test, release and roll back.
- [`CONTRIBUTING.md`](CONTRIBUTING.md): how to contribute.
- [`CHANGELOG.md`](CHANGELOG.md): changes per version.
- [`SECURITY.md`](SECURITY.md): how to report a vulnerability.

## Development

```sh
python3.14 -m venv .venv && .venv/bin/pip install -r requirements_test.txt
(cd frontend && npm ci)
.venv/bin/pytest tests -q                       # backend tests
(cd frontend && npm test)                       # panel tests
(cd frontend && npm run build:lab && node lab/readme-shots.mjs)   # rewrites docs/images from the demo data
```

The panel source is in `frontend/`, the built bundle is committed in `custom_components/artframe_studio/frontend/`. More in [`MANUAL.md`](MANUAL.md).

## Support the project

Art Frame Studio is free, open source and independent. Bugs and questions go to [Issues](https://github.com/dnlbbrg/art-frame-studio/issues); it is a hobby project, so there is no support promise. Download the diagnostics from the integration page before you report a problem, and check that nothing private is in what you attach. If it makes your walls a little better:

- [Buy me a coffee on Ko-fi](https://ko-fi.com/allesautomatisch)
- [Become a member of the Alles Automatisch YouTube channel](https://www.youtube.com/@alles-automatisch/join)
- Star the repository and show your wall in an issue or a discussion.

## License

[Apache License 2.0](LICENSE). Place names: [GeoNames](https://www.geonames.org) (geonames.org), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The demo photographs in `frontend/lab/demo` are credited in [`CREDITS.md`](frontend/lab/demo/CREDITS.md) and are not part of the shipped integration.

<p align="center"><sub>Made by Daniel Boberg · <a href="https://alles-automatisch.de">alles-automatisch.de</a></sub></p>
