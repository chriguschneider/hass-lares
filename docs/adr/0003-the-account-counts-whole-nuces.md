# ADR-0003: The account counts whole Nuces and every change is a booking

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

An earlier version of this idea, built from templates and scripts, mixed Nuces
and minutes in one balance. That led to half Nuces, to "30 minutes" on offer
with nothing left, and to taps on the running time that changed the account.
It also had no history: nobody could say why a balance was what it was.

## Decision

**Whole Nuces only.** A balance and a booking are integers. Minutes and money
exist only at the moment of spending: a Nux has a value in minutes (default 5)
and in money (default 0.25 in the currency of Home Assistant). Changing a value
applies to later bookings and never touches the balance.

**Every change is a booking.** One function in `ledger.py` changes a balance,
and it always writes a record:

| Field | Meaning |
|---|---|
| `id` | unique, so the same booking is never applied twice |
| `time` | when, in UTC |
| `child` | the ID of the child, not the name |
| `amount` | whole Nuces, positive or negative, never 0 |
| `kind` | `daily`, `given`, `taken`, `tablet`, `pocket_money` |
| `user` | the Home Assistant user who did it, none for `daily` |
| `value` | minutes or money at the time of the booking, for the last two kinds |

**A booking is never edited or deleted by a user.** A mistake is put right by
another booking, which shows too.

**Spent is spent.** The account and the running tablet time do not touch each
other after a booking. Stopping a tablet early gives nothing back, and taking a
Nux away does not shorten what runs. A parent who wants to give something back
gives Nuces.

**The daily Nuces** arrive at local midnight, for every day once, including
days on which Home Assistant was off. The last day credited is stored with the
account and never goes back, so a wrong clock at boot cannot count a day twice.
Nothing expires.

**Below zero only by taking away.** Spending needs the full amount in the
account. Only `taken` may push the balance under 0; the next daily Nuces then
fill the gap first.

**The balance is stored, not summed up** from the history, and both are written
in one go to one `Store`. Bookings older than 400 days are dropped; the balance
is not affected.

`ledger.py` imports the standard library only. Time, storage and users are
handed in.

## Consequences

- The rules can be tested without Home Assistant.
- The page can say for every Nux where it came from and who did it.
- A future use of Nuces is a new `kind`, with a value of its own.

## Amendment 2027-01-02 (ADR-0008)

**The day a child is added counts.** A new account starts with the daily Nuces
of that day, one `daily` booking, instead of with 0; the next ones come at
midnight. Every day is still credited once. A child that is still being set up
step by step has no account until the last step, and the days before are not
made up. Accounts that exist are not touched.

Removing a child deletes its account and bookings. That is the one way a booking
goes before 400 days, and the page asks first. Decided by: owner, ADR-0008.

## Amendment 2027-01-02 (ADR-0010)

Bookings are kept 800 days instead of 400, so that a year and the one before can be shown. The balance of a past day is the balance now minus what was booked after that day. Decided by: ADR-0010.
