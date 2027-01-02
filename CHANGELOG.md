# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Release tags carry a `v` prefix (e.g. `v0.1.0`); the release workflow turns
an annotated tag into a GitHub release using the matching section below as
release notes.

## [Unreleased]

### Added

- A little humour: four short expressions beside plain statements (*Bread and
  circuses* for the status field, *You shall not pass* behind a locked tablet,
  *Who watches the watchmen?* behind *Who is in control?*, *What have the
  Romans ever done for us?* once the setup is finished), English and German.
  The plain words always stay. The last row of *This page* in Setup, *I have no
  sense of humour*, ends them for the whole household; it is off from the
  start. Requires restart.
- Setup step by step: four questions (*Who is in control?*, *Who are the
  children?*, *Which device belongs to whom?*, *What applies to everybody?*)
  lead a new family through the setup, at the top of Setup next to the
  overview. Every step is saved at once, so you can stop at any time and go on
  later, also on another device; the children you choose wait until *Finish*,
  and only then get their first Nuces. A parent of a family without any child
  sees *Lares does not know your family yet* on Today and Activity, with
  *Step by step* and *Do it myself*. Requires restart.
- Add a child on the page: *Add a child* in the Setup overview now leads every
  parent (no longer only administrators, and no longer to Home Assistant)
  through three steps: *Which child is it?* (a user of Home Assistant, or
  without a user of their own), *Which device does Mia have?* and *What applies
  to Mia?*. The child waits, with no account and no Nuces, until *Finish*; in
  between it stands pale at the end of *Family*, *not finished yet*, and *Do not
  add Mia* removes it again. Requires restart.

### Changed

- *Lares* in the sidebar only for whom the page is: parents, children, and an
  administrator while no parent is chosen. Everybody else (a wall tablet, an
  administrator who is no parent) no longer has the entry; their other hidden
  pages and the order stay. It comes back when they become a parent or a child,
  or when Lares is removed, and whoever shows it again with *Edit sidebar* keeps
  it. This is no protection: the address still opens and shows only the note.
  For somebody who never used *Edit sidebar*, it goes after their next page
  load. Requires restart.
- The rules for everybody moved into Setup, and the tab *Rules* is gone: the
  box *Rules for everybody* has the rows *One Nux* (what a Nux is worth on the
  tablet and as pocket money, each with a switch for the use) and *At most a
  day* (the tablet time a child can buy per day, or no limit). There is no
  *Save* any more; each row works at once and applies to later bookings. The
  Nuces per day are on the page of each child. `/lares/rules` leads to Setup,
  for a child to Today. Requires restart.

- Times in English read *3:20 PM*, not *03:20 PM*, and German durations say
  *1 h 10 min* in place of *1 Std. 10 Min.*. Requires restart.
- A new child has its first Nuces at once: the daily Nuces of the day it is
  added or starts are booked right away, and the next ones at midnight, also
  for children added in the dialog. Accounts that exist are not touched. Behind
  the scenes a child can now wait until the setup is finished (no account, no
  sensor, in no view), and the page's setup remembers where its steps stand.
  Requires restart.

- In Setup a parent changes and removes a child on the page: the row of a child
  in the overview leads to `/lares/setup/child/<id>` for every parent, no
  longer to Home Assistant. There the name and colour (ten named colours), the
  user of the child, the Nuces a day and the tablet are changed; each row works
  at once and says *Saved* or why it was refused. Removing a child asks first
  and names the Nuces that are gone with it. Requires restart.
- Setup shows what belongs to whom: the boxes *Family* (parents, and a row per
  child with its tablet), *Connections* (Family Link, or that Lares works
  without it) and *This page*. Parents are chosen on the new page
  *Who is in control?* (`/lares/setup/parents`) with one switch per user; a
  switch works at once, a refusal puts it back and says why, and switching
  yourself off asks first. While there is no parent, an administrator sees only
  this page and presses *Use …* to save the choice. Requires restart.

- Lares can be added without choosing a parent: an administrator chooses them
  on the page as long as no active parent exists, and changed parents take
  effect without reloading Lares. Requires restart.
- The page shows nothing of the family to somebody who is neither a parent nor
  a child: a wall tablet or an administrator who is no parent now sees one
  note instead of all children. To see the children there, use the balance
  sensors on a dashboard, or add the user as a parent or child in Lares (an
  administrator finds a button to the settings on the page). Requires restart.
- On Today, Nuces are spent right in the card of each child: every card has
  its own slider with a button per use, and *Stop tablet* sits beside *Lock*
  at the bottom of the card. You no longer choose a child with *Use* first;
  each slider keeps its number until a booking. Without Nuces the buttons stay
  in place, switched off. The box *This week* is gone from Today; the week is
  still on Activity. Requires restart.
- The cards of Today say the same with fewer words and more symbols: the
  slider ends in a hazelnut and a number, the two use buttons stand beside
  each other with a tablet or cash symbol and their value, and *locked*, Stop
  and Lock sit in the line of the tablet as round buttons. Bedtime and screen
  time are one line at the bottom of the card. Screen readers and a tooltip
  still get the full words. Requires restart.
- A new user, tablet or number of Nuces per day for a child takes effect
  without reloading Lares, so an open page keeps its view; only adding,
  removing or renaming a child reloads. The dialog now also refuses a user who
  is switched off and a tablet that is gone. Requires restart.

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

[Unreleased]: https://github.com/chriguschneider/hass-lares/compare/v0.1.0-beta.1...master
[v0.1.0-beta.1]: https://github.com/chriguschneider/hass-lares/releases/tag/v0.1.0-beta.1
[v0.0.1]: https://github.com/chriguschneider/hass-lares/commits/master
