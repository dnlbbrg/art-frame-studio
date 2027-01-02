# Sending images

Send a picture, follow the job and make room on a full frame.

## The send window

Pick frames, fill or fit in, and optionally only for a while.

## Only for a while

Shows the picture for a set time, then restores the previous one.

## Offline and sleeping frames

An offline or sleeping frame does not hold a job back: the cloud takes the picture and the frame shows it when it next checks in or wakes.

## Bluetooth for first generation frames

A first generation AI Art Frame fetches a picture over Wi-Fi, but it has to be woken for that, and the cloud wakes it only while it calls it online. When Home Assistant has Bluetooth (an adapter or a proxy that can connect) and hears the frame, Art Frame Studio wakes it over Bluetooth instead, tells it which picture to fetch and shows it. On the frame this was tested with (13.3 inch, firmware 1.5) it took between 40 seconds and a little over three minutes. It needs the app account, because SwitchBot keeps the frame's Bluetooth key there, and no other SwitchBot integration. Close the SwitchBot app meanwhile, it can hold the frame's Bluetooth connection.

When the frame is full, its Wi-Fi is switched on first, so that it can carry out a delete the cloud holds for it. If it stays full, Art Frame Studio removes one picture from it over Bluetooth: only one that has already left the album, is not on display and has an undamaged copy in the library.

There is nothing to set up. Bluetooth is looked up when Art Frame Studio starts: after you add the first adapter or proxy, reload the integration once. Without Bluetooth, or when it fails, the picture goes the way described below. One step is left out then: once the frame was asked for the picture over Bluetooth, it is not sent a second time, because the frame may already hold it.

## The phases of a job

Queued, preparing, backing up, making room, uploading, confirming, then shown, replaced, not confirmed, failed, cancelled or expired.

## How confirmation works

After the upload the frame is asked what it shows. A picture counts as shown when its image hash differs by at most 6. A first generation frame is also woken, up to four times in about 80 minutes, and must hold the picture in its own memory; that takes the app account. Over Bluetooth the frame itself says what it holds and shows. When the cloud does not select the picture within about three minutes, it only waits in the album: Art Frame Studio then takes it out and sends it once more.

## Showing, replaced, not confirmed

The frame's own report can lag behind. Check again asks the cloud for the current state.

## How long an image change takes

Usually under a minute, longer when the frame has to wake up first.

## Cancel and expiry after 30 minutes

A job can be cancelled until the upload starts. A job that waits more than 30 minutes behind another job for the same frame expires.

## Frame full: ten images and making room

A frame holds ten pictures. With an app account the oldest one that is not on display and not [kept on the frame](wall-and-frames.md#keep-pictures-on-the-frame) is saved and deleted to make room.

## Delete the oldest image from the frame

The More menu deletes the oldest picture on the frame by hand, the one added first (its position in the frame's album, not a number on the frame). The picture on display and kept pictures are passed over. The dialog shows it first, its copy in the library is checked before it goes and stays there.

## The frame's slideshow

The frame's own slideshow can override the slideshow set in Art Frame Studio. Set it to Static in the SwitchBot app.

## Next and previous on the frame

Steps through the pictures stored on the frame.

## Activity

Every job of every frame with its phases and reason. The filters sit on one line above the list: the result, the frame and a search field. With long frame names the search wraps below the filters.

---

Previous: [Image studio](image-studio.md) · [All chapters](../../README.md#guide) · [Deutsch](../guide.de.md) · Next: [Slideshows and sleep times](slideshows.md)
