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
- **Activity**: every booking with who made it, the week, and the apps used today.
- **Setup**: for parents only, children (with their Nuces per day), tablets,
  parents, the Family Link connection and the rules for everybody: what a Nux
  is worth, which uses are on, and the most tablet time a day. Every row works
  at once and applies to later bookings. A new family is led through four
  questions, *Step by step* (parents, children, devices, rules); the choice at
  the top of Setup switches between them and the overview, and every step is
  saved at once, so you can stop and go on later. Children are added on the
  page too: *Add a child* in the overview leads every parent through three
  steps (which child, which device, what applies), and a child who is not
  finished yet waits, pale, at the end of *Family*. The dialog of Home
  Assistant still works.

Only parents change something, and Home Assistant itself refuses everybody
else. A child sees only their own account. Somebody who is neither a parent nor
a child (a wall tablet, or an administrator who is no parent) gets nothing of
the family on the page, only a note; a parent can add them in Lares. Every change is a booking with the
user who made it; nobody can edit or delete one, and after 400 days it is
dropped while the balance stays. How it works, and why, is in the
[decisions](docs/adr/).

**Who has *Lares* in the sidebar.** Parents, children, and an administrator
while no parent is chosen yet. Lares hides the entry for everybody else, once,
in the list that *Edit sidebar* writes too, and gives it back when that person
becomes a parent or a child, or when Lares is removed. **This is no
protection**: the address `/lares` still opens and shows only the note. To have
the entry again anyway, open *Edit sidebar* (hold the title of the sidebar)
and show *Lares*; Lares does not hide it a second time. For somebody who never
used *Edit sidebar*, it is hidden after their browser has loaded Home Assistant
once with the new version. Lares as the page somebody starts with stays in the
sidebar.

![The tab Today: a box per child with its Nuces, the time left on the tablet and the buttons for parents](https://raw.githubusercontent.com/chriguschneider/hass-lares/master/docs/images/today.png)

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

Removing a child deletes their account and bookings, removing the integration
deletes all of them.

## Configuration

Everything is set in **Setup** on the page of Lares, step by step or one by one:

- **Parents**: the Home Assistant users who may change things (an
  administrator alone is not enough). As long as there is no parent, an
  administrator chooses the first ones there.
- **Children**: each with a name, a colour, an optional user, Nuces per day
  (6 by default) and an optional tablet. Until the setup of a child is
  finished, the user of that child sees nothing of Lares.
- **Rules**: under *Rules for everybody*.

The dialog of Home Assistant (Settings → Devices & services → Lares) is the
other way to choose parents and add children.

- **Page in the sidebar**: an option, on by default.

## Actions for parents

| Action | What it does |
|---|---|
| `lares.give` | Adds Nuces to a child's account. |
| `lares.take` | Takes Nuces away; the balance may go below 0. |
| `lares.pay_out` | Spends Nuces as pocket money and returns the amount. Refused if the account holds less or pocket money is switched off in the rules. |
| `lares.release` | Spends Nuces as time on the child's tablet and returns `nuces`, `minutes`, `balance`, `time_left` and `ends_at`. |
| `lares.stop_tablet` | Ends all time given on the tablet today. No Nuces come back. |
| `lares.lock_tablet` | Locks the tablet. **This ends the running time; the Nuces stay booked.** |
| `lares.unlock_tablet` | Unlocks the tablet and puts the daily limit of today back. Refused during bedtime, and while bedtime or the daily limit is not known. |

Each takes the `device_id` of the child and, except stop, lock and unlock,
`nuces`, a whole number of 1 or more. A child, an administrator who is not a
parent, and a call without a user are refused and nothing changes. The tablet
actions need a tablet chosen for the child and Family Link. What happens on a
tablet never changes the account afterwards.

A release books the Nuces only once the tablet shows more time left than before.
It books nothing and says why when:

- the account holds less, or another release for the child is under way;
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
