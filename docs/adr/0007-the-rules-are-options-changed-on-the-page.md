# ADR-0007: The rules are options, changed on the page by parents

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

ADR-0003 gives a Nux a value in minutes and in money and says a change applies
to later bookings. ADR-0006 gives the rules a tab of their own. Until #16 both
values were constants, every use was always on, and nothing limited the tablet
time of a day. The Nuces per day of a child were already in its subentry, set
in the config flow.

## Decision

**Where they are kept.** The worth of a Nux (`nux_minutes`, `nux_money`), the
uses (`use_tablet`, `use_pocket_money`) and the most tablet minutes a day
(`tablet_limit`, missing or `None` for no limit) are options of the config
entry (`rules.py`, `const.RULE_OPTIONS`). The Nuces per day stay in the
subentry of each child, so the config flow and the page change the same value.
Defaults are those of ADR-0003: 5 minutes, 0.25, both uses on, no limit.

**Who changes them.** Only the websocket command `lares/rules`, and only for a
parent (ADR-0004); the options flow does not show them. The command checks
every value again: whole minutes from 3 to 1440, money of at least 0.01 in
cents, a limit from 1 to 1440 or none, whole Nuces per day of 0 or more, known
children only.

- **At least 3 minutes** (#16): a release is proven only by *more* time left
  than before within 90 s (ADR-0005), and the time left runs down while Lares
  waits. **At most 1440**: what Family Link takes as bonus minutes
  (docs/upstream.md).

**No reload.** A change of the rules or of Nuces per day only is taken by the
store in place (`LaresStore.async_set_rules`), so an open page keeps its view.
Any other change of the entry reloads it as before.

**What they do.**

- A booking keeps the value it was made with; a release keeps the minutes of
  the moment the parent asked. Balances and bookings are never touched.
- New Nuces per day come with the next midnight: the day credited never goes
  back (ADR-0003).
- A use that is off is refused on the server with `use_off`, for the page and
  the actions. Giving and taking are no uses and stay.
- **The limit is one value for the household, per child and local day**, counted from the `tablet` bookings
  of that day at their own value. A release beyond it is refused with
  `daily_limit` and the minutes and Nuces that are left, before the tablet gets
  anything. Stopping early gives nothing back (ADR-0003).

## Consequences

- Rules survive a restart and a reload, and the diagnostics show them (they
  identify nobody).
- Everybody sees the rules on the page; only parents get fields.
- Another use is another option and another switch on the tab.

## Amendment 2027-01-02 (ADR-0008)

The rules stand in Setup, as rows that work at once, without *Save*; the tab
Rules goes. Setup is for parents, so *Everybody sees the rules on the page* no
longer holds. Where they are kept, the command `lares/rules` with its checks and
what the rules do stay as they are. Decided by: owner, ADR-0008.
