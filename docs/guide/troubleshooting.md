# Troubleshooting

Find the message or the symptom, then the fix.

| Where it goes wrong | Go to |
|---|---|
| Setup and sign-in | [Token refused](#token-or-secret-is-not-accepted) · [Clock is wrong](#the-home-assistant-clock-is-wrong) · [Cloud not reachable](#switchbot-cloud-not-reachable) · [No frame reported](#the-cloud-reports-no-frame) · [App account](#the-app-account-cannot-be-connected) · [Sign-in expired](#app-sign-in-expired) · [Daily limit](#daily-limit-reached-during-setup) · [Something unexpected](#something-unexpected-happened) |
| Sending a picture | [Sent but not shown](#image-sent-but-not-shown) · [Not confirmed](#not-confirmed) · [Frame full](#frame-full-or-error-402-and-7301) · [Offline](#frame-is-offline) · [Too large](#picture-too-large-for-the-frame) · [Upside down](#picture-upside-down-or-turned) · [Replaced](#replaced-by-another-image) · [Expired after 30 minutes](#not-delivered-after-30-minutes) · [Frame's own slideshow, first generation](#upload-on-gen-1-missing-from-the-slideshow) |
| Library | [HEIC](#heic-is-refused) · [File too large](#file-too-large-or-too-many-megapixels) · [No space](#no-space-on-the-server) · [Large backups](#the-library-makes-backups-large) · [Cannot be trashed](#an-image-cannot-be-moved-to-the-trash) · [Media source empty](#a-media-source-delivers-no-images) · [Frame pictures not saved](#pictures-from-the-frames-are-not-saved) · [Still there after removal](#the-library-is-still-there-after-removal) |
| Slideshows | [Never changes](#a-slideshow-never-changes) · [Paused](#a-slideshow-is-paused) · [Cannot be saved](#a-slideshow-cannot-be-saved) · [Requests used up](#request-budget-used-up) · [Quiet hours moved](#quiet-hours-now-apply-to-several-slideshows) · [Deprecated fields](#deprecated-quiet-hours-fields) |
| A notice under Repairs | [All notices](#notices-under-repairs) · [Saved data from a newer version](#saved-data-from-a-newer-version) |
| It is missing altogether | [What the integration cannot do](#what-the-integration-cannot-do) |

## Token or secret is not accepted

Copy both again from the SwitchBot app: Profile, Settings, About, Developer options. Signing out and in again in the app creates a new token, so an older copy stops working.

## The Home Assistant clock is wrong

The SwitchBot cloud refuses every request with a wrong time. Token and secret are fine. Fix the clock of the Home Assistant host (time sync) and try again.

## SwitchBot cloud not reachable

Home Assistant gets no answer from the cloud. It is usually the internet connection or a short outage at SwitchBot. Try again in a few minutes.

## Daily limit reached during setup

The account has used its 10 000 requests for today. From midnight it works again.

## The cloud reports no frame

The account you signed in with has no AI Art Frame. Check that the frame is added in the SwitchBot app under the same account, then search again.

## The app account cannot be connected

Email or password is not accepted, or the sign-in service of the SwitchBot app does not answer. Check both by signing in to the SwitchBot app, or leave both fields empty to continue without an app account.

## App sign-in expired

SwitchBot no longer accepts the stored app sign-in. The panel shows a banner and Home Assistant a repair. Sign in again through the repair or the options of the integration.

## Something unexpected happened

The details are in the Home Assistant log under custom_components.artframe_studio. Try again; if it keeps happening, download the diagnostics and attach them to an issue.

## Image sent but not shown

A job ends as failed when the frame never got or never showed the picture. The activity row names the reason. Check that the frame is online and has room, then send again.

## Not confirmed

After the upload Art Frame Studio asks the frame what it shows at 10, 20, 30, 45, 60, 90, 120 and 180 seconds. If the reported picture never matches, the job ends as not confirmed. The picture may still have arrived; check the frame.

A first generation AI Art Frame (13.3 inch and others) needs one more step: SwitchBot reports a picture as selected before the frame has fetched it. Art Frame Studio therefore wakes the frame after the upload, looks into its memory and says shown only when the picture is there. The activity row names what is missing:

- The frame has not fetched it: it was offline or slept through the wake calls. The picture appears at its next wake. Bring the frame closer to the router or charge it when this happens often. A Bluetooth adapter or proxy near the frame helps as well, see [Bluetooth for first generation frames](sending.md#bluetooth-for-first-generation-frames).
- The memory is full: delete a picture from the frame.
- No app account: without it nothing can wake the frame or look into its memory. Connect the account in the options of the integration.

## Replaced by another image

A newer job for the same frame took the place of this one before it was shown.

## Not delivered after 30 minutes

A job that waited more than 30 minutes behind another job for the same frame expires. The frame keeps its previous picture. An offline or sleeping frame alone does not make a job expire.

## Frame full or error 402 and 7301

A frame holds ten pictures. To make room, Art Frame Studio deletes the oldest one that is not on display and not kept, but only with a connected app account and only after saving a copy. On a first generation frame, pictures still waiting for a place can go too. Without that, the job fails and a repair asks you to connect the app account or delete a picture in the SwitchBot app.

When every picture that could go is [kept on the frame](wall-and-frames.md#keep-pictures-on-the-frame), nothing is sent and the job says so. Allow deletion of one in the album of the frame.

A first generation frame can stop taking pictures before it holds ten. When three wakes in a row bring nothing in, Art Frame Studio makes room before the next picture, as if the frame were full.

## Picture too large for the frame

Each picture is sent as a variant of 1200×1600 or 1600×1200 pixels of at most 650 KB. If it cannot be compressed below that, the job fails. Simplify the picture or crop it differently.

## Upload on Gen 1 missing from the slideshow

On first generation frames an uploaded picture does not join the frame's own slideshow. Use a slideshow in Art Frame Studio instead.

## Picture upside down or turned

On the frame itself: set the mounting angle in the SwitchBot app and send the picture again. Only in the preview of the panel: turn on Mounted upside down in the frame settings. Portrait or landscape is wrong: change the orientation in the frame detail.

## Frame is offline

The cloud reports the frame offline. A first generation frame can read offline between two pictures although it works; when Bluetooth reaches it, a new picture still arrives. Otherwise check the power or battery and the Wi-Fi, then use Check again. After a day offline a repair in Home Assistant names the frame. A picture you send meanwhile still goes to the cloud. The frame shows it as soon as it checks in. A first generation frame may only be asleep, so with the app account Art Frame Studio tries to wake it up to twice per picture. When the cloud stores a picture you sent without selecting it, it is sent once more first.

## HEIC is refused

The server does not read HEIC. The panel converts HEIC in the browser where it can, in practice Safari. Other browsers show "This browser cannot convert HEIC. Open the panel in Safari or export the photo as JPEG." Export the picture as JPEG on the phone or set the iPhone camera to Most compatible.

## File too large or too many megapixels

Uploads are limited to 40 MB and 80 megapixels per file. Scale the picture down before uploading.

## No space on the server

Below 5 GB free on the server a repair warns you; below 1 GB Art Frame Studio accepts no new pictures. Empty the trash of the library or free space on the server.

## The library makes backups large

The library lives under /config/artframe_studio and is part of every Home Assistant backup. From 10 GB a repair asks you to check that your backup target has room.

## An image cannot be moved to the trash

Pictures that a slideshow or a frame still uses are protected. Remove them from the album or slideshow first.

## A media source delivers no images

The import only lists image files. Check in the Home Assistant media browser that the source holds pictures and that Home Assistant can read it.

## Pictures from the frames are not saved

Saving the frames' pictures needs a connected app account. It downloads at most 200 pictures a day and retries after 15 minutes when SwitchBot does not answer.

## The library is still there after removal

The library folder is kept when you remove the integration. Delete /config/artframe_studio if you no longer need the pictures.

## Request budget used up

The day's share is used up. Status reads and confirmations stop until midnight; 500 requests stay in reserve for commands. Raise the share in the options of the integration or wait.

## A slideshow cannot be saved

The panel names the reason under the form, for example an interval below the shortest allowed one or an album without pictures.

## A slideshow never changes

The sleep times of its frames cover every time of the slideshow. Shorten a sleep time or change the slideshow's times.

## A slideshow is paused

A slideshow pauses while its frames are asleep or the request budget is used up, and continues on its own afterwards. For an offline frame it keeps sending: the frame shows the latest picture once it is back.

## Quiet hours now apply to several slideshows

Former per slideshow quiet hours became sleep times for the whole frame, so other slideshows on that frame also stop during that time. Check the sleep times.

## Deprecated quiet hours fields

An automation passes quiet_hours_start or quiet_hours_end to artframe_studio.start_rotation. The fields still work but will be removed. Create a sleep time instead.

## Saved data from a newer version

You went back to an older version of Art Frame Studio after a newer one wrote its saved data. The older version cannot read that data and does not start, so it overwrites nothing. A repair names the file. Install the newer version again, or restore a Home Assistant backup made with the version you run now.

## What the integration cannot do

It cannot change frame settings such as brightness, it cannot read the album without the app account, and it cannot show a picture faster than the frame wakes up and downloads it.

## Notices under Repairs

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

---

Previous: [Automations](automations.md) · [All chapters](../../README.md#guide) · [Deutsch](../guide.de.md) · Next: [Privacy and limits](privacy-and-limits.md)
