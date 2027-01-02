"""Accounts of whole Nuces and the bookings that change them (ADR-0003).

Standard library only: time, storage and users are handed in, so the rules
can be tested without Home Assistant. ``Ledger.book`` is the one place where
a balance changes, and it always writes a booking.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from typing import Any

KIND_DAILY = "daily"
KIND_GIVEN = "given"
KIND_TAKEN = "taken"
KIND_TABLET = "tablet"
KIND_POCKET_MONEY = "pocket_money"

KINDS_IN = frozenset({KIND_DAILY, KIND_GIVEN})
KINDS_OUT = frozenset({KIND_TAKEN, KIND_TABLET, KIND_POCKET_MONEY})
# Spending needs the full amount; only taking away may go below 0.
KINDS_SPEND = frozenset({KIND_TABLET, KIND_POCKET_MONEY})
KINDS = KINDS_IN | KINDS_OUT

# A year and the one before can be shown (ADR-0010).
KEEP_BOOKINGS = timedelta(days=800)
STORAGE_VERSION = 1


class LedgerError(ValueError):
    """A booking or a stored ledger breaks a rule of ADR-0003."""


class NotEnoughNuces(LedgerError):
    """Spending more than the account holds."""


class UnknownChild(LedgerError):
    """No account for this child."""


def _whole(value: Any, name: str) -> int:
    # bool is an int subclass; True must not count as one Nux.
    if isinstance(value, bool) or not isinstance(value, int):
        raise LedgerError(f"{name} must be a whole number, got {value!r}")
    return value


def _utc(now: datetime) -> datetime:
    if not isinstance(now, datetime) or now.tzinfo is None:
        raise LedgerError("time must be a datetime with a time zone")
    return now.astimezone(UTC)


@dataclass
class Account:
    """The balance of one child and the last day its daily Nuces came in."""

    balance: int
    last_daily: date


class Ledger:
    """Accounts per child, and the bookings of the last 800 days."""

    def __init__(self) -> None:
        self.accounts: dict[str, Account] = {}
        self.bookings: list[dict[str, Any]] = []
        self._ids: set[str] = set()

    # -- accounts ---------------------------------------------------------

    def add_account(self, child: str, today: date) -> Account:
        """Open an account at 0; the first daily Nuces come the next midnight."""
        if not isinstance(child, str) or not child:
            raise LedgerError("child must be a non-empty ID")
        if child in self.accounts:
            raise LedgerError("account exists already")
        if not isinstance(today, date) or isinstance(today, datetime):
            raise LedgerError("today must be a date")
        account = Account(balance=0, last_daily=today)
        self.accounts[child] = account
        return account

    def remove_account(self, child: str) -> None:
        """Close the account of a child who was removed, with its bookings.

        Not a correction: a child that is gone has no account left to put
        right, and its bookings would only keep data about it around.
        """
        self._account(child)
        del self.accounts[child]
        self.bookings = [b for b in self.bookings if b["child"] != child]
        self._ids = {b["id"] for b in self.bookings}

    def balance(self, child: str) -> int:
        return self._account(child).balance

    def _account(self, child: str) -> Account:
        try:
            return self.accounts[child]
        except KeyError:
            raise UnknownChild(child) from None

    # -- the one function that changes a balance --------------------------

    def book(
        self,
        child: str,
        amount: int,
        kind: str,
        *,
        now: datetime,
        user: str | None = None,
        value: float | None = None,
        booking_id: str | None = None,
    ) -> dict[str, Any] | None:
        """Change a balance and record it.

        Returns the booking, or ``None`` when a booking with this ID was
        applied already. Raises ``LedgerError`` and changes nothing when a
        rule is broken.
        """
        account = self._account(child)
        amount = _whole(amount, "amount")
        if amount == 0:
            raise LedgerError("amount must not be 0")
        if kind not in KINDS:
            raise LedgerError(f"unknown kind {kind!r}")
        if kind in KINDS_IN and amount < 0:
            raise LedgerError(f"{kind} adds Nuces, amount must be positive")
        if kind in KINDS_OUT and amount > 0:
            raise LedgerError(f"{kind} removes Nuces, amount must be negative")
        if kind == KIND_DAILY:
            if user is not None:
                raise LedgerError("daily Nuces have no user")
        elif not isinstance(user, str) or not user:
            raise LedgerError(f"{kind} needs the user who did it")
        if kind in KINDS_SPEND:
            if (
                isinstance(value, bool)
                or not isinstance(value, int | float)
                or value <= 0
            ):
                raise LedgerError(f"{kind} needs a positive value")
        elif value is not None:
            raise LedgerError(f"{kind} has no value")
        when = _utc(now)
        if booking_id is None:
            booking_id = uuid.uuid4().hex
        elif not isinstance(booking_id, str) or not booking_id:
            raise LedgerError("booking_id must be a non-empty string")

        if booking_id in self._ids:
            return None
        if kind in KINDS_SPEND and account.balance + amount < 0:
            raise NotEnoughNuces(
                f"{-amount} needed, {max(account.balance, 0)} in the account"
            )

        booking = {
            "id": booking_id,
            "time": when.isoformat(),
            "child": child,
            "amount": amount,
            "kind": kind,
            "user": user,
            "value": value,
        }
        account.balance += amount
        self.bookings.append(booking)
        self._ids.add(booking_id)
        self.prune(when)
        return booking

    # -- daily Nuces ------------------------------------------------------

    def credit_daily(
        self, child: str, amount: int, *, now: datetime, tz: tzinfo
    ) -> list[dict[str, Any]]:
        """Book the daily Nuces for every local midnight since the last one.

        Counted in local calendar days, so a day of 23 or 25 hours is still
        one day. ``last_daily`` never goes back: a clock that is behind
        credits nothing, and the same day is never credited twice.
        """
        account = self._account(child)
        amount = _whole(amount, "amount")
        if amount < 0:
            raise LedgerError("daily Nuces must not be negative")
        _utc(now)
        today = now.astimezone(tz).date()
        booked: list[dict[str, Any]] = []
        day = account.last_daily
        while day < today:
            day += timedelta(days=1)
            if amount:
                midnight = datetime.combine(day, time(0), tzinfo=tz)
                booking = self.book(
                    child,
                    amount,
                    KIND_DAILY,
                    now=midnight,
                    booking_id=f"daily:{child}:{day.isoformat()}",
                )
                if booking is not None:
                    booked.append(booking)
            account.last_daily = day
        self.prune(now)
        return booked

    # -- history ----------------------------------------------------------

    def tablet_minutes(self, child: str, day: date, tz: tzinfo) -> int | float:
        """The tablet minutes released for a child on a local day.

        Summed from the bookings, each with the minutes a Nux was worth when
        it was made, so a changed value does not change what was released.
        """
        self._account(child)
        return sum(
            -b["amount"] * (b["value"] or 0)
            for b in self.bookings
            if b["child"] == child
            and b["kind"] == KIND_TABLET
            and datetime.fromisoformat(b["time"]).astimezone(tz).date() == day
        )

    def prune(self, now: datetime) -> None:
        """Drop bookings older than 800 days; balances stay as they are."""
        cutoff = _utc(now) - KEEP_BOOKINGS
        kept = [b for b in self.bookings if datetime.fromisoformat(b["time"]) >= cutoff]
        if len(kept) != len(self.bookings):
            self.bookings = kept
            self._ids = {b["id"] for b in kept}

    # -- plain dictionaries for the store ---------------------------------

    def to_dict(self) -> dict[str, Any]:
        return {
            "version": STORAGE_VERSION,
            "accounts": {
                child: {
                    "balance": account.balance,
                    "last_daily": account.last_daily.isoformat(),
                }
                for child, account in self.accounts.items()
            },
            "bookings": [dict(b) for b in self.bookings],
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Ledger:
        if not isinstance(data, dict) or data.get("version") != STORAGE_VERSION:
            raise LedgerError("unknown ledger format")
        ledger = cls()
        try:
            for child, raw in data["accounts"].items():
                ledger.accounts[child] = Account(
                    balance=_whole(raw["balance"], "balance"),
                    last_daily=date.fromisoformat(raw["last_daily"]),
                )
            for raw in data["bookings"]:
                booking = {
                    key: raw[key]
                    for key in (
                        "id",
                        "time",
                        "child",
                        "amount",
                        "kind",
                        "user",
                        "value",
                    )
                }
                _whole(booking["amount"], "amount")
                _utc(datetime.fromisoformat(booking["time"]))
                if booking["kind"] not in KINDS:
                    raise LedgerError(f"unknown kind {booking['kind']!r}")
                ledger.bookings.append(booking)
                ledger._ids.add(booking["id"])
        except (KeyError, TypeError, AttributeError) as err:
            raise LedgerError(f"broken ledger: {err!r}") from err
        except ValueError as err:
            if isinstance(err, LedgerError):
                raise
            raise LedgerError(f"broken ledger: {err}") from err
        return ledger
