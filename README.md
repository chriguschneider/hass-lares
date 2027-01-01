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

> [!WARNING]
> **Nothing to use yet.** This repo holds the plan and an empty skeleton. There
> is no release, and installing it gives you nothing.

The plan: every child has an account of **Nuces**. (One is a Nux. Roman children
played with them, as with marbles.) Some arrive every day, parents give or take
some, and they are spent on what the family agreed on:

- **Tablet time**, 5 minutes for a Nux, released through Google Family Link
- **Pocket money**, 0.25 for a Nux, which the parents hand over

A page in the sidebar of Home Assistant shows how every child is doing today, what
happened and who did it, and has the rules in one place. Parents can change
things there. Children can look, and Home Assistant itself refuses the rest.

How it is meant to work, and why, is in the [decisions](docs/adr/). What is open
is in the [issues](https://github.com/chriguschneider/hass-lares/issues).

## Installation

For later. There is no release yet.

### HACS (recommended)

1. Click **Open in HACS** above, or in HACS → ⋮ → *Custom repositories* add
   `https://github.com/chriguschneider/hass-lares` as type *Integration*.
2. Download **Lares** and restart Home Assistant.
3. Settings → Devices & services → **Add integration** → *Lares*.

### Manual

Copy `custom_components/lares/` into your Home Assistant
`config/custom_components/` folder and restart.

## Configuration

Comes with the first release: who the parents are, which children there are, and,
if you use it, which tablet belongs to whom.

### Actions for parents

| Action | What it does |
|---|---|
| `lares.give` | Adds Nuces to a child's account. |
| `lares.take` | Takes Nuces away; the balance may go below 0. |
| `lares.pay_out` | Spends Nuces as pocket money at 0.25 per Nux and returns the amount (`nuces`, `money`, `value`, `balance`). Refused if the account holds less. Lares only keeps count; the parents hand over the money. |

Each takes the `device_id` of the child (the device Lares created for them) and
`nuces`, a whole number of 1 or more. Only the parents chosen in the options get
through. A child, an administrator who is not a parent, and a call without a
user (an automation, for instance) are refused and nothing changes. Every call
is a booking with the user who made it.

| Action | What it does |
|---|---|
| `lares.release` | Spends Nuces as time on the child's tablet, 5 minutes for a Nux, and returns `nuces`, `minutes`, `balance`, `time_left` and `ends_at`. |
| `lares.stop_tablet` | Ends all time given on the child's tablet today. The account stays as it is: no Nuces come back. |
| `lares.lock_tablet` | Locks the child's tablet. Nothing happens when it is locked already. |
| `lares.unlock_tablet` | Unlocks the child's tablet. Nothing happens when it is not locked. |

All of them need a tablet chosen for the child and the Family Link integration,
and all are for parents only, like the others. Locking and unlocking change
neither the account nor the time given. They follow the lock Family Link
reports, not whether the tablet is off (it is off too when the time is used up
or at bedtime); while the lock state is not known they change nothing. Each
returns once the tablet reports the new state, or says after 90 seconds that
it is not confirmed. A release first gives the time and
books the Nuces only once the tablet shows more time left than before. It books
nothing and says why when the tablet is locked, when the time left is not
known, when Google refuses (for whatever reason), or when no more time shows
within 90 seconds (the time may still arrive then; the
mistake is in favour of the child). While a release for a child is under way, a
second one for the same child is refused.

> [!IMPORTANT]
> **Not confirmed on a real tablet yet.** Lares adds time as a new bonus on top
> of the one that runs, so that the tablet is not interrupted. That this really
> leaves a tablet in use alone, and that the time left afterwards is the one
> intended, has not been checked on a real device
> ([ADR-0005](docs/adr/0005-tablets-through-family-link.md), *Not proven
> yet*). Do not rely on it yet.

What to know already: the view of a child is tidy, not secret. Whoever can sign in
to your Home Assistant can read the state of every sensor.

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
