<p align="center">
  <img src="https://raw.githubusercontent.com/chriguschneider/hass-lares/master/docs/images/icon.svg" alt="Lares icon: a winking python guards a hazelnut" width="120" />
</p>

<h1 align="center">Lares</h1>

<p align="center"><strong>Nuces for the family: an account per child that parents fill and that is spent on tablet time or pocket money, with a page of its own in the Home Assistant sidebar.</strong></p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-yellow.svg" /></a>
  <a href="https://hacs.xyz/"><img alt="HACS Custom" src="https://img.shields.io/badge/HACS-Custom-orange.svg" /></a>
  <a href="https://github.com/chriguschneider/hass-lares/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/chriguschneider/hass-lares/total" /></a>
  <a href="https://github.com/chriguschneider/hass-lares/actions/workflows/ci.yml"><img alt="CI status" src="https://img.shields.io/github/actions/workflow/status/chriguschneider/hass-lares/ci.yml?branch=master&label=CI" /></a>
  <a href="https://github.com/chriguschneider/hass-lares/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/chriguschneider/hass-lares" /></a>
  <a href="https://github.com/chriguschneider/hass-lares/commits/master"><img alt="Last commit" src="https://img.shields.io/github/last-commit/chriguschneider/hass-lares" /></a>
  <a href="https://buymeacoffee.com/chriguschneider"><img alt="Buy Me a Coffee" src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-FFDD00.svg" /></a>
  <a href="#ai-assisted-development"><img alt="AI Assisted" src="https://img.shields.io/badge/AI-assisted-2196F3.svg" /></a>
</p>

<p align="center">
  <a href="https://my.home-assistant.io/redirect/hacs_repository/?owner=chriguschneider&repository=hass-lares&category=integration"><img src="https://my.home-assistant.io/badges/hacs_repository.svg" alt="Open in HACS" /></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/chriguschneider/hass-lares/issues">Issues</a>
  &nbsp;·&nbsp;
  <a href="CHANGELOG.md">Changelog</a>
</p>

## What it does

Every child has an account of **Nuces**. (One is a Nux. Roman children played
with them, as with marbles.) Some arrive every day at midnight, parents give or
take some, and they are spent on what the family agreed on:

- **Tablet time**, 5 minutes for a Nux, released through Google Family Link
- **Pocket money**, 0.25 for a Nux, which the parents hand over. Lares only
  keeps count.

These are the values at the start; parents change them in Setup, under *Rules for everybody*.

A page in the sidebar of Home Assistant, *Lares* at `/lares`, has three tabs:

- **Today**: each child's balance and time left, and for parents the buttons
  to give, take, spend, stop and lock.
- **Statistics**: per child the screen time of a day, week, month or year, the
  devices and apps, the account of Nuces, and the latest bookings; *Show all*
  lists every booking with who made it. With two or more children a parent
  also sees *All*, which compares them: a tile per child, screen time of all
  on one scale, Nuces received, spent and saved, and the five most used apps.
- **Setup**: for parents only. Parents, children, their devices and the rules for
  everybody, as an overview or *Step by step*. Each change works at once.

Only parents change something, and Home Assistant itself refuses everybody
else. A child sees only their own account. Somebody who is neither a parent nor
a child (a wall tablet, or an administrator who is no parent) sees nothing of
the family, only a note. Every change is a booking with the user who made it;
nobody can edit or delete one, and after 800 days it is dropped while the
balance stays. How it works, and why, is in the [decisions](docs/adr/).

*Lares* is in the sidebar only for whom the page is. To have the entry anyway,
open *Edit sidebar* and show it. Hiding it is no protection: the address still
opens, and shows only the note.

