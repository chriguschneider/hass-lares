"""The ledger of ADR-0003, without Home Assistant."""

from __future__ import annotations

import ast
import json
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from custom_components.lares.ledger import (
    KIND_DAILY,
    KIND_GIVEN,
    KIND_POCKET_MONEY,
    KIND_TABLET,
    KIND_TAKEN,
    Ledger,
    LedgerError,
    NotEnoughNuces,
    UnknownChild,
)

LEDGER_PY = Path(__file__).parent.parent / "custom_components" / "lares" / "ledger.py"
ZURICH = ZoneInfo("Europe/Zurich")
NOW = datetime(2027, 1, 10, 12, 0, tzinfo=UTC)


@pytest.fixture
def ledger() -> Ledger:
    ledger = Ledger()
    ledger.add_account("alex", date(2027, 1, 10))
    ledger.add_account("sam", date(2027, 1, 10))
    return ledger


def give(ledger: Ledger, child: str, amount: int, **kw):
    return ledger.book(child, amount, KIND_GIVEN, now=NOW, user="robin", **kw)


# -- whole Nuces ------------------------------------------------------------


def test_new_account_is_zero(ledger):
    assert ledger.balance("alex") == 0


@pytest.mark.parametrize("amount", [True, False, 1.0, 0.5, "1", None, 0])
def test_amount_must_be_whole_and_not_zero(ledger, amount):
    with pytest.raises(LedgerError):
        give(ledger, "alex", amount)
    assert ledger.balance("alex") == 0
    assert ledger.bookings == []


def test_booking_records_who_and_when(ledger):
    booking = give(ledger, "alex", 3)
    assert ledger.balance("alex") == 3
    assert isinstance(ledger.balance("alex"), int)
    assert booking["child"] == "alex"
    assert booking["amount"] == 3
    assert booking["kind"] == KIND_GIVEN
    assert booking["user"] == "robin"
    assert booking["value"] is None
    assert booking["time"] == "2027-01-10T12:00:00+00:00"
    assert booking["id"]
    assert ledger.bookings == [booking]


def test_time_is_stored_in_utc(ledger):
    local = datetime(2027, 1, 10, 13, 0, tzinfo=ZURICH)
    booking = ledger.book("alex", 1, KIND_GIVEN, now=local, user="kim")
    assert booking["time"] == "2027-01-10T12:00:00+00:00"


def test_naive_time_is_refused(ledger):
    with pytest.raises(LedgerError):
        ledger.book("alex", 1, KIND_GIVEN, now=datetime(2027, 1, 10), user="kim")


def test_unknown_child_is_refused(ledger):
    with pytest.raises(UnknownChild):
        ledger.book("mia", 1, KIND_GIVEN, now=NOW, user="kim")


def test_unknown_kind_is_refused(ledger):
    with pytest.raises(LedgerError):
        ledger.book("alex", 1, "found", now=NOW, user="kim")


@pytest.mark.parametrize(
    ("kind", "amount"),
    [
        (KIND_GIVEN, -1),
        (KIND_DAILY, -1),
        (KIND_TAKEN, 1),
        (KIND_TABLET, 1),
        (KIND_POCKET_MONEY, 1),
    ],
)
def test_sign_follows_kind(ledger, kind, amount):
    give(ledger, "alex", 5)
    value = 5 if kind in (KIND_TABLET, KIND_POCKET_MONEY) else None
    user = None if kind == KIND_DAILY else "robin"
    with pytest.raises(LedgerError):
        ledger.book("alex", amount, kind, now=NOW, user=user, value=value)
    assert ledger.balance("alex") == 5


def test_user_is_required_except_for_daily(ledger):
    with pytest.raises(LedgerError):
        ledger.book("alex", 1, KIND_GIVEN, now=NOW)
    with pytest.raises(LedgerError):
        ledger.book("alex", 1, KIND_DAILY, now=NOW, user="robin")


def test_value_only_for_spending(ledger):
    give(ledger, "alex", 5)
    with pytest.raises(LedgerError):
        give(ledger, "alex", 1, value=5)
    with pytest.raises(LedgerError):
        ledger.book("alex", -1, KIND_TABLET, now=NOW, user="robin")
    with pytest.raises(LedgerError):
        ledger.book("alex", -1, KIND_TABLET, now=NOW, user="robin", value=True)
    booking = ledger.book(
        "alex", -2, KIND_POCKET_MONEY, now=NOW, user="kim", value=0.25
    )
    assert booking["value"] == 0.25
    assert ledger.balance("alex") == 3


