Closes #122

## What changed

- **New `usage.py`** (`UsageRecorder`): keeps per child, local date and device the largest minutes per package (one decimal), the newest name per package and the union of always allowed packages of the day, in `Store(hass, 1, "lares.usage")` in the compact shape of the issue (`children → names / days / always`).
  - Devices: for every non-waiting child with a tablet, `usage_devices` of that tablet, without devices that are the tablet of another child (waiting or not). A device shared by two children's accounts that belongs to nobody is kept for both.
  - When: at setup, on state changes of those sensors, every 5 minutes (which re-finds devices and resubscribes).
  - Day: local date of `state.last_reported`, only if it is today and not before 00:05.
  - A known empty list stores the device with `{}` for that day (a known day without apps); it never removes anything.
  - Saving: `async_delay_save(..., 900)` only when no save is pending (flag cleared when the store calls the data function); `async_save` on unload when something is pending.
  - Load: `async_load` raising or a wrong shape → warning with the type only / a fixed sentence, nothing written, recording off; setup always succeeds.
  - Keeps 800 days (a day 800 days old is dropped, 799 kept), drops unused names; at setup drops children neither in `children` nor in `waiting`. `async_remove_entry` removes the store.
- **Adapter** (`tablets/__init__.py`, `tablets/family_link.py`): `usage_devices`, `device_apps` (returns `UsedApp(package, name, minutes)`; name falls back to the package per docs/upstream.md), `always_allowed` (via `_packages`). New `UsedApp` dataclass; docstrings of `App` and `ws_apps` no longer say "never stored".
- `store.LaresStore.usage` holds the recorder; **diagnostics** get `usage: {recording, children_recorded, days_recorded}`.
- Fake adapter, README (what is stored), CHANGELOG (*requires restart*), AGENTS.md structure.

## How it was verified

- `ruff check custom_components tests`, `ruff format --check`: clean.
- `pytest -q`: 565 passed. New `tests/test_usage.py` covers every *Done when* box: other device of the account recorded / another child's tablet not (also a waiting child's); lower value, empty list, `unavailable`, missing attribute change nothing; frozen clock 23:59 / 00:02 / 00:06, a state reported yesterday, both DST changes of 2027 in Europe/Zurich; survive unload+setup, removed child dropped, 800-day cutoff, store removed with the integration; `async_load` raising and five wrong shapes leave storage untouched; a change every minute is written 15 minutes after the first; without Family Link / without tablet nothing stored; diagnostics and Lares log records contain no app name, package, device ID or child ID. Adapter tests added to `tests/test_family_link.py`.
- `npm test` (454 passed) and `npm run check`: green.

## Notes

- The log check in the test filters for `custom_components.lares` loggers: the test harness itself logs the stored data of every store at DEBUG.
- The diagnostics test calls `async_get_config_entry_diagnostics` directly, since a frozen clock outdates the token of `hass_client`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

Agent status: done
