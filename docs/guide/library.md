# Library

Upload, sort, tidy and keep the pictures for all frames.

## Upload images

Drop files on the library or use the upload button. In an open album, "Add images" and a file dropped on the page put the new pictures straight into that album. Every picture is stored once on the server. A photo is stored at most 2400 pixels on the long edge, at quality 88, and a picture that is smaller is never enlarged. The original you download is that stored file: the location in the photo's EXIF data is not kept.

<p align="center"><img width="720" alt="The library with albums on the left and the grid of pictures on the right" src="../images/library.png"></p>

## File formats and limits

The server accepts JPEG, PNG, WebP, GIF, BMP and MPO up to 40 MB and 80 megapixels per file. HEIC is converted in the browser (see below); importing from a media source does not take HEIC.

## HEIC from the iPhone

HEIC photos are converted in the browser, in practice in Safari, before they are uploaded. Other browsers cannot read HEIC; export the photo as JPEG there.

## Duplicate images

A file that is already in the library is not stored a second time. It joins the album you uploaded it to, and the panel says that the picture was there already. A picture you had moved to the trash comes back instead of being stored again. When a new picture only looks like one that is in the library (another export of the same photo), the panel offers to merge them. Merging keeps the better version, gives it the albums of the other and moves the other to the trash, where you can restore it. "Keep both" is remembered, so the pair is not offered again.

## Tidy the library

A one-time job that tidies the pictures you had before. It stores photos at most 2400 pixels on the long edge at quality 88 (graphics stay as they are), gives pictures a title from place and date, and merges duplicates into the best version, which takes over the albums, edits and the link to the frames. Administrators see a notice above the grid on "All images". "See preview" checks the library without changing anything and shows what would change: the storage saved, the new titles and every group of duplicates. A group you do not want merged can be kept apart. "Tidy up" then runs in Home Assistant, so you can close the panel, and it can be paused and continued. What was merged lies in the trash and can be restored for at least 30 days. Copies from a frame stay there as the frame's backup until you empty the trash; the picture that stays can be deleted like any other.

## Place names

Titles name the nearest town of the photo's GPS position from a list that ships with the integration. Nothing is looked up on the network. Place names: [GeoNames](https://www.geonames.org) (geonames.org), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Storage on the server

Settings shows how much the library uses and how much is free on the server. The About list there has the entries "Documentation", "Actions for automations", "Automation examples", "What Art Frame Studio cannot do" and "Report a problem"; administrators also find "Open integration options" and "Download diagnostics".

## Albums

Albums group pictures for sending and slideshows. A picture can be in several albums. An album is renamed in a dialog.

## Search, sort, filter

Search by title, filter by format and source. A picture you sent to a frame stays in the library once; the original carries a quiet mark with the frame's name ("on Sofa", or just "Sofa" while the frame shows it). "From frames" lists only pictures that exist on a frame alone. When you update, a one-time merge moves frame copies of pictures that are already in the library to the trash and links the frame to the library picture.

## Select several images

Select several pictures to send, add to an album or move to the trash together.

## Import from Home Assistant media

Admins can import pictures from Home Assistant media sources into the library.

## Save the pictures from the frames

With an app account the pictures already on your frames are copied into the library. A picture you sent from the library is not copied again: its tile names the frame that holds it, and "From frames" lists only pictures that exist on a frame alone. Copies saved before this lie in the trash once their picture is found in the library, and their frame link moves to that picture.

## Pictures kept on a frame

A pin marks a picture that stays on a frame when room is needed there. The picture's menu keeps it on a frame it is on or allows its deletion again. More in [Keep pictures on the frame](wall-and-frames.md#keep-pictures-on-the-frame).

## Trash

Pictures in the trash are deleted for good after 30 days.

## Download and ZIP

Download a single picture from its menu, or a whole album as ZIP from the album's menu or from Settings.

## The library in the media browser

The library also shows up as a media source in the Home Assistant media browser.

## Library and backup

The library lives under /config/artframe_studio and is included in every Home Assistant backup.

---

Previous: [Wall and frames](wall-and-frames.md) · [All chapters](../../README.md#guide) · [Deutsch](../guide.de.md) · Next: [Image studio](image-studio.md)
