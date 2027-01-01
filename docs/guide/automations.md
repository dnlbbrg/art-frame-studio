# Automations

Actions, entities, events and examples for your automations.

## Actions

Fourteen actions, all under `artframe_studio.`: `show_image`, `show_random`, `show_temporarily`, `restore`, `next`, `previous`, `import_media`, `start_rotation`, `stop_rotation`, `delete_from_frame`, `keep_on_frame`, `sleep`, `wake` and `tidy_library`. Every field is in the [actions reference](#actions-reference).

## Show an image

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

## Show a random image

artframe_studio.show_random picks a picture from an album.

## Show for a while and restore

artframe_studio.show_temporarily shows a picture for a duration (30 minutes by default); restore brings the previous one back.

## Sleep and wake

artframe_studio.sleep and artframe_studio.wake, or the sleep switches.

## Entities per frame

Every frame is a device with the entities listed under [Entities](#entities).

## Events and triggers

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

## Device trigger: battery runs out

Frames with a battery offer a device trigger that watches the Battery runtime sensor of the frame and fires once when the forecast falls below the number of days you choose: 1 to 60, 7 by default. In the automation editor pick the frame as the device; the trigger reads "Battery runtime lasts less than 7 days" with the frame name in front.

## Examples

The activity page lists copyable examples. The [action reference](#actions-reference) lists every field.

## Diagnostics and log

Download diagnostics from the integration page. The log is under custom_components.artframe_studio.

## Entities

The integration has no YAML. It creates devices, one per frame plus one for the integration itself. Entity ids follow the names you give in Home Assistant. A frame only gets the entities its model and your setup support, for example no Display mode on a first generation frame and no Images on frame without the app account.

### Per frame

| Entity | Type | What it tells or does |
|---|---|---|
| Online | Binary sensor | Whether the SwitchBot cloud reports the frame online. |
| Asleep | Binary sensor | On while a sleep time, away or the sleep switch holds the frame. Attributes: `reason`, `plan_ids`, `until`. Works without the cloud. |
| Battery | Sensor, % | Battery level. On a first generation frame it comes from the frame itself where Home Assistant hears its Bluetooth, otherwise from the cloud. After the last level heard, the cloud takes over once a day has passed and its own level has changed. |
| Battery runtime | Sensor, days | The forecast. Attribute `status`: `estimate`, `lower_bound`, `collecting`, `rising`, `not_draining`, `stale` or `no_history`. |
| Images on frame | Sensor | How many pictures the frame stores. Needs the app account. |
| Last image change | Sensor, timestamp | When the shown picture last changed. |
| Delivery | Sensor, enum | The phase of the latest job: `queued`, `preparing`, `backing_up`, `evicting`, `uploading`, `confirming`, `shown`, `replaced`, `unconfirmed`, `failed`, `cancelled` or `expired`. Attributes: `delivery_id`, `image_id`, `source`, `error`. |
| Current image | Image | The picture the cloud reports for the frame. Attribute `reported_may_lag`. |
| Image | Event | `shown`, `replaced` or `failed` after each job. |
| Rotation | Switch | Turns the frame's slideshow on or off. |
| Sleep mode | Switch | Holds the frame asleep until you turn it off. An away date stays when you turn it off. |
| Pause when nobody is home | Switch | Stops this frame's changes while nobody is home (see [Pause when nobody is home](slideshows.md#pause-when-nobody-is-home)). |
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

Every action takes a target: pick frames or devices as the action's target, or give `place_id` to address every frame of a wall place. The actions that show pictures return the created jobs as optional response data. Who may call what: `show_image` and `show_temporarily` are open to every user with a library image (`image_id`) and need an administrator for a web address or media item; `show_random`, `restore`, `next`, `previous`, `sleep` and `wake` are open to every user; `start_rotation`, `stop_rotation`, `delete_from_frame`, `keep_on_frame`, `import_media` and `tidy_library` are for administrators. Calls without a user (automations, scripts) are trusted.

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
| | `which` | no | `oldest`, `newest` or `random`, kept pictures are passed over. Give either this or `image_id`. |
| | `image_id` | no | The library picture to delete from the frame. Needs the app account. Its copy is verified first, and the picture on display or a kept one is refused. |
| `keep_on_frame` | `place_id` | no | As above. |
| | `image_id` | yes | The library picture to keep. It must be on the frame. Needs the app account. |
| | `keep` | no | `true` keeps it, `false` allows its deletion again, `true` by default. |
| `sleep` | `place_id` | no | Without any target the whole home sleeps. |
| | `until` | no | When the frames wake, at most a year ahead. Empty: until woken. |
| `wake` | `place_id` | no | Ends every sleep hold that reaches these frames. Weekly sleep times and the pause while nobody is home stay. |
| `tidy_library` | `action` | yes | `check` reports what the library tidy would change, `apply` tidies now, `stop` pauses a running tidy. No target. Answers the status as response data. |

Sending a picture by hand still works while a frame sleeps.

---

Previous: [Battery and requests](battery-and-requests.md) · [All chapters](../../README.md#guide) · [Deutsch](../guide.de.md) · Next: [Troubleshooting](troubleshooting.md)