![The tab Today: a card per child with its balance, a slider with a button for tablet time and one for pocket money, a row per device and the screen time of the last seven days](https://raw.githubusercontent.com/chriguschneider/hass-lares/master/docs/images/today.png)

## Installation

Install it with HACS:

1. Click **Open in HACS** above, or in HACS → ⋮ → *Custom repositories* add
   `https://github.com/chriguschneider/hass-lares` as type *Integration*.
2. Download **Lares** and restart Home Assistant. As long as there are only
   betas, open *Need a different version?* in the download dialog and pick the
   newest one.
3. Settings → Devices & services → **Add integration** → *Lares*.

It needs Home Assistant 2026.10 or newer. For tablets it needs the integration
[HAFamilyLink](https://github.com/noiwid/HAFamilyLink), checked with 2.11.0.
Without it everything but the tablets works.

For every child with a tablet, Lares keeps how long each app was used per
day and device: package, name and minutes, and which apps were always allowed
that day, from every device of the child's Family Link account except one given
to another child. It stays in Home Assistant (`.storage/lares.usage`), for 800
days; it is never logged, and diagnostics only count it. The names of the apps
go only to a parent and to the child itself.

Removing a child deletes their account, bookings and app times, removing the
integration deletes all of them.

## Configuration

Everything is set in **Setup** on the page of Lares, step by step or one by one:

- **Parents**: the Home Assistant users who may change things (an
  administrator alone is not enough). As long as there is no parent, an
  administrator chooses the first ones there.
- **Children**: each with a name, a colour, an optional user, Nuces per day
  (6 by default) and any number of devices, the first being the main one.
  Until the setup of a child is finished, the user of that child sees nothing
  of Lares.
- **Rules**: under *Rules for everybody*.

The dialog of Home Assistant (Settings → Devices & services → Lares) is the
other way to choose parents and add children. Its option *Page in the sidebar*
switches the page off.

## Actions for parents

| Action | What it does |
|---|---|
| `lares.give` | Adds Nuces to a child's account. |
| `lares.take` | Takes Nuces away; the balance may go below 0. |
| `lares.pay_out` | Spends Nuces as pocket money and returns the amount. Refused if the account holds less or pocket money is switched off in the rules. |
| `lares.release` | Spends Nuces as time on one tablet of the child and returns `nuces`, `minutes`, `balance`, `time_left`, `ends_at` and `tablet`, the device that got the time. |
| `lares.stop_tablet` | Ends all time given on the tablet today. No Nuces come back. |
| `lares.lock_tablet` | Locks the tablet. **This ends the running time; the Nuces stay booked.** The child's other tablets stay as they are. |
| `lares.unlock_tablet` | Unlocks the tablet and puts the daily limit of today back. Refused during bedtime, and while bedtime or the daily limit is not known. |

Each takes the `device_id` of the child and, except stop, lock and unlock,
`nuces`, a whole number of 1 or more. The four tablet actions also take an
optional `tablet`, one of the child's Family Link devices; without it they act
on the child's first tablet. A device that is not the child's is refused. A
child, an administrator who is not a parent, and a call without a user are
refused and nothing changes. The tablet actions need a device chosen for the
child and Family Link. What happens on a tablet never changes the account
afterwards.

A release books the Nuces only once the tablet shows more time left than before.
It books nothing and says why when:

- the account holds less, or another release for the child is under way, also
  on another of its tablets;
- the tablet is locked;
- the tablet has neither a daily limit nor a bonus, so no time left is known;
- the use is switched off in the rules;
- the release is beyond the daily limit of the rules;
- Google refuses, or no more time shows within 90 seconds.

Lares adds time as a new bonus on top of the one that runs, so that a tablet
in use is not interrupted. Checked on one real tablet, its screen was off. Not
checked is what the screen shows at the moment time is added.

The page is not the sensors: whoever can sign in to your Home Assistant can
still read every sensor, and dashboards keep working. A wall tablet can show
the balance sensors, even though it sees nothing on the page.

## AI-assisted development

Built by Chrigu Schneider & Claude, a human and an LLM working together. The
architecture calls and the trade-offs are human; a good share of the
typing, refactors and tests is [Claude Code](https://claude.com/claude-code),
locally and as unattended agents on GitHub (see
[`docs/agent-automation.md`](docs/agent-automation.md)).

AI-assisted commits carry a `Co-Authored-By:` trailer, so the history stays
honest. The badge is there because being upfront about how software gets
made beats pretending otherwise.

If this is useful to you, [a coffee](https://buymeacoffee.com/chriguschneider) is a nice way to say thanks. (Claude doesn't drink coffee. More for me.)

## Contributing

Issues and PRs are welcome. Conventions for humans and AI assistants are in
[`AGENTS.md`](AGENTS.md), decisions in [`docs/adr/`](docs/adr/). The repo
layout and automation come from [repo-standard](https://github.com/chriguschneider/repo-standard).

## Licence

[MIT](LICENSE)
