# Changelog

All notable changes to Art Frame Studio. The format follows Keep a Changelog; versions follow SemVer.

## [Unreleased]

### Added

- Frames: keep up to seven pictures on a frame. A pin marks them and no new picture takes their place. [#19](https://github.com/dnlbbrg/art-frame-studio/issues/19)
- Sending: tick "Keep on this frame" and the picture stays once the frame has it.
- Actions: `keep_on_frame` keeps a picture on a frame or allows its deletion again.

### Fixed

- Frames: a picture the frame has already fetched can be deleted again. Only the one on display stays.

## [0.7.0] · 2027-01-01

### Added

- Bluetooth: a first generation frame near Home Assistant shows a new picture within minutes, even if the cloud calls it offline. Needs the app account. [#11](https://github.com/dnlbbrg/art-frame-studio/issues/11)
- Bluetooth: when such a frame is full, one old picture goes: not on display, no longer in the album and with an intact copy in your library.
- Bluetooth: the battery level of a first generation frame comes from the frame itself where Home Assistant hears it.

## [0.6.0] · 2026-12-31

### Added

- Slideshows: "Change now" in the menu changes the picture at once on every frame of the slideshow. [#18](https://github.com/dnlbbrg/art-frame-studio/issues/18)

## [0.5.4] · 2026-12-31

### Fixed

- Slideshows: "Duplicate" on a frame's own slideshow opens the copy to pick another frame. Before, it replaced the original. [#16](https://github.com/dnlbbrg/art-frame-studio/issues/16)
- Slideshows: the editor says which slideshow of the frame saving replaces.
- Slideshows: the browser's back button asks before it discards a new slideshow you started from a copy.
- Slideshows: the request estimate no longer counts the slideshow that saving replaces.
- Walls: a shuffled slideshow puts one picture on two frames only when no other suitable one is left. [#17](https://github.com/dnlbbrg/art-frame-studio/issues/17)

### Changed

- Documentation: the guide explains how several frames share one slideshow.

## [0.5.3] · 2026-12-29

### Changed

- Install: Art Frame Studio is in the default catalog of the Marketplace. Search for it there, no link needed.
- Documentation: the README is short now, the details moved into one chapter per topic under `docs/guide`.
- Documentation: there is a complete German guide on one page, with German screenshots, linked at the top of the README.
- Panel in English: "Learn more" links open the matching chapter of the guide instead of a place in the README.

## [0.5.2] · 2026-12-29

### Fixed

- Repairs: the form that renews the app sign-in hides the password while you type, like the setup does.
- Repairs: a slideshow without a name is described in the language of Home Assistant. Before, its source was always in German.
- Walls: looking up the original of your own wall photo no longer holds up Home Assistant on a slow or busy disk.
- Keyboard: the YAML examples and the theme file can be reached and scrolled without a mouse in every browser.

## [0.5.1] · 2026-12-25

### Fixed

- Sending: after an "internal server error" of the SwitchBot cloud the picture is looked up and sent again if it is missing. Needs the app account.
- Slideshows: undo brings a deleted slideshow back even when its only album was deleted meanwhile. It then asks for another album.
- Photo editor: the picture's title is readable on every phone and tablet. Where the bar is crowded it has a line of its own.
- Photo editor: on tablets and phones held sideways the arrow that opens the list of frames is large enough for a finger.

## [0.5.0] · 2026-12-24

### Changed

- Deleting is held instead of confirmed in a dialog: press and hold until the button is filled. Enter and Space can be held as well.
- Buttons show the progress and how it ended, choices grow out of their field and a refused action says why in your language.

### Fixed

- Frames: a picture the cloud stores without selecting it is sent once more also while the frame is offline ([#11](https://github.com/dnlbbrg/art-frame-studio/issues/11)). Needs the app account.
- Sending: several pictures sent to several frames go out in the pairs the dialog shows. Before, every frame got every picture.
- Sending: a picture you send yourself wins over one an automation kept back. A temporary picture that ended no longer returns.
- Times: every clock time and the daily budget follow Home Assistant's time zone. The next change respects sleep times and conditions.
- Slideshows: albums and sources are named and kept correctly in the editor. A deleted album no longer blocks saving or copying.
- Drafts: an unsaved slideshow or own day is no longer lost on closing. Saving keeps what somebody else changed meanwhile.
- Library and editor: dropped folders are uploaded, failed files are named with the reason and crops with a mat are sent as shown.
- Phones, tablets and keyboard: nothing is cut off from 320 px on, touch targets are larger and the focus stays where you work.

## [0.4.1] · 2026-12-23

### Fixed

- Frames: a first generation frame that stops taking pictures although it reports free places gets room made before the next one.
- Frames: a picture the SwitchBot cloud stores for a first generation frame without selecting it is sent once more. Needs the app account.
- Frames: a first generation frame is woken up to twice per picture also while it is reported offline ([#11](https://github.com/dnlbbrg/art-frame-studio/issues/11)). Needs the app account.

### Added

- Frames: a frame that is offline for more than a day gets a notice under Repairs in Home Assistant. It goes away once the frame is back.

## [0.4.0] · 2026-12-22

### Fixed

- Frames: a first generation frame is woken after an upload, so the new picture appears ([#11](https://github.com/dnlbbrg/art-frame-studio/issues/11)). Needs the app account.
- Frames: a first generation frame that missed a picture fetches it before the next one is sent, so the cloud does not pass over the new one.
- Frames: a picture on a first generation frame counts as shown only once the frame holds it.
- Frames: an offline frame names the day it dropped out, not the last check, and a slideshow no longer says that its changes are skipped.
- Frames and slideshows: on a tablet a heading no longer disappears, and an album chosen in place of the whole library is kept.

### Added

- Slideshows: the new mode "Fitting" picks what fits the season, time of day and anniversaries, and shows what would run now and why.
- Slideshows: an AI from Home Assistant can read season and occasion from the pictures. It is off until you agree.
- Slideshows: "Your days" gives a date such as a wedding anniversary its own album.

### Changed

- Activity: a picture that has not reached a first generation frame says why. Diagnostics list the frame's memory and wakes.
- App account: background work leaves the last 200 of the 1000 app calls a day to you, it was 300. The wakes need them.

## [0.3.2] · 2026-12-18

### Fixed

- Frames: when the SwitchBot cloud reports that storing a picture failed, the picture is sent again after a short pause instead of waiting for the next change.

## [0.3.1] · 2026-12-18

### Fixed

- Frames: when a frame does not let go of a picture in time, the next hourly change asks it again instead of using the slower way.
- Frames: a frame that lets go of a picture late counts as answered, so the next change makes room on it right away.
- Frames: a cloud reply that nothing was deleted no longer counts as a free place, so no picture is sent to a full frame.
- Frames: trying a failed copy again no longer counts an old album listing a second time.

## [0.3.0] · 2026-12-17

### Added

- Frames: every picture on a frame has a menu with "Delete from frame". Its copy in the library is checked first and stays there.
- Frames: pictures whose copy is in the trash can be deleted from the frame in one go, one after the other.
- Frames: a picture on a sleeping frame is dimmed and goes at the frame's next wake. The panel says so and never claims it is gone.
- Frames: a notice counts pictures that take a place on the frame but are in no album. They are never deleted.
- Action `delete_from_frame`: deletes one chosen picture by its `image_id`, or the oldest, newest or a random one.
- Library: trashing the copy of a frame picture can delete the picture from the frame in the same step.

### Changed

- Frames: "Delete the oldest image" now means the picture added first, and the dialog shows exactly that one.
- Frames: a full frame gives up its oldest picture that is not on display. The picture on display always stays.

### Fixed

- Frames: a first generation frame drops pictures its album has lost, once their copy is verified, so new ones no longer wait.
- Library: a photo without a capture date keeps its file name instead of the day it was exported.

## [0.2.1] · 2026-12-17

### Fixed

- Library: a slideshow on a full frame no longer adds a second copy of a picture with every change.
- Library: copies that earlier versions left behind fold into your own picture after the update. Albums stay as they are, and the copies wait in the trash.

## [0.2.0] · 2026-12-17

### Added

- Slideshows: "When?" takes repeating times such as every second weekend or Wednesday afternoons, with a month view to skip or add a day.
- Slideshows: "Only when" runs a slideshow only while someone is home or a switch is on, and a frame can pause while nobody is home.
- Library: duplicates are merged into one picture that stays in every album, and pictures go straight into the open album by button or drag and drop.

### Changed

- Slideshow editor: one sentence says what the slideshow does, "How often?" is a plain list, and the request cost is one short line.
- Frames page: it says why a slideshow waits and when it goes on, and leaving a picture brings you back to the frame.
- Library: renaming an album opens a dialog, and choosing many pictures reacts at once with counts that update without a reload.

### Fixed

- Battery forecast: a first-generation frame that dips after a picture change is no longer taken for charged, so the forecast stops waiting for more days.
- Slideshows: a restart, reload or clock change no longer sends an extra picture, wakes a paused frame or forgets a waiting one.
- A portrait picture fills a portrait frame instead of showing square.
- Keyboard and screen reader: dialogs keep the focus, arrow keys move through picture rows, and faint small text is easier to read.

## [0.1.7] · 2026-12-14

### Added

- Frames page: a tap on a picture in a frame's album opens its library copy, and pictures in the library trash are dimmed there.

### Changed

- Frames page: under a frame's name only its model and size are shown; the outer size and the drawing scale moved to "Size and frame".
- Buttons and rows show one calm hover each, and quiet buttons line up with the content edge.
- Sending to a sleeping frame shows a fixed end time for the wait, which also survives a restart of Home Assistant.

### Fixed

- Sending: a frame hung on its side, such as a first-generation frame at 90°, now confirms the picture instead of staying at "Taking unusually long".
- Sending: a picture is recognised even when the orientation set in the SwitchBot app differs from the one in Art Frame Studio; the log then says which to check.
- Sending: a second-generation frame that comes back online after the wait now marks the picture as shown.
- Sending: one other picture between two checks no longer ends a delivery as replaced, and an old report no longer skips the upload.
- Wide pictures fitted with bars are no longer mistaken for one another.
- The frame's picture entity shows the picture upright for every orientation.

## [0.1.6] · 2026-12-14

### Changed

- Send: one dialog shows the picture as it lands on the chosen frame and lists every frame with its own small preview.
- Send: one button says what happens, such as "Send to 2 frames".
- Send: Fill and Fit each say in one sentence what they do, and "Only for a while" says that the frame goes back to its previous picture.

### Fixed

- Send: a frame that hangs in portrait is no longer described as hanging in landscape.

## [0.1.5] · 2026-12-14

### Added

- Frames page: a tap on a picture in the library tray opens it large, on a dark ground.
- Activity: "In progress" as a result filter, so the result options add up to all entries.

### Changed

- Image studio: rotate, flip, guides, helpers, fit, aspect ratio, background and orientation are picture tiles that show what each choice does.
- Image studio: "Choose frames" lists the frames by orientation with a tick box each, says which crop you are editing and what Send will do.
- Image studio: without a chosen frame it opens on the picture's own shape instead of cutting a portrait picture to landscape.
- Activity: the search, the result and frame filters and the reset sit on one calm line, and the reset hands the focus back to the search.
- Wall and frames page: a picked picture can be sent without choosing a frame first, and the tray shows pictures in their own shape until a frame is chosen.
- Image studio tools are marked without an underline, and sections open with a calm hover.

### Fixed

- Image studio: on short phones the tiles, the swatches and their names are no longer cut off.

## [0.1.4] · 2026-12-13

> [!IMPORTANT]
> On the first start, frame copies saved before you set a frame's orientation are turned upright, and duplicate copies move to the trash, where you can restore them.

### Changed

- Library: frame copies follow the frame's orientation, also when you change it later, without losing quality.
- Library: a protected copy from a frame can go to the trash after a confirmation, and the trash never empties it on its own.
- Slideshows: the source is one clear choice, and albums are picked in their own list with checkboxes below it.
- Shuffle: every picture comes once per round in a truly random order, and a frame never gets the picture it already shows.
- Deliveries: a sleeping frame waits for its next wake instead of being called late, and every duration reads like "2 min".

### Fixed

- Library: a picture a frame reports again, or the one it shows, no longer becomes a second copy.
- Battery: small jumps when a frame wakes no longer read as charging, and the charging sentence no longer has an empty value.
- Frame page and settings: the device data and download links sit on rows of their own and are easy to tap.

## [0.1.3] · 2026-12-13

### Added

- Frame page: "Edit" in the control bar opens the image studio with the picture the frame shows, and saving replaces it on the frame.

### Changed

- Switches have a round white knob on a filled track and read the same in light and dark mode.
- Slideshows: "Your slideshows" shows the album and the place on separate lines, and weekdays are picked as plain text with a red line under the chosen days.
- Slideshows: an exhausted request budget is said once instead of in three places.
- Activity: every entry reads time, source and duration in the same order, for example "Duration 12 s".
- Help marks appear once per section and sit at the end of their sentence.
- Library and wall: one rule under the library toolbar, an import sheet only as tall as its content and an upload tile that stands out in dark mode.

### Fixed

- Battery: estimates such as "2 to 3 months" and dates no longer break across lines.
- Library: the header no longer shows "0 pictures" while the library loads, and the image studio hides format, size and undo when a picture cannot be opened.
- Slideshow sheet: "About 1 picture a day" instead of "1 pictures", and the sidebar icon appears even when Home Assistant loads its icons late.

## [0.1.2] · 2026-12-13

### Changed

- Wall: an offline frame shows a wifi-off mark in the middle of its picture, and its label uses the same icon.
- Help marks are a quieter grey, sit centred on the text beside them and appear at most once per row.
- Frame page: the back link has the same space on both sides when you hover it.

### Fixed

- "Offline since" shows when the frame went offline instead of the last check, also after a Home Assistant restart.
- After a restart the delivery status sensor shows the last delivery again instead of unknown.

## [0.1.1] · 2026-12-13

### Changed

- Wall: the picture is wider, and the app bar and every view share one page edge.
- Activity: the filter header fits on one line; long frame names move the search below it.
- Library: a picture sent to a frame appears once, with a quiet mark naming the frame.
- Settings: "Requests today" shows absolute numbers per frame and explains calls without a frame.
- Frames: the list no longer says that small frames are drawn larger.
- Help: every "Learn more" link sits right after its sentence, in the same type size.

### Fixed

- Library: duplicate pictures from frame copies move to the trash once, and the frame links to the library picture.
- Image studio: the last mode tab, "Framing", is no longer cut off.
- First-run setup: the "Later" hint no longer points at a Settings entry that was removed.

## [0.1.0] · 2026-12-12

### Added

- First release: a full-window panel for SwitchBot AI Art Frames with wall, frames, library, slideshows and image studio.
- Entities, actions, device triggers, repairs, diagnostics and a media source for every frame.

### Deprecated

- `quiet_hours_start` and `quiet_hours_end` of `artframe_studio.start_rotation`: set the frame's sleep plan instead.
