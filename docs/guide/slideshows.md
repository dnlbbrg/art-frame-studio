# Slideshows and sleep times

Decide what changes when, and when the frames rest.

## What a slideshow does

A slideshow changes the picture on its frames from an album, the whole library or the pictures on the frame. You decide how often it changes and when it runs.

## Create a slideshow

Pick a frame or a wall, then album and order, then answer two questions: how often the picture changes and when the slideshow runs.

### One slideshow for several frames

Choose the wall the frames hang on under "Frame or wall". All its frames then share one slideshow with one schedule.

With the order "Shuffled" or "Fitting" every frame gets a different picture, as long as there are more pictures to choose from than frames on the wall. Pictures in the frame's orientation come first, so three upright frames need at least four upright pictures for that. With "Fitting" only the pictures that fit now count, on one of your days only those of its album. "In order" goes through the album and can show a picture twice when one frame changes less often than the others.

A frame with a slideshow of its own does not follow its wall. Delete the frame's own slideshow and it takes part again.

### Copy a slideshow

"Duplicate" in the menu of a slideshow makes a copy. A frame has one slideshow of its own, so the copy of such a slideshow opens in the editor and you choose another frame or a wall for it. If the frame you choose already has its own slideshow, the editor names it: saving replaces it.

## Change now

"Change now" in the menu of a slideshow changes the picture once, at once, on every frame the slideshow reaches, with the pictures and the order it uses at that moment. Outside all its schedules it takes its usual source. It works like a picture you send by hand: it does not wait for the interval, the schedules, the conditions under "Only when", a pause after a manual send or a sleep time, "nobody home" included. A temporary show on the frame ends. An offline frame gets a picture from an album or the library once it is back online. A step through the pictures on the frame is not sent again: if it does not get through, choose "Change now" again later.

The interval then starts anew: the next automatic change comes one full interval later. The settings of the slideshow stay as they are. The entry is off while the slideshow is off, and a slideshow that keeps one picture does not have it.

## How often the picture changes

"How often?" in the slideshow editor is one choice: every 15 minutes, every 30 minutes, hourly, every 3 hours, every 6 hours, every 12 hours, once a day, or "Other". "Other" takes a number and a unit (minutes, hours or days) from 15 minutes up to 7 days. For less often than every 7 days, add a schedule under "When?" instead.

"Once a day" means every 24 hours. A longer whole number of days is worded as its days: 48 hours reads "every 2 days", 7 days "once a week".

Every row shows about how many pictures a day it makes. A slideshow with schedules shows "Up to", because it is counted by its busiest day and not by the average of the week: a weekend of all-day changes uses its whole share on those days. With a condition under "Only when" the figure says "at most", because nobody can know in advance when the condition holds.

The shortest interval grows with the number of frames of the slideshow: max(15, ceil(n × 7.5 / 5) × 5) minutes. A row below it is off and says how many frames it is too often for.

## When a slideshow runs

"When?" is the second question. "Always" is the default: the slideshow runs all the time, except in the sleep times of its frames. "On a schedule" runs it only in the times you set. Outside them the frame keeps its picture and is not woken, which saves battery.

<p align="center"><img width="720" alt="The slideshow editor with a schedule for every second weekend and its month view" src="../images/slideshow-editor.png"></p>

### Set up a schedule

| Field | What it does |
|---|---|
| **Repeat** | Every N days, every N weeks on the days you tick, or every N months on a day of the month or a weekday such as the first Sunday. |
| **All day**, or **From** and **To** | "To" may be up to 7 days later, so Friday 16:00 to Sunday 18:00 is one schedule. |
| **Starting** (start date) | Where the counting starts. For "every 2nd week" the week of the start date is the first one. Nothing runs before it. |
| **Ends on** | Optional. A time that starts on or before that date keeps its whole window. |
| **Album at this time** | Optional. Replaces the pictures of the slideshow while this schedule runs. Works with albums and the library. |

The editor writes the whole slideshow as one sentence and lists the next times under "Coming up". Read both before you save.

### Skip a time or add one

Every schedule has a month view. Tap a time to skip it, tap a free day to add one with the same hours. An exception does not shift the rhythm. If you change the rhythm later, exceptions that no longer fit have no effect until you change it back.

### Several schedules

The slideshow runs while any of its schedules runs. When two overlap and each has an album, the first one in the list decides.

Outside the times "Picture stays" sends nothing. Once a schedule has its own album you can choose "Pictures from …" instead (the option names the albums or the library of the slideshow): the frame then shows Kim's album while Kim is here and the family album otherwise.

### Editing while it runs

The saved schedules count from the moment you save. If your edit ends the time that is running now, the slideshow stops at once, and the editor says so before you save. Times follow the clock in Home Assistant's time zone, also when daylight saving time changes.

### Examples

| You want | How often? | When? |
|---|---|---|
| Pictures for a guest every second weekend | Hourly | Every 2 weeks on Friday, from Friday 16:00 to Sunday 18:00, with the start date in the first weekend's week |
| A new picture every 3 days | Other, 3 days | Always |
| Two albums that take turns every 3 days | Once a day | Two schedules, each every 6 days, all day for 3 days, start dates 3 days apart, each with its album |
| Weekday mornings | Every 30 minutes | Every week, Monday to Friday, 7:00 to 9:00 |
| Only on the first Sunday of the month | Hourly | Every month on the first Sunday, all day |
| Only during a holiday stay | Hourly | Every day, all day, with a start and an end date |

