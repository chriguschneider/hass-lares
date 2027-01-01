# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Release tags carry a `v` prefix (e.g. `v0.1.0`); the release workflow turns
an annotated tag into a GitHub release using the matching section below as
release notes.

## [Unreleased]

### Added

- The tab Setup, for parents only: the areas *Children*, *Tablets* and
  *Who may book?* with how many children and connected tablets there are and
  the names of the parents, each row leading administrators to the settings;
  beside them the Family Link connection with the time of the last value.
  Other users do not see the tab. A connection without a value for 15
  minutes is named as a problem there and under *Needs you* on Today.
  *Requires restart.*
- Icon: a winking python guards a hazelnut.
- Setup asks who the parents are (at least one Home Assistant user; being an
  administrator is not enough). Children are added under Lares in Devices &
  services, each with a name, an optional Home Assistant user and Nuces per
  day (6 by default). Renaming a child keeps their account. *Requires
  restart.*
- Every child has an account that survives a restart, and a *Balance* sensor
  in whole Nuces on a device of their own. The daily Nuces arrive at local
  midnight; days on which Home Assistant was off are made up at the next
  start. Removing a child removes their account and its history.
  *Requires restart.*
- Three actions for parents: `lares.give`, `lares.take` and `lares.pay_out`,
  each with the child's device and a number of whole Nuces. Only a parent
  gets through; a child, an administrator who is not a parent and a call
  without a user are refused and change nothing. Paying out more than is in
  the account is refused with a readable message; a payout books the money
  (0.25 per Nux) and returns it. Every change is recorded with who made it.
  *Requires restart.*
- A page of its own in the sidebar, *Lares* at `/lares`, in the look shared
  by the Home Assistant extensions of this family: the colour icon and the
  name at the top, the tabs Today, Activity, Rules and Setup with a symbol
  each, on a phone as a bar at the bottom. Every tab has its own address, so
  the back button, a reload and a bookmark land on the same tab.
  English and German, light and dark themes, usable on a phone from 320 px
  and with the keyboard. Shown by default; the option *Page in the sidebar*
  hides it without a restart. Dashboards do not load it. *Requires restart.*
- The tab *Today*: a status field on how things are, with how many tablets
  are on (*One tablet is on, 20 min left*; with several, when the first ends)
  and who has no Nuces left; for parents *Needs you* when a tablet gives no values;
  then a box per child with the balance as the big number and, with a
  tablet, a line on the time in words (*20 of 30 min left, until 17:30*,
  what is left of the daily limit, *No time released*, or *unknown*, with a
  bar that stays empty while no time runs), screen time today, bedtime and whether it is
  locked, refreshed every minute. When updates stop, the page says since
  when. Parents get − and + at the right of the balance, whose answer stands
  beside the balance and goes away after 4 seconds, *Use* and *Lock* or
  *Unlock* at the bottom of every box, with the answer to *Lock* and an
  error after − or + right above them (an error stays until the next
  press), and one slider up to the balance with a button per use that says
  what it is worth: tablet minutes, or pocket money (asked once before it is
  booked), plus *Stop tablet* while time is running, also with both uses
  off. Buttons wrap onto a second line rather than break a word. On a phone the slider opens
  right below the chosen child. Beside the slider, or below it on a phone,
  *This week* for all children together: Nuces received, for the tablet and
  as pocket money. A button turns while its command runs. The
  chosen child and the slider stay when you come back to the page. Children
  and everybody else see the boxes without any control. *Requires restart.*
- The tab *Activity*: chips to filter by child (*All* first), the bookings
  grouped by day (*Today*, *Yesterday*, then the date, each a title of the
  box), each with the letter of the child, what it was for, the time, who
  made it and the amount (*+1*, *−2*); the first 20, then *Show older
  bookings*. The daily Nuces of a day come once for every child. Beside
  them, or above them when the page is narrower than about 760 px (a phone,
  or beside an open sidebar), the week with its days below the title and a
  row per child: the name and the Nuces spent, a bar in the colour of the
  child below them, and below that what came in
  and what it went to, summed from the bookings; the week begins on the day your
  settings or language say. A child sees only their own bookings, and only
  parents see names; a parent who no longer exists shows as *former user*.
  Bookings can be neither edited nor deleted. *Requires restart.*
- *Activity* also shows the apps a child used today, for children with a
  tablet: the five most used with a bar and their minutes, the others after
  *Show all*, and the apps that Family Link always allows folded away with
  their sum behind a line with an arrow. Where the tablet does not say, the page says so instead of
  showing 0 minutes. A child sees only their own apps. Lares neither stores
  nor logs anything about apps. *Requires restart.*
- A child can be given a tablet in their settings, chosen from the devices of
  the Family Link integration (familylink). Optional: without that
  integration no tablet is offered and everything else works as before, and
  one tablet belongs to one child. *Requires restart.*
- Two more actions for parents: `lares.release` spends Nuces as time on the
  child's tablet (5 minutes for a Nux), `lares.stop_tablet` ends all time on
  it and gives no Nuces back. A release books the Nuces only once the tablet
  shows more time left than before, and otherwise books nothing and says why
  (also for a locked tablet, which gets no time); a second release for the same child waits for the first. Not yet confirmed
  on a real tablet that adding time leaves a tablet in use alone. *Requires
  restart.*
- Parents lock and unlock a child's tablet: with the actions
  `lares.lock_tablet` and `lares.unlock_tablet`, and with *Lock* or *Unlock*
  on the child's box in *Today*. The button follows the lock Family Link
  reports, not whether time is left, and is not there while the lock state is
  unknown. The page shows the change as under way until the tablet reports it,
  and says after 90 seconds if it is not confirmed. Neither changes the
  account. Locking ends the tablet time that is running, and unlocking does
  not bring it back; while time runs, the box says so before *Lock* is
  pressed, and the Nuces stay booked. Unlocking never opens more than the
  lock had closed: Lares sets the tablet's daily limit again right after the
  unlock, and locks it again (and says so) if that does not work. Unlocking
  is refused during bedtime and while the daily limit is unknown.
  *Requires restart.*
- The tab *Rules*: parents set what a Nux is worth in tablet minutes (at
  least 3) and in pocket money, switch the uses tablet time and pocket money
  on or off, set the most tablet time a child can be given a day, and the
  Nuces per day of every child, with what each child would have after 30 days
  of saving everything. A new value applies to later bookings; balances and
  past bookings stay as they are, and new Nuces per day come from the next
  midnight. On a wide screen in two columns, one row per child with its
  field. A release beyond the limit of the day is refused and says how
  much is left; the limit counts what was released today, and stopping early
  gives nothing back. A use that is off has no button on *Today* and is
  refused by the actions too. Everybody else sees the rules without a way to
  change them. *Requires restart.*

### Removed

- The *update interval* option: Lares fetches nothing. *Requires restart.*

### Fixed

- The page is no longer too high on phones with a notch: it leaves the room
  free that Home Assistant keeps at the top and the bottom. *Requires
  restart.*

## [v0.0.1] — 2027-01-01

### Added

- Repository scaffold from `repo-standard`: conventions (`AGENTS.md`), ADR
  process, CI, release workflow and opt-in agent automation.

[Unreleased]: https://github.com/chriguschneider/hass-lares/compare/v0.0.1...HEAD
[v0.0.1]: https://github.com/chriguschneider/hass-lares/releases/tag/v0.0.1
