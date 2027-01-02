# ADR-0002: Standalone, and nothing about a real family

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Lares keeps an account of Nuces per child (a Nux was what Roman children
played with) and lets parents spend them on tablet time or pocket money. It
touches data about children, and the repo is public. Two things could grow
into it from outside: a tablet service, and a learning app in which children
earn Nuces by finishing tasks.

## Decision

**Standalone.** With nothing but Home Assistant installed, accounts, bookings
and pocket money work in full. Tablet control is an optional adapter
(ADR-0005). The integration makes no network requests of its own and the
manifest has no `requirements`.

**One place where something else may earn Nuces.** Every change of an account
goes through one function of the ledger, and every booking names its source
(ADR-0003). A learning app can later become another source. How it connects
(an action, a webhook, a poll), how it proves who it is and how a booking is
kept from counting twice is decided in an ADR of its own, when there is
something to connect. Until then no code, option or field is added for it.

**Nothing about a real family.** No names of children or parents, no user IDs,
entity lists, calendars, app lists or recorded usage, in no file, issue or
commit message. Examples and tests use Alex, Sam and Mia, and parents called
Robin and Kim. Diagnostics carry counts and settings only: no names, no user
IDs, no entity IDs, no notes, and no bookings.

## Consequences

- A feature that needs another integration must degrade to "not available" and
  leave the rest working; a test without that integration proves it.
- Nobody can learn from the code how the learning app would connect, which is
  honest: it is not decided.

## Amendment 2027-01-02 (ADR-0008)

Lares covers more than accounts and tablets: everything about the children and
their devices. *Standalone* stays as it is and now holds for every source: each
is optional, Lares makes no network requests of its own, and each gets an ADR
before it is built. How a learning app would connect is still not decided.

The IDs of Home Assistant users may reach the page where people are chosen, for
somebody who may set up Lares, and nowhere else. Decided by: owner, ADR-0008.

## Amendment 2027-01-02 (ADR-0010)

Lares keeps the time per app of each child and day, on the Home Assistant it runs on. Names of apps still appear in no file of the repo, no issue, no log and no diagnostics. Decided by: owner, ADR-0010.
