# Sending images

Send a picture, follow the job and make room on a full frame.

## The send window

Pick frames, fill or fit in, and optionally only for a while.

## Only for a while

Shows the picture for a set time, then restores the previous one.

## Offline and sleeping frames

An offline or sleeping frame does not hold a job back: the cloud takes the picture and the frame shows it when it next checks in or wakes.

## The phases of a job

Queued, preparing, backing up, making room, uploading, confirming, then shown, replaced, not confirmed, failed, cancelled or expired.

## How confirmation works

After the upload the frame is asked what it shows. A picture counts as shown when its image hash differs by at most 6. A first generation frame is also woken, up to four times in about 80 minutes, and must hold the picture in its own memory; that takes the app account. When the cloud does not select the picture within about three minutes, it only waits in the album: Art Frame Studio then takes it out and sends it once more.

## Showing, replaced, not confirmed

The frame's own report can lag behind. Check again asks the cloud for the current state.

## How long an image change takes

Usually under a minute, longer when the frame has to wake up first.

## Cancel and expiry after 30 minutes

A job can be cancelled until the upload starts. A job that waits more than 30 minutes behind another job for the same frame expires.

## Frame full: ten images and making room

A frame holds ten pictures. With an app account the oldest one is saved and deleted to make room.

## Delete the oldest image from the frame

The More menu deletes the oldest picture on the frame by hand, the one added first (its position in the frame's album, not a number on the frame). The dialog shows it first, its copy in the library is checked before it goes and stays there.

## The frame's slideshow

The frame's own slideshow can override the slideshow set in Art Frame Studio. Set it to Static in the SwitchBot app.

## Next and previous on the frame

Steps through the pictures stored on the frame.

## Activity

Every job of every frame with its phases and reason. The filters sit on one line above the list: the result, the frame and a search field. With long frame names the search wraps below the filters.

---

Previous: [Image studio](image-studio.md) · [All chapters](../../README.md#guide) · [Deutsch](../guide.de.md) · Next: [Slideshows and sleep times](slideshows.md)