## Only when

"Only when" narrows a slideshow further: it runs while its schedules (if it has any) say so and every condition holds. A slideshow can have each kind once:

- **Home**: "When someone is home" or "When nobody is home" (after 15 minutes with nobody home). "Who counts?" picks persons from Home Assistant; with nobody picked every person counts. A person whose state is unknown counts as home, so a broken tracker never stops a frame.
- **Switch**: runs while a switch, helper (toggle), binary sensor or schedule of Home Assistant is on, or while it is off.

While a condition does not hold the slideshow sends nothing and the frame keeps its picture and saves battery. When the condition holds again, the picture changes once right away if the last change is older than the interval. A condition cannot be predicted, so the cost line says "at most".

If the entity of a condition is gone from Home Assistant, the slideshow waits, its row and editor say "Condition missing" and a notice appears under Repairs. Choose another entity or remove the condition; the notice clears itself.

## Pause when nobody is home

In the settings of a frame, "Pause when nobody is home" (off by default) stops every change of that frame while nobody is home: the frame keeps its picture and is not woken. As soon as someone comes home, it carries on with at most one change. "Counts" names the persons that count; "Change" opens "Who counts?", one list for all frames, saved on each tap, and with nobody picked every person counts. "Nobody home" is decided after 15 minutes without anyone home.

A picture that an automation sends to such a frame in the meantime is kept: the newest one per frame is sent when someone comes home, and the action answers that it was held. Pictures you send from the panel go out at once. A picture sent later wins over an older kept one, whether you or an automation sent it, and a picture you send by hand wins over the automatic changes of a slideshow. A kept picture does not cut a temporary show short: it is shown when the show ends. Under the switch the frame settings count the changes skipped in the last 30 days. The switch is disabled until Home Assistant knows a person with a device tracker.

## Shuffled or in order

Shuffled picks at random without repeats; in order follows the album.

## Pictures that fit the day

With "Fitting" a slideshow picks from its albums or the library what fits now: snow in winter, evening light in the evening, Christmas trees in December, a picture taken on this day some years ago. Pictures still take turns, so none comes back before the others that fit had theirs. When fewer than two pictures fit, chance decides among the others too; a picture of another occasion, such as a Christmas tree in July, stays out as long as two others are left. The pictures on a frame cannot be used for it, they only go in order.

The editor shows what would run now. A picture that was picked for a reason says so below it. You can also look ahead to this evening, Christmas Eve and midsummer. The page of a frame says why its picture was picked.

**Understand the pictures.** Without any AI, the date and time a picture was taken count. If Home Assistant has an AI Task entity that can look at pictures (for example from Google Gemini, OpenAI or a local Ollama), you can let it look at your pictures. It notes season, time of day and occasion, nothing else.

- It is off until you agree. The panel names the AI that receives the pictures.
- Only pictures of fitting slideshows are sent, as a reduced copy, one at a time and at most 300 a day.
- A picture the AI has understood is not sent again unless it changes. After an unusable answer it is tried a second time, then its date and time count. A change of picture never waits for the AI: if it does not answer, the slideshow keeps running with what is known.
- Your provider may charge for the requests.

**Your days.** Under "Your days" you enter dates of your household, for example a wedding anniversary, each with an album. On that day every fitting slideshow shows only pictures from that album. With a year the frame counts along: "Wedding anniversary, 12 years". 29 February counts on 28 February in other years.

## Shortest interval

At least 15 minutes, longer with more frames: max(15, ceil(n × 7.5 / 5) × 5) minutes.

## When the request budget is not enough

A change usually costs up to 11 requests (a status read, the upload, the confirmation checks and the delete of the picture it replaces), 3 when it only steps on the frame's own pictures. Now and then the cloud passes a picture over on a first generation frame with a SwitchBot app account: it is then sent once more and that change costs up to about 20. An upload the cloud reports as failed, or that did not reach the album after an unclear answer, is tried again and counts each time. The estimates leave these rare cases out. The editor warns when a slideshow would use more than the share. A slideshow with schedules is counted by its busiest day, not by the average of the week.

## The suggestion to start with

Every 180 minutes, quiet from 22:00 to 7:00.

## What moves a change

Sleep times and a used up budget pause or shift changes.

## Sleep times

A frame sleeps during its sleep times, when you are away and while the sleep switch is on. A frame that pauses while nobody is home rests then as well.

## Create a sleep time

Pick days, from and to, and frames.

## Past midnight and daylight saving time

A sleep time past midnight belongs to the day it starts.

## Away

Away puts every frame to sleep until the day you come back. On the Slideshows page, in the sleep times, choose Away, pick the date under Back on and turn it on; the page shows how many planned changes it skips. The frames wake at 0:00 on that day, unless a sleep time still runs then. You can end it early on the same page. An automation can hold frames asleep until a time with the action `artframe_studio.sleep` and its `until` field.

## Sleep mode by switch

The sleep switch holds frames asleep until it is turned off.

## What a sleep time saves and what it does not

No changes during sleep save requests and battery. On waking a frame changes at most once. Manual sends still go out.

---

Previous: [Sending images](sending.md) · [All chapters](../../README.md#guide) · [Deutsch](../guide.de.md) · Next: [Battery and requests](battery-and-requests.md)
