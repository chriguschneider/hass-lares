# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Release tags carry a `v` prefix (e.g. `v0.1.0`); the release workflow turns
an annotated tag into a GitHub release using the matching section below as
release notes.

## [Unreleased]

The first version of Lares: Nuces for the family, an account per child that
parents fill and that is spent on tablet time or pocket money.

### Added

- An account of Nuces per child that survives a restart, with a *Balance*
  sensor in whole Nuces on a device of their own. The daily Nuces arrive at
  local midnight; days on which Home Assistant was off are made up at the next
  start. Removing a child removes their account and its history. *Requires
  restart.*
- Setup asks who the parents are (at least one Home Assistant user; being an
  administrator is not enough). Children are added under Lares in Devices &
  services, each with a name, an optional Home Assistant user, an optional
  tablet and Nuces per day (6 by default). Renaming a child keeps their
  account. *Requires restart.*
- Three actions for parents: `lares.give`, `lares.take` and `lares.pay_out`.
  Only a parent gets through; a child, an administrator who is not a parent and
  a call without a user are refused and change nothing. Paying out more than is
  in the account is refused; a payout books the money (0.25 per Nux) and
  returns it. Every change is recorded with who made it, and bookings can be
  neither edited nor deleted. *Requires restart.*
- A page of its own in the sidebar, *Lares* at `/lares`, in the look shared by
  the Home Assistant extensions of this family, with the tabs Today, Activity,
  Rules and Setup, each with its own address. English and German, light and
  dark themes, usable on a phone from 320 px and with the keyboard. Shown by
  default; the option *Page in the sidebar* hides it without a restart.
  *Requires restart.*
- The tab *Today*: how things are, and a box per child with the balance, the
  time left on the tablet, screen time today, bedtime and whether it is locked,
  refreshed every minute. Parents get − and +, a slider to spend Nuces as
  tablet minutes or pocket money, and *Stop tablet*. Children and everybody
  else see the boxes without any control. A problem with the Family Link
  connection shows under *Needs you*. *Requires restart.*
- The tab *Activity*: the bookings grouped by day with who made them, filtered
  by child, and the week with what came in and what it went to. A child sees
  only their own bookings, and only parents see names. For children with a
  tablet it also shows the apps used today; Lares neither stores nor logs
  anything about them. *Requires restart.*
- The tab *Rules*, for parents: what a Nux is worth in tablet minutes (at least
  3) and in pocket money, the uses tablet time and pocket money on or off, the
  most tablet time a child can be given a day, and the Nuces per day of every
  child. A new value applies to later bookings; balances and past bookings stay
  as they are. Everybody else sees the rules without a way to change them.
  *Requires restart.*
- The tab *Setup*, for parents only: the children, tablets and parents, and
  the Family Link connection with the time of its last value. *Requires
  restart.*
- A tablet for a child, chosen from the devices of the Family Link integration
  (HAFamilyLink, checked with 2.11.0). Optional: without that integration no
  tablet is offered and everything else works, and one tablet belongs to one
  child. *Requires restart.*
- `lares.release` spends Nuces as time on the child's tablet (5 minutes for a
  Nux at the start) and books them only once the tablet shows more time left
  than before; otherwise it books nothing and says why, for a locked tablet,
  unknown time left, a use that is off or a release beyond the daily limit.
  Adding time is a new bonus over the one that runs. Checked on one real
  tablet with its screen off. *Requires restart.*
- `lares.stop_tablet` ends all time on the tablet and gives no Nuces back.
  *Requires restart.*
- Parents lock and unlock a child's tablet, with `lares.lock_tablet` and
  `lares.unlock_tablet` and with *Lock* or *Unlock* on the child's box.
  Locking ends the tablet time that is running and the Nuces stay booked.
  Unlocking puts the daily limit of today back and is refused during bedtime
  and while the daily limit is unknown. *Requires restart.*
- Release, stop, lock and unlock on one tablet take turns, and open pages learn
  about the result. *Requires restart.*
- Icon: a winking python guards a hazelnut.

### Under the hood

- Tests for the integration (pytest) and for the page (vitest), and ADRs for
  every decision.

## [v0.0.1] — 2027-01-01

### Added

- Repository scaffold from `repo-standard`: conventions (`AGENTS.md`), ADR
  process, CI, release workflow and opt-in agent automation.

[Unreleased]: https://github.com/chriguschneider/hass-lares/commits/master
[v0.0.1]: https://github.com/chriguschneider/hass-lares/commits/master
