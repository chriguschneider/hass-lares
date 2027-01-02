# ADR-0010: Statistics come from the recorder and from app times Lares keeps

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

Statistics replaces Activity (ADR-0008). Screen time per device is a `total_increasing` sensor, so Home Assistant compiles long-term statistics for it, one value per hour, which are never purged automatically. Time per app is an attribute that only holds the current day. The account keeps bookings for 400 days, too short for "Year" and one step back.

## Decision

**Three sources, each optional.**

| What | From | Reaches back |
|---|---|---|
| screen time per device, hour and day | long-term statistics of the recorder (`statistics_during_period`, `change`, in minutes) | as far as the recorder has them |
| time per app | what Lares keeps itself | from the first day it was kept |
| Nuces received, spent, balance | the bookings of Lares | 800 days |

The recorder is an `after_dependencies` entry, not a dependency. Without it, or for a device it does not record, screen time is unknown and everything else works.

**Lares keeps the app times.** Per child, device and local day: package, name and minutes of each app, and which packages were always allowed then. In a `Store` of its own (`lares.usage`), not in the recorder, not in entities. It records every device of the Family Link account of the child that has a screen time sensor, except a device given to another child, so that choosing a second device later loses no days. A value of a day only grows: per app the largest value seen counts, so an outage, an empty list or a value that jumps back changes nothing. Readings between 00:00 and 00:05 local time are ignored, as they may still be those of the day before. Kept 800 days; removed with the child and with the integration. The first time, the days the recorder still has (`purge_keep_days`, 10 by default) are read from the history of the sensor.

**Names of apps** leave the server only to a parent and to the child itself. Never in logs, diagnostics, entities or the recorder through Lares. This ends "never stored" for apps.

**A command per question, computed on request.** The server works out periods in the time zone of Home Assistant. Day, Week, Month, Year follow the shared rules of the design: Month opens with the last 30 days, Year with the last 12 months, one step back is the last whole month or year of the calendar; both compare with the same length before. A week starts on Monday.

**Unknown is not zero.** A column is unknown when no device of the child has a value in it. Averages count known days only. A comparison is left out when the time before has no known day.

**"With Nuces" is not a share of the screen time.** Family Link does not say whether a minute was one bought with Nuces or one of the daily limit, and a released minute need not be used. Screen time is therefore split only into *always allowed apps* (the sum of the kept minutes of those apps) and *other* (the rest of the screen time), and only for days with kept apps. The minutes *released with Nuces* (from the bookings) stand beside it as a number of their own, never stacked on it.

**Devices shown are those of the child now.** A device that was taken away no longer counts, also for the past.

## Consequences

- Days before Lares kept apps stay hatched; nothing is estimated.
- The recorder treats a fall of more than 10 % of a `total_increasing` sensor as a new count. If Family Link corrects a day downwards by that much, the statistics count it twice. Lares shows what the recorder says.
- After a gap, the minutes of the gap are counted in the hour in which they were reported.
- A renamed entity keeps its statistics; a device removed and added again starts anew.