# -- spending and taking away -----------------------------------------------


@pytest.mark.parametrize("kind", [KIND_TABLET, KIND_POCKET_MONEY])
def test_spending_more_than_there_changes_nothing(ledger, kind):
    give(ledger, "alex", 2)
    before = ledger.to_dict()
    with pytest.raises(NotEnoughNuces):
        ledger.book("alex", -3, kind, now=NOW, user="robin", value=5)
    assert ledger.to_dict() == before


def test_spending_everything_is_allowed(ledger):
    give(ledger, "alex", 2)
    ledger.book("alex", -2, KIND_TABLET, now=NOW, user="robin", value=5)
    assert ledger.balance("alex") == 0


def test_taken_may_go_below_zero_and_daily_fills_the_gap(ledger):
    give(ledger, "alex", 1)
    ledger.book("alex", -4, KIND_TAKEN, now=NOW, user="kim")
    assert ledger.balance("alex") == -3
    with pytest.raises(NotEnoughNuces):
        ledger.book("alex", -1, KIND_TABLET, now=NOW, user="kim", value=5)

    ledger.credit_daily("alex", 2, now=NOW + timedelta(days=1), tz=ZURICH)
    assert ledger.balance("alex") == -1
    ledger.credit_daily("alex", 2, now=NOW + timedelta(days=2), tz=ZURICH)
    assert ledger.balance("alex") == 1


# -- the same booking twice -------------------------------------------------


def test_same_booking_id_counts_once(ledger):
    first = give(ledger, "alex", 3, booking_id="b-1")
    assert first is not None
    assert give(ledger, "alex", 3, booking_id="b-1") is None
    assert ledger.balance("alex") == 3
    assert len(ledger.bookings) == 1


def test_booking_id_is_unique_across_children(ledger):
    give(ledger, "alex", 3, booking_id="b-1")
    assert give(ledger, "sam", 3, booking_id="b-1") is None
    assert ledger.balance("sam") == 0


def test_generated_ids_differ(ledger):
    a = give(ledger, "alex", 1)
    b = give(ledger, "alex", 1)
    assert a["id"] != b["id"]
    assert ledger.balance("alex") == 2


# -- daily Nuces ------------------------------------------------------------


def local(y, m, d, hh=0, mm=0):
    return datetime(y, m, d, hh, mm, tzinfo=ZURICH)


def test_daily_nothing_on_the_day_the_account_opens(ledger):
    assert (
        ledger.credit_daily("alex", 3, now=local(2027, 1, 10, 23, 59), tz=ZURICH) == []
    )
    assert ledger.balance("alex") == 0


def test_daily_once_per_day(ledger):
    booked = ledger.credit_daily("alex", 3, now=local(2027, 1, 11, 0, 0), tz=ZURICH)
    assert [b["kind"] for b in booked] == [KIND_DAILY]
    assert booked[0]["user"] is None
    assert booked[0]["value"] is None
    for hour in (1, 8, 23):
        assert (
            ledger.credit_daily("alex", 3, now=local(2027, 1, 11, hour), tz=ZURICH)
            == []
        )
    assert ledger.balance("alex") == 3


def test_daily_at_local_midnight(ledger):
    # 23:30 UTC on the 10th is already the 11th in Zurich.
    now = datetime(2027, 1, 10, 23, 30, tzinfo=UTC)
    booked = ledger.credit_daily("alex", 3, now=now, tz=ZURICH)
    assert len(booked) == 1
    assert booked[0]["time"] == "2027-01-10T23:00:00+00:00"


def test_daily_caught_up_after_days_off(ledger):
    booked = ledger.credit_daily("alex", 2, now=local(2027, 1, 15, 9), tz=ZURICH)
    assert len(booked) == 5
    assert ledger.balance("alex") == 10
    assert ledger.accounts["alex"].last_daily == date(2027, 1, 15)
    days = [datetime.fromisoformat(b["time"]).astimezone(ZURICH) for b in booked]
    assert [d.date() for d in days] == [date(2027, 1, n) for n in range(11, 16)]
    assert all(d.hour == 0 for d in days)


