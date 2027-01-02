# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Release tags carry a `v` prefix (e.g. `v0.1.0`); the release workflow turns
an annotated tag into a GitHub release using the matching section below as
release notes.

## [Unreleased]

### Added

- Statistics has a chip *All* for parents with two or more children, and `/lares/statistics` opens it. A tile per child leads to the child; the screen time of all children is drawn on one scale (a week side by side with a table of the values, the other periods a small chart per child, gaps hatched); one line per child shows the Nuces received, used for tablet time and pocket money, and saved; the five most used apps of all children say who used them. Requires restart.

### Changed

- The tab *Activity* is now *Statistics*: per child the screen time, the devices and apps, the account of Nuces and the latest five bookings up to the end of the period. *Show all* opens every booking of the child by day, with who made it and *Load more*. The address names the child (`/lares/statistics/alex`), so a bookmark opens that child; an old bookmark of *Activity* leads to *Statistics*, and the chart on *Today* opens the statistics of its child. The week and the apps of today of *Activity* are in the statistics now; requires restart.
- Statistics is laid out in two columns on a wide screen and reads more easily: every day of a week is named below its bar with its time, a day still to come is empty and only a past day without data is hatched, the grid *When on a device* shows the hours 6 to 22 (and others that were used) with a legend, devices and apps have a symbol and their bar, the account names the balance of each day and what was taken away, and the latest bookings say *today* and *yesterday*. The sentence of a day says that it compares with all of yesterday. Requires restart.

### Fixed

- Statistics asks again after a booking, a change in the family or at midnight, at most every 5 seconds, and keeps what it shows meanwhile. *Day*, *Week*, *Month* and *Year* follow the language of the page, a child without a device reads *No device*, the keyboard focus is no longer lost after *Show all*, the way back, *Try again* and the last *Load more*, and a list of more than 200 bookings stays as long as it was. Requires restart.

### Under the hood

- The commands `lares/week` and `lares/apps` and the old `tablet` field of the page (`lares/family`, `lares/setup`, `lares/setup/child/add` and `save`) are gone (ADR-0009); the page has used `tablets` and `lares/statistics` for some time.

## [v0.1.0-beta.3] — 2027-01-02

