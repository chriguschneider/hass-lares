# ADR-0005: Tablets through the Family Link integration, as an optional adapter

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Google offers no public API for Family Link. The custom integration
[HAFamilyLink](https://github.com/noiwid/HAFamilyLink) (domain `familylink`)
reads screen time and can add a time bonus to a device. Its bonuses behave in
ways that are not obvious; what was measured is in
[`docs/upstream.md`](../upstream.md).

The first version built on them deleted the running bonus before it created a
longer one. The tablet locked for 10 to 30 seconds each time, in the middle of
whatever the child was doing.

## Decision

**An adapter, `tablets/family_link.py`, behind a small interface**
(`tablets/__init__.py`): time left, add time, stop, lock state, screen time.
Nothing outside the adapter knows the name `familylink`. Without that
integration there is no tablet to choose and everything else works (ADR-0002).
It is not a dependency in the manifest.

**Adding time never interrupts.** More time is a *new* bonus over everything
that is left plus the new minutes. The adapter calls `familylink.reset_bonus`
only to stop a tablet, never on the way to adding time.

**Time first, then the booking.** In this order, for one child at a time:

1. Ask for fresh values. Without a known time left, stop: the new bonus could
   be shorter than the old one.
2. Create the bonus.
3. Wait up to 90 s until *more* time is left than before. "Some time is left"
   proves nothing, because the old bonus still runs.
4. Only now book the Nuces.

A second release for the same child is refused while one is under way. If step 2
or 3 fails, nothing is booked and the parent is told. Google may have created
the bonus all the same; the mistake is then in favour of the child.

**Stop ends all bonuses** of the tablet and does not touch the account
(ADR-0003).

**A release does not depend on bedtime.** A bonus overrides bedtime and may be
given during it.

**No tests on a real tablet without asking the family first.** Tests in the repo
use a fake adapter.

## Not proven yet

**That somebody using the tablet notices nothing when time is added has not been
confirmed.** The values say so (see the amendment for #18), but the screen was off
during that check. It needs somebody watching the screen: release 2 Nuces, a
little later 1 more. Until then nothing may present this as working, and no
existing setup is moved to Lares.

If the check fails, this ADR is amended before any release.

## Consequences

- Time runs by the clock, not by use: 30 minutes released at 17:00 end at 17:30.
  The page shows the end, so that nobody is surprised.
- A release takes as long as Google does, usually 5 to 25 s. The page must show
  that it is under way.
- Another way to control tablets is another adapter and another ADR.

## Amendment 2027-01-01 (#22)

The interface also **locks and unlocks** (`async_set_locked`). The adapter turns
the switch of the tablet off to lock and on to unlock (docs/upstream.md). The
state of that switch is never the lock: it is off too when the time is used up
or at bedtime, so only the attribute `locked` decides. Nothing is sent while it
is unknown or already as wanted, and there is no toggle: the actions
`lares.lock_tablet` and `lares.unlock_tablet` say which state they want. The
answer waits up to 90 s for the tablet to report the new state, otherwise it
says that it is not confirmed. Locking changes neither the account (ADR-0003)
nor a bonus. Decided by: owner (#22).

## Amendment 2027-01-01 (#18)

Checked on a real tablet with its screen off
([measured](../upstream.md#measured-on-a-real-tablet)). Confirmed: the time left
after a second bonus is the one intended, not the sum, and the tablet is never
reported as closed in between.

Wrong in the amendment above: **locking does end the running bonus**, and
**unlocking also lifts the daily limit**. The account stays untouched in both
cases. What Lares does about it is decided in the issue that follows from this.

## Amendment 2027-01-01 (#52)

**Unlock never opens more than the lock had closed.** The adapter asks for
fresh values and reads today's daily limit from the attributes
`daily_limit_enabled` and `daily_limit_minutes` of the time left. If they
cannot be read, it refuses and sends nothing. During bedtime (`bedtime_active`)
it refuses with a reason of its own, because what an unlock does then was not
measured. Otherwise it unlocks as before and, if the limit was on, calls
`familylink.set_daily_limit` with the switch and the same `daily_minutes`,
after the unlock and never before, and waits up to 90 s until the tablet is
unlocked and the limit is on again. If that fails or is not confirmed, it locks
again and tells the parent that the tablet stayed locked; if locking again
fails too, it says that the tablet may be open.

**Lock ends the running time.** Locking works as before; the page says before
the tap, while time runs, that the time left ends and the Nuces stay booked,
and the description of `lares.lock_tablet` says it too. Neither path changes
the account (ADR-0003). Decided by: owner (#18, #52).

## Amendment 2027-01-01 (#55)

**An unlock that is not confirmed still gets its limit.** Google may carry out
an unlock after the 90 s, and the tablet would then stand open without its
daily limit. So once `switch.turn_on` was sent and the limit was on, the
adapter calls `familylink.set_daily_limit` also when the unlock was not
confirmed, and the parent reads that the state is not confirmed. If the call
fails, it locks again as in #52. A refused `switch.turn_on` sends nothing more.
Decided by: owner (#55).

## Amendment 2027-01-01 (#67)

**On a day without a daily limit a running bonus counts as the time left.**
HAFamilyLink 2.11.0 reports the time left as 0 then (read from its code, not
measured on a tablet), so the adapter takes the larger of the time left and the
bonus sensor, and a new bonus is never shorter than the one that runs. With a
daily limit on, including 0, nothing changes. Decided by: owner (#67).

## Amendment 2027-01-01 (#71)

**One thing at a time on a tablet.** Release, stop, lock and unlock take turns
on one lock per tablet, kept for the Home Assistant run; only a second release
for the same child is refused, everything else waits and is then checked
against the tablet, the rules and the balance as they are when its turn comes.
Open pages are told after each of them, also after a failure. An unlock is
refused with `bedtime_unknown` when the tablet has the sensor
`device_next_restriction` and it does not say whether it is bedtime. Decided
by: owner (#71).

## Amendment 2027-01-01 (#68)

**The values measured on a real tablet are enough.** Nobody has to watch the
screen before the first household moves to Lares; "Not proven yet" above no
longer blocks a release or a move. What stays unchecked is what the screen shows
at the moment time is added, and the README says so. The original text stays.
Decided by: owner (#18).

## Amendment 2027-01-02 (ADR-0009, ADR-0010)

A child can have several devices; each of release, stop, lock and unlock acts on one (ADR-0009). The adapter also names a device, lists the devices of the same account with their screen time sensor and reads the apps of one device; the apps of a day are kept (ADR-0010). Decided by: ADR-0009, ADR-0010.

## Amendment 2027-01-02 (#167)

The adapter also names the entities it reads for a device (`entities`), so that an open page follows them, and says whether an entity is its own (`owns`), so that the app times are read within seconds when Family Link loads after Lares. Both only look at the registry and the states; nothing more is asked of Google. Its `apps()` of the account is gone. Decided by: owner (#167).