def test_daily_never_twice_when_the_clock_goes_back(ledger):
    ledger.credit_daily("alex", 2, now=local(2027, 1, 15, 9), tz=ZURICH)
    # A wrong clock at boot, days behind, then right again.
    assert ledger.credit_daily("alex", 2, now=local(2027, 1, 12, 9), tz=ZURICH) == []
    assert ledger.accounts["alex"].last_daily == date(2027, 1, 15)
    assert ledger.credit_daily("alex", 2, now=local(2027, 1, 15, 10), tz=ZURICH) == []
    assert ledger.balance("alex") == 10


def test_daily_accounts_are_independent(ledger):
    ledger.credit_daily("alex", 2, now=local(2027, 1, 12), tz=ZURICH)
    assert ledger.balance("alex") == 4
    assert ledger.balance("sam") == 0


def test_daily_zero_books_nothing_but_moves_on(ledger):
    assert ledger.credit_daily("alex", 0, now=local(2027, 1, 12), tz=ZURICH) == []
    assert ledger.accounts["alex"].last_daily == date(2027, 1, 12)
    assert ledger.bookings == []


@pytest.mark.parametrize("amount", [-1, True, 1.5])
def test_daily_amount_must_be_whole(ledger, amount):
    with pytest.raises(LedgerError):
        ledger.credit_daily("alex", amount, now=local(2027, 1, 12), tz=ZURICH)


@pytest.mark.parametrize(
    ("opened", "change", "offset_before", "offset_after"),
    [
        # Spring forward: 2027-03-28 02:00 -> 03:00, the day has 23 hours.
        (date(2027, 3, 27), date(2027, 3, 28), 1, 2),
        # Fall back: 2027-10-31 03:00 -> 02:00, the day has 25 hours.
        (date(2027, 10, 30), date(2027, 10, 31), 2, 1),
    ],
)
def test_daily_right_on_both_days_of_the_clock_change(
    opened, change, offset_before, offset_after
):
    ledger = Ledger()
    ledger.add_account("mia", opened)
    next_day = change + timedelta(days=1)

    # Just before midnight: nothing yet.
    before = datetime.combine(opened, datetime.min.time(), tzinfo=ZURICH)
    before += timedelta(hours=23, minutes=59)
    assert ledger.credit_daily("mia", 1, now=before, tz=ZURICH) == []

    # Midnight of the change day, and every hour of that day: once.
    start = datetime.combine(change, datetime.min.time(), tzinfo=ZURICH)
    booked = ledger.credit_daily("mia", 1, now=start, tz=ZURICH)
    assert len(booked) == 1
    assert (
        booked[0]["time"]
        == (
            datetime.combine(change, datetime.min.time())
            - timedelta(hours=offset_before)
        )
        .replace(tzinfo=UTC)
        .isoformat()
    )
    hours = 23 if offset_after > offset_before else 25
    for h in range(1, hours):
        moment = (start.astimezone(UTC) + timedelta(hours=h)).astimezone(ZURICH)
        assert moment.date() == change
        assert ledger.credit_daily("mia", 1, now=moment, tz=ZURICH) == []

    # The day after the change: once more, at its own local midnight.
    end = datetime.combine(next_day, datetime.min.time(), tzinfo=ZURICH)
    assert (end.astimezone(UTC) - start.astimezone(UTC)) == timedelta(hours=hours)
    booked = ledger.credit_daily("mia", 1, now=end, tz=ZURICH)
    assert len(booked) == 1
    assert (
        booked[0]["time"]
        == (
            datetime.combine(next_day, datetime.min.time())
            - timedelta(hours=offset_after)
        )
        .replace(tzinfo=UTC)
        .isoformat()
    )
    assert ledger.balance("mia") == 2


def test_daily_caught_up_across_the_clock_change():
    ledger = Ledger()
    ledger.add_account("mia", date(2027, 3, 26))
    booked = ledger.credit_daily("mia", 1, now=local(2027, 3, 30, 7), tz=ZURICH)
    days = [datetime.fromisoformat(b["time"]).astimezone(ZURICH) for b in booked]
    assert [d.date() for d in days] == [date(2027, 3, n) for n in range(27, 31)]
    assert all(d.hour == 0 for d in days)


# -- history ----------------------------------------------------------------


