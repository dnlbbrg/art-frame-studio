# Battery and requests

How the daily request budget and the battery forecast work.

## The request budget

Art Frame Studio uses at most its daily share of the account's 10 000 requests.

## What counts and what does not

Cloud requests count. App account calls have their own limit and do not count.

## Daily share and reserve

Between 1 000 and 9 500, 5 000 by default. 500 stay in reserve for commands.

## How often the frames are polled

Every 5 minutes for 10 minutes after a command, every 15 minutes otherwise, every 30 minutes when more than 70 % of the share is used.

## Tight and used up

From 85 % the budget is tight. Used up means status reads stop until midnight.

## A worked example

Settings shows "Requests today" against one base, your daily share, for example 1,400 of 5,000 (28 %). Each frame row shows its absolute number of requests, and a line such as "Plus 12 requests without a frame (device list), 1,412 in all" adds the calls that belong to no frame. The week chart is titled "Recent days".

## The battery forecast

Estimates how long the battery lasts from the recent drop.

## Where the forecast gets its numbers

From the battery readings of the last days.

## What the forecast shows

An estimate, a lower bound or not enough data yet.

## Vendor figures

SwitchBot's stated runtime, linked to its source.

## Charge soon: the trigger

A device trigger fires when the battery lasts less than a set number of days.

## Low battery lengthens the interval

Below 30 % the shortest time a picture stays (15 minutes) doubles to 30 minutes. A longer interval, such as 3 hours, stays as set. When the forecast knows the battery would not last about 14 days at your interval, the shortest time also grows, up to 24 hours. The editor says so.

---

Previous: [Slideshows and sleep times](slideshows.md) · [All chapters](../../README.md#guide) · [Deutsch](../guide.de.md) · Next: [Automations](automations.md)