![The tab Today of Lares: a card per child with its photo in a ring, the balance beside a hazelnut, a slider with a nut for a handle, a row per device and a small chart of the last seven days](https://raw.githubusercontent.com/chriguschneider/hass-lares/master/docs/images/today.png)

**Several devices per child, and a friendlier Today.** Give time to one device or the other, each with its own Stop and Lock. A child with a device shows a ring that runs down while time is open, and a small chart of the last seven days; the photo comes from Home Assistant. For families who like to try a beta: in HACS, open *Need a different version?* and pick it.

**What you need to do:** restart Home Assistant after the download. Accounts, children and rules stay as they are. To add a second device, open the child in *Setup*.

### Details

#### Added

- A child can have any number of devices from Family Link, each with a switch in *Setup*. The first one is the main device, used by actions that name none. A device that Family Link does not find right now stays until you switch it off.
- Today has a row per device: locked or how much time is left, with its own Stop and Lock. With two or more, *On which?* above the slider chooses the one that gets the time.
- The photo comes from the person in Home Assistant that belongs to the user of the child. Without one the first letter stays.
- A small chart at the foot of each card shows the screen time of the last seven days; a press opens *Activity* for that child. It replaces the line *Screen time today*.
- The status field, *Needs you* and the bottom line of a card count or name every device.
- The actions release, stop, lock and unlock take an optional `tablet`, and a release returns the device that got the time. Without it nothing changes for your automations.
- Lares now keeps how long each app was used per day and device, also on devices of the same Family Link account that you have not chosen, for the statistics of the next beta. It takes over the past days that the recorder of Home Assistant still has, 10 by default. This stays in Home Assistant, for 800 days, and goes with the child or the integration.

#### Changed

- The balance is a hazelnut beside a big number, and the slider has a nut for a handle.
- The daily limit of the rules counts the time of all devices of a child together, and only one release per child runs at a time.
- Bookings are kept 800 days instead of 400, so that a year can be compared with the one before.

#### Fixed

- A release refused because of the daily limit says *1 Nux* instead of *1 Nuces*.

#### Under the hood

- New commands for the page: the screen time of the last seven days, and statistics by day, week, month and year. The code of the statistics page is there too, but nothing shows it yet.

## [v0.1.0-beta.2] — 2027-01-02

![The tab Today of Lares: a card per child with its Nuces, a slider with a button for the tablet and one for pocket money, and the time left on the tablet](https://raw.githubusercontent.com/chriguschneider/hass-lares/master/docs/images/today.png)

**One card per child, and the whole setup on the page.** Give time or pay out pocket money right on the card of a child. Choose the parents, add children and change the rules in *Setup*, step by step if you like. For families who like to try a beta: in HACS, open *Need a different version?* and pick it.

**What you need to do:** restart Home Assistant after the download. Accounts, children and rules stay as they are. Whoever is neither a parent nor a child, such as a wall tablet or an administrator, no longer sees the children: add them in *Setup*, or put the balance sensors on a dashboard.

### Details

#### Added

- Setup step by step: parents, children, devices, rules. Every step is saved at once, so you can stop and go on later, also on another device. The children wait until *Finish* and only then get their first Nuces; until then their user sees nothing of Lares.
- Parents add, change and remove a child on the page: name, colour, user, Nuces a day and tablet. Removing asks first and names the Nuces that are gone with it.
- Parents are chosen on the page, with a switch per user. As long as there is none, an administrator starts at the first step, and Lares can be added without choosing a parent.
- A little humour: four short expressions beside the plain words, in English and German. *I have no sense of humour* in Setup ends them for the whole household.

#### Changed

- Today: each card has its own slider with a button per use, and Stop and Lock as round buttons in the line of the tablet. Fewer words, more symbols; screen readers and tooltips still get the full words.
- The rules are in Setup: what a Nux is worth, and the most tablet time a child can buy per day. Each change works at once. `/lares/rules` leads there.
- The page shows nothing of the family to somebody who is neither a parent nor a child, and the entry in the sidebar is gone for them. Hiding the entry is no protection; the server refuses the data. *Edit sidebar* brings the entry back.
- A new child gets the Nuces of its first day at once, and the next ones at midnight. Existing accounts are not touched.
- A new user, tablet or number of Nuces takes effect without reloading, so an open page keeps its view. The dialog refuses a user who is switched off and a tablet that is gone.
- Times in English read *3:20 PM*, durations in German *1 h 10 min*.

#### Removed

- The tab *Rules* with its button *Save*, and on Today the button *Use* and the box *This week* (the week is still on *Activity*).

## [v0.1.0-beta.1] — 2027-01-01

![The tab Today of Lares: a box per child with its Nuces, the time left on the tablet and the buttons for parents](https://raw.githubusercontent.com/chriguschneider/hass-lares/master/docs/images/today.png)

**Pocket money and tablet time for children, in one account.** Every child gets a few Nuces a day. Parents add or take some, and spend them on tablet time or pocket money, on a page of its own in the sidebar. This is a first beta, for families who like to try things: in HACS, open *Need a different version?* and pick it.

**What you need to do:** restart Home Assistant after the download, then add *Lares* and choose the parents.

### Details

#### Added

- An account of Nuces per child that survives a restart, with a *Balance*
  sensor in whole Nuces on a device of their own. The daily Nuces arrive at
  local midnight; days on which Home Assistant was off are made up at the next
  start. Removing a child removes their account and its history.
- Setup asks who the parents are (at least one Home Assistant user; being an
  administrator is not enough). Children are added under Lares in Devices &
  services, each with a name, an optional Home Assistant user, an optional
  tablet and Nuces per day (6 by default). Renaming a child keeps their
  account.
- Three actions for parents: `lares.give`, `lares.take` and `lares.pay_out`.
  Only a parent gets through; a child, an administrator who is not a parent and
  a call without a user are refused and change nothing. Paying out more than is
  in the account is refused; a payout books the money (0.25 per Nux at the start) and
  returns it. Every change is recorded with who made it, and bookings can be
  neither edited nor deleted.
- A page of its own in the sidebar, *Lares* at `/lares`, in the look shared by
  the Home Assistant extensions of this family, with the tabs Today, Activity,
  Rules and Setup, each with its own address. English and German, light and
  dark themes, usable on a phone from 320 px and with the keyboard. Shown by
  default; the option *Page in the sidebar* hides it without a restart.
- The tab *Today*: how things are, and a box per child with the balance, the
  time left on the tablet, screen time today, bedtime and whether it is locked,
  refreshed every minute. Parents get − and +, a slider to spend Nuces as
  tablet minutes or pocket money, and *Stop tablet*. Children and everybody
  else see the boxes without any control. A problem with the Family Link
  connection shows under *Needs you*.
- The tab *Activity*: the bookings grouped by day with who made them, filtered
  by child, and the week with what came in and what it went to. A child sees
  only their own bookings, and only parents see names. For children with a
  tablet it also shows the apps used today; Lares neither stores nor logs
  anything about them.
- The tab *Rules*, for parents: what a Nux is worth in tablet minutes (at least
  3) and in pocket money, the uses tablet time and pocket money on or off, the
  most tablet time a child can be given a day, and the Nuces per day of every
  child. A new value applies to later bookings; balances and past bookings stay
  as they are. Everybody else sees the rules without a way to change them.
- The tab *Setup*, for parents only: the children, tablets and parents, and
  the Family Link connection with the time of its last value.
- A tablet for a child, chosen from the devices of the Family Link integration
  (HAFamilyLink, checked with 2.11.0). Optional: without that integration no
  tablet is offered and everything else works, and one tablet belongs to one
  child.
- `lares.release` spends Nuces as time on the child's tablet (5 minutes for a
  Nux at the start) and books them only once the tablet shows more time left
  than before; otherwise it books nothing and says why, for a locked tablet,
  unknown time left, a use that is off or a release beyond the daily limit.
  Adding time is a new bonus over the one that runs. Checked on one real
  tablet with its screen off.
- `lares.stop_tablet` ends all time on the tablet and gives no Nuces back.
- Parents lock and unlock a child's tablet, with `lares.lock_tablet` and
  `lares.unlock_tablet` and with *Lock* or *Unlock* on the child's box.
  Locking ends the tablet time that is running and the Nuces stay booked.
  Unlocking puts the daily limit of today back and is refused during bedtime
  and while bedtime or the daily limit is unknown.
- Release, stop, lock and unlock on one tablet take turns, and open pages learn
  about the result.
- Icon: a winking python guards a hazelnut.

#### Under the hood

- Tests for the integration (pytest) and for the page (vitest), and ADRs for
  every decision.

## [v0.0.1] — 2027-01-01

### Added

- Repository scaffold from `repo-standard`: conventions (`AGENTS.md`), ADR
  process, CI, release workflow and opt-in agent automation.

[Unreleased]: https://github.com/chriguschneider/hass-lares/compare/v0.1.0-beta.3...master
[v0.1.0-beta.3]: https://github.com/chriguschneider/hass-lares/compare/v0.1.0-beta.2...v0.1.0-beta.3
[v0.1.0-beta.2]: https://github.com/chriguschneider/hass-lares/compare/v0.1.0-beta.1...v0.1.0-beta.2
[v0.1.0-beta.1]: https://github.com/chriguschneider/hass-lares/releases/tag/v0.1.0-beta.1
[v0.0.1]: https://github.com/chriguschneider/hass-lares/commits/master
