# Wall and frames

Show your frames where they hang, read their state and change their settings.

## The wall

The wall shows your frames on a picture of the place where they hang, with what each one shows right now.

<p align="center"><img width="720" alt="The wall view in the dark theme with four frames at real size" src="../images/wall-dark.png"></p>

## Places and the overview

Each place is a tab, in one row. Rooms from Home Assistant do not regroup the walls: every wall keeps its own tab.

## Edit the wall

Admins can drag frames, add frames, change the background and undo or redo until they save.

## Scale and real size

The scale says how wide the wall is in metres, so frames are drawn at their real size. Correct it if your photo shows more or less wall.

## Background and your own wall photo

Pick one of the supplied backgrounds or upload a photo of your own wall.

## Send an image from the wall

Tap a frame or use the list of frames under the wall to pick a picture for it.

## Present

Present shows the wall full screen without controls, for a tablet on the wall or a spare screen. Start it with the full screen button in the wall toolbar (on a narrow screen in the page toolbar) or the key F. With several walls, swipe or use the arrow keys to move from one to the next; the controls fade out after a few seconds without input. Esc or F ends it. The panel asks the browser to keep the screen on while it presents, where the browser allows it.

## The frames list

The frames page lists every frame by floor and room with its picture, state and battery.

<p align="center"><img width="720" alt="The frames page: four frames with their picture, next change and battery, and the library on the right" src="../images/frames.png"></p>

## What the states mean

Online and offline come from the cloud. A first generation frame that Bluetooth reaches can still get a new picture while the cloud calls it offline. Asleep means a sleep time, away, the sleep switch or a pause while nobody is home holds the frame. A running job shows its phase.

## Rooms from Home Assistant

Assign each frame device to an area in Home Assistant and the panel groups frames by floor and room.

## A frame in detail

The detail page shows the current picture, notices, the next change, the album, the history, size and orientation, battery and device data.

## Check again

Check again asks the cloud for the frame's status now. It costs one request of the day's share.

## The More menu

Show only for a while, pause or resume the slideshow, download the current image, open the frame settings, delete the oldest image or open the guide to this menu. Editing the shown picture is the separate Edit button in the control bar.

## On the frame: the album

With an app account the panel lists the pictures stored on the frame, at most ten. A tap on one opens its library copy ("Open in the library") and the way back leads to the frame. A picture that is in the library trash but still on the frame is dimmed and marked.

Administrators get a "…" menu on every picture (on a touch screen a tap on the picture opens it): "Open in the library", "Keep on this frame" and "Delete from frame". Deleting is held, not tapped: keep pressing until the entry is filled. Before a picture leaves the frame, Art Frame Studio checks its copy in the library, and the copy stays there. The picture on display is never deleted ("On display right now. Send another picture first."). A frame that is asleep lets go at its next wake: the picture is dimmed with a moon until then, and the panel says so instead of claiming it is gone. When pictures lie in the trash but are still on the frame, the notice under the strip offers "Delete from the frame too", which deletes them one after the other and says how many are left if one fails. Pictures that take a place on the frame but are in no album are only counted in a notice and are never deleted. Trashing the library's copy of a frame picture offers the same, unchecked: "Delete from <frames> too".

### Keep pictures on the frame

"Keep on this frame" in that menu spares a picture when room is needed for a new one. It carries a pin at all times, here and in the library, and "Allow deletion" ends it. You can also tick "Keep on this frame" when you send a picture: it is kept as soon as the frame has it. With a single frame the library sends at once without asking, so there the tick is under "Choose image" on the frame's page, and the picture's menu in the library has "Send to … and keep it there".

- A frame can keep seven pictures, three fewer than it holds. A frame that takes fewer pictures can keep fewer. The line above the strip counts them.
- A kept picture is never deleted by itself, by "Delete the oldest image" or by an automation. Deleting it by hand asks a question of its own.
- Sending a kept picture again moves the pin to its newest copy. The older copy stays until a new picture needs the room.
- Keeping a picture that waits to be deleted cancels that.
- A picture you delete in the SwitchBot app is no longer kept once the album has come without it twice.

Keeping is for administrators and needs the app account.

## History

The last jobs of this frame; the activity page has all of them.

## Orientation and mounting

Portrait or landscape decides which variant is sent. Upside down turns the preview in the panel by 180 degrees. Sent pictures follow the mounting angle set for the frame in the SwitchBot app.

## Size, frame colour and mat

Size, frame colour and mat only change how the panel draws the frame. Until you set them, the panel assumes a size.

## Frame settings

Name, orientation, "Mounted upside down", the white border and the background when fitting of one frame. It also holds "Pause when nobody is home" (see [Pause when nobody is home](slideshows.md#pause-when-nobody-is-home)). Size and frame colour sit under "Size and frame" on the frame's page.

<p align="center"><img width="720" alt="The frame settings: name, orientation, upside down mounting, the pause when nobody is home and the white border" src="../images/frame-settings.png"></p>

## Device data

Model, generation, firmware, resolution, mounting, requests today and the device ID.

---

Previous: [Setup](setup.md) · [All chapters](../../README.md#guide) · [Deutsch](../guide.de.md) · Next: [Library](library.md)