def test_old_bookings_are_dropped_balance_stays(ledger):
    old = NOW - timedelta(days=801)
    ledger.book("alex", 5, KIND_GIVEN, now=old, user="robin")
    kept = NOW - timedelta(days=799)
    ledger.book("alex", 2, KIND_GIVEN, now=kept, user="robin")
    kept_edge = NOW - timedelta(days=800)
    ledger.book("alex", 1, KIND_GIVEN, now=kept_edge, user="robin")
    assert ledger.balance("alex") == 8
    assert len(ledger.bookings) == 3

    give(ledger, "alex", 1)
    assert ledger.balance("alex") == 9
    assert [b["amount"] for b in ledger.bookings] == [2, 1, 1]


def test_prune_alone_keeps_balance(ledger):
    give(ledger, "alex", 4)
    ledger.prune(NOW + timedelta(days=801))
    assert ledger.bookings == []
    assert ledger.balance("alex") == 4


# -- plain dictionaries -----------------------------------------------------


def test_save_and_load_gives_the_same_ledger(ledger):
    give(ledger, "alex", 5, booking_id="b-1")
    ledger.book("alex", -2, KIND_TABLET, now=NOW, user="kim", value=5)
    ledger.book("alex", -1, KIND_POCKET_MONEY, now=NOW, user="kim", value=0.25)
    ledger.book("sam", -1, KIND_TAKEN, now=NOW, user="robin")
    ledger.credit_daily("sam", 2, now=local(2027, 1, 12), tz=ZURICH)

    data = ledger.to_dict()
    # What the store writes is JSON; go through it to be sure.
    loaded = Ledger.from_dict(json.loads(json.dumps(data)))
    assert loaded.to_dict() == data
    assert loaded.balance("alex") == 2
    assert loaded.balance("sam") == 3
    assert loaded.accounts["sam"].last_daily == date(2027, 1, 12)

    # IDs and the last daily day survive the round trip.
    assert give(loaded, "alex", 5, booking_id="b-1") is None
    assert loaded.credit_daily("sam", 2, now=local(2027, 1, 12, 20), tz=ZURICH) == []


def test_saved_dict_does_not_share_state(ledger):
    give(ledger, "alex", 1)
    data = ledger.to_dict()
    data["bookings"][0]["amount"] = 99
    assert ledger.bookings[0]["amount"] == 1


@pytest.mark.parametrize(
    "data",
    [
        None,
        {},
        {"version": 2, "accounts": {}, "bookings": []},
        {"version": 1, "bookings": []},
        {
            "version": 1,
            "accounts": {"alex": {"balance": 1.5, "last_daily": "2027-01-01"}},
            "bookings": [],
        },
        {
            "version": 1,
            "accounts": {"alex": {"balance": 1, "last_daily": "yesterday"}},
            "bookings": [],
        },
        {"version": 1, "accounts": {}, "bookings": [{"id": "x"}]},
    ],
)
def test_broken_data_is_refused(data):
    with pytest.raises(LedgerError):
        Ledger.from_dict(data)


def test_add_account_twice_is_refused(ledger):
    with pytest.raises(LedgerError):
        ledger.add_account("alex", date(2027, 1, 10))


def test_remove_account_takes_its_bookings(ledger):
    first = give(ledger, "alex", 3, booking_id="a1")
    give(ledger, "sam", 2, booking_id="s1")

    ledger.remove_account("alex")

    assert set(ledger.accounts) == {"sam"}
    assert [b["id"] for b in ledger.bookings] == ["s1"]
    with pytest.raises(UnknownChild):
        ledger.balance("alex")
    # The ID is free again; a new account with the same ID starts clean.
    ledger.add_account("alex", date(2027, 1, 10))
    assert give(ledger, "alex", 3, booking_id="a1") == first
    assert ledger.balance("alex") == 3


def test_remove_unknown_account_is_refused(ledger):
    with pytest.raises(UnknownChild):
        ledger.remove_account("mia")


# -- standard library only --------------------------------------------------


def test_ledger_imports_the_standard_library_only():
    tree = ast.parse(LEDGER_PY.read_text(encoding="utf-8"))
    modules = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            modules.update(alias.name.split(".")[0] for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            assert node.level == 0, "no relative imports in ledger.py"
            modules.add(node.module.split(".")[0])
    assert modules
    assert modules <= set(sys.stdlib_module_names), modules - set(
        sys.stdlib_module_names
    )
