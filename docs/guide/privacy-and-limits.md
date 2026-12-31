# Privacy and limits

What is stored, what goes to SwitchBot and what the integration cannot do.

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
- **The app account API** (`api.switchbot.net`), only if you connect the app account: reads the frames' albums and device data, and downloads pictures to save them. It is read only. For a first generation frame in Bluetooth reach it also reads the key of the frame's Bluetooth commands, which stays in memory and is never stored or logged.
- Nothing else. The panel's own code loads no fonts or scripts from the internet. A web address you give to `show_image` or `import_media` is fetched by Home Assistant itself.

If you agreed to it under "Understand the pictures", a reduced copy of every picture in a fitting slideshow goes to the AI Task entity you chose. Whether it leaves your home depends on that AI: a cloud service receives the pictures, a local model does not pass them on. See [Pictures that fit the day](slideshows.md#pictures-that-fit-the-day).

The app account API is the private API of the SwitchBot phone app. SwitchBot does not document it and can change or close it at any time. Art Frame Studio keeps it optional for that reason: without it, library, sending, slideshows, sleep times, the wall and the battery forecast work as before.

Pictures you send to a frame also live in the SwitchBot cloud, on SwitchBot's terms. Home Assistant backups contain the library; keep them as private as the pictures themselves.

## Honest limits

- It is a custom integration from the community catalog of the Marketplace, not a part of Home Assistant itself.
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
- The automated checks run against fakes and mock data. Real frames, firmware and houses differ; please open an issue when something behaves differently, and hide private names and serials in what you attach.

---

Previous: [Troubleshooting](troubleshooting.md) · [All chapters](../../README.md#guide) · [Deutsch](../guide.de.md)
