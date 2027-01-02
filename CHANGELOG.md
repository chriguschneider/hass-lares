# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Release tags carry a `v` prefix (e.g. `v0.1.0`); the release workflow turns
an annotated tag into a GitHub release using the matching section below as
release notes.

## [Unreleased]

### Added

- The page has the code for the statistics of one child: screen time of a day, week, month or year with the average and how it compares with the time before, the devices side by side, and a grid of the hours of the week. Nothing shows it yet; the tab follows. Requires restart.
- The code for the statistics of one child also has an *Apps* box (the apps of the period with their time, the change a day against the time before and a mark for always allowed apps, and where the period starts before Lares began to write them down, a sentence that says since when) and a *Nuces account* box (the balance, what was received and spent, bars with the balance as a line, and for a year the balance at the end of each month). Nothing shows it yet; the tab follows. Requires restart.
- A child can be given several devices, in the dialog and in the setup commands. Children that have one keep it without any step. Requires restart.
- Today shows a row for every device of a child, with its name, whether it is locked or how much time it has, and its own Stop and Lock or Unlock. With two or more devices, *On which?* above the slider chooses the one that gets the time; the choice stays until that device is gone. The status field counts the devices that are on, *Needs you* names each device that gives no values, and the bottom line shows the earliest bedtime and the screen time of all devices together. Requires restart.
- The actions release, stop, lock and unlock take an optional `tablet`, one of the child's devices; without it they act on the first one as before. Only one release per child runs at a time, also on two devices, and the daily limit counts the time of all of them. A release now also returns `tablet`, the device that got the time. Requires restart.
- Lares now keeps, for every child with a tablet, how long each app was used per day and device, also on other devices of the same Family Link account, so that no day is missing once statistics arrive. Nothing of it is shown yet. It stays in Home Assistant, is kept 800 days, and goes with the child or the integration; diagnostics only count it. Requires restart.
- The first time Lares keeps a device, it also takes over the app times of the past days that Home Assistant's recorder still has (10 days by default), so the days before the update are not lost. Without the recorder, nothing changes. Requires restart.
- The view of the family carries the picture of each child, taken from the person of the child's user in Home Assistant; only a path of Home Assistant or an `http(s)` address is passed on, and nothing else of the person is read. A new command, `lares/screen_week`, gives the screen time of the last seven days per child, for the small chart on Today; nothing shows it yet. Requires restart.
- A new command, `lares/statistics`, gives the screen time of a day, a week, a month or a year, and of the ones before, per child: per column, per device, per hour of the week, the average of the days Home Assistant's recorder knows and the same for the time before. A child gets only its own; nothing shows it yet. Requires restart.
- `lares/statistics` also says which apps were used in the period, against the period before, and how much of each day went to apps that are always allowed, from the app times Lares keeps, and what happened on the account: Nuces received, taken, spent on the tablet and paid out, the minutes released and the balance at the end of each day or month. The names of the apps go only to a parent and to the child itself. `lares/bookings` takes an optional `until`, the last day to show, so that a past period shows its own bookings. Requires restart.
- At the foot of each card on Today, a small chart shows the screen time of the last seven days, with today in bold and a day Lares does not know hatched. It replaces the line *Screen time today*, says today's value beside it, and a press opens Activity for that child. Without devices, or when it cannot be loaded, the card stays as it was. Requires restart.
- In *Setup* a parent chooses any number of devices for a child: on the page of the child, in step 3 of *Step by step* and when adding a child, each device has a switch of its own. The first one is the *main device*, used by actions that name no device; a device Family Link does not find right now stays, as *not found right now*, until it is switched off. In step 3 a device another child has just been given stays where it was, switched off and marked *with Sam*, so the list does not jump; the devices of a child are indented, and the main device is named. The overview counts the devices of each child. Requires restart.

### Changed

- Bookings are kept 800 days instead of 400, so that a year and the one before can be compared; the balance stays as it is. Requires restart.

- The card of a child on Today shows its photo in a ring that runs down like a clock while tablet time is open, with a lock on it when every device is locked. The balance is a hazelnut beside a big number, the slider has a nut for a handle, and what to spend sits on a surface of its own. Requires restart.

### Fixed

- A release refused because of the daily limit no longer says *1 Nuces*: with one it says *1 Nux*, otherwise *Nuces*. Lares also no longer triggers Home Assistant's warning about reading the device registry as a mapping. Requires restart.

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

[Unreleased]: https://github.com/chriguschneider/hass-lares/compare/v0.1.0-beta.2...master
[v0.1.0-beta.2]: https://github.com/chriguschneider/hass-lares/compare/v0.1.0-beta.1...v0.1.0-beta.2
[v0.1.0-beta.1]: https://github.com/chriguschneider/hass-lares/releases/tag/v0.1.0-beta.1
[v0.0.1]: https://github.com/chriguschneider/hass-lares/commits/master
