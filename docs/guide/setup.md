# Setup

Install, connect the SwitchBot account and send the first picture.

## Step 1: Install Art Frame Studio

1. Open **Settings**, then **Marketplace**. On the first visit, accept the risks and choose **Continue**.
2. Search for **Art Frame Studio**, open it and choose **Install**.
3. The setup starts right after the installation. If you closed it, go to **Settings**, **Devices and services**, **Add integration** and pick **Art Frame Studio**.

You need Home Assistant 2026.12 or newer and an administrator account, but no GitHub account.

Did you add Art Frame Studio from its GitHub link before it was in the catalog? Then there is nothing to do: your version, settings and pictures stay.

**By hand:** download the source of the [latest release](https://github.com/dnlbbrg/art-frame-studio/releases/latest), copy the folder `custom_components/artframe_studio` into `/config/custom_components/`, restart Home Assistant and add the integration as in step 3. Updates are then up to you as well.

## Step 2: Get token and secret from the SwitchBot app

Open the SwitchBot app (version 6.24 or newer), tap Profile, then Settings and About. Tap App version quickly 5 to 15 times until Developer options appear. Open them, copy token and secret and paste both into the setup form. SwitchBot also has a [support article with pictures](https://support.switch-bot.com/hc/articles/12822710195351).

## Daily share of requests

Your SwitchBot account allows 10 000 cloud requests a day for all integrations and the app together. Under Advanced you set how many of them Art Frame Studio may use: between 1 000 and 9 500, 5 000 by default. You can change it later in the options of the integration.

## Step 3: Frames found

After token and secret are checked, the setup lists every AI Art Frame the cloud reports. Each one becomes a device in Home Assistant with its own entities. Other SwitchBot devices on the account are named but left alone.

## No frame found

The sign-in worked but the cloud reports no AI Art Frame. Check in the SwitchBot app that the frame is added to the same account and is online, then search again. You can also finish without a frame: frames added later appear after the integration is reloaded.

## Step 4: What the app account unlocks

The cloud API has no album access. With your SwitchBot app account (email and password) Art Frame Studio can show the album on each frame with thumbnails, save a copy of a picture before it makes room on a full frame, and copy the pictures that are already on your frames into the library. It is also the only way to wake a first generation AI Art Frame, which fetches a new picture only when it is woken: through the cloud, or [over Bluetooth](sending.md#bluetooth-for-first-generation-frames) where Home Assistant hears the frame. The password is used only to sign in and is not stored.

## Without an app account

Everything else works without it: library, sending, slideshows, sleep times, wall and battery forecast. One exception: a first generation AI Art Frame then shows a new picture only when it wakes by itself, which can take hours. Without an app account the album on the frame stays hidden, nothing is ever deleted on a frame, and a full frame refuses new pictures until you make room in the SwitchBot app.

## Two-factor sign-in

App accounts that sign in with a confirmation code cannot be connected. Leave both fields empty and continue without an app account.

## Step 5: First run in the panel

After setup, Art Frames appears in the sidebar. The first visit walks you through four chapters: frames, walls, a first image and automation. Every "Learn more" link in the panel opens the matching section of this guide.

## Name and orient the frames

Give each frame a name, tell the panel whether it hangs in portrait or landscape and pick its size and frame colour, so the wall and the image studio draw it true to life.

## Create walls

A wall is a picture of a place with your frames on it. Pick a supplied background or upload a photo of your own wall, then drag the frames to where they hang.

## The first image

Pick a picture from the library or upload one and send it to a frame. The panel follows the job until the frame shows it.

## The first slideshow

The last chapter offers a first slideshow for your frames and shows the actions you can use in automations.

## Change or disconnect the app account

In the options of the integration you can connect a different app account or disconnect it. After disconnecting, albums and the backup before making room are off. The pictures on the frames stay as they are.

## Renew token and secret

SwitchBot creates a new token when you sign out and in again in the SwitchBot app. Home Assistant then asks you to re-authenticate: copy the new token and secret from the developer options. Library, walls and slideshows are kept.

## Sign in to the app account again

When the stored app sign-in stops working, a repair asks for the password once. Until then the albums on your frames and the backup before making room are missing.

## Who may do what: admins and other users

Every Home Assistant user can open the panel, look at frames, walls and activity and send pictures. Setting up, changing slideshows, sleep times, walls and frame settings in the panel, uploading and the options of the integration are for admins. The entities of a frame follow Home Assistant's own entity permissions instead: every normal user can operate Rotation, Rotation album, Rotation interval, Orientation, Turn upside down, Pause when nobody is home, Sleep mode and the sleep time switches, for example on a dashboard. The action `stop_rotation` stays admin only.

## Remove Art Frame Studio

1. Pictures on the frames stay there and in the SwitchBot cloud. If you want them gone, delete them first: in the SwitchBot app or, with a connected app account, with the action `artframe_studio.delete_from_frame`.
2. Remove the integration under **Settings**, **Devices and services**. Its settings, slideshows, counters and the app login are deleted.
3. Remove Art Frame Studio in the **Marketplace** (tab **Installed**). After an installation by hand, delete `/config/custom_components/artframe_studio`. Restart Home Assistant.
4. Your library stays in `/config/artframe_studio` on purpose and a repair tells you where. Delete the folder if you no longer need the pictures.

---

[All chapters](../../README.md#guide) · [Deutsch](../guide.de.md) · Next: [Wall and frames](wall-and-frames.md)
