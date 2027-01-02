# Upstream facts

Measured facts about every external system this repo talks to: endpoints,
file formats, units, update cadence, limits, quirks. Agents read this file
before they touch anything that depends on an upstream, and every lookup
table or constant in the code cites a line here, a URL or a fixture.

Write what you **measured**, with the date and how (command, file), not what
a documentation page promises. When the upstream changes, add a dated entry
instead of rewriting history.

## The frontend of Home Assistant

Used by the page (ADR-0006) to write numbers and times as the user set them, and
to tell a lost connection from an error of the server.

- **Read:** 2027-01-01 in the built code of `home-assistant-frontend` 20260930.5
  (the package `hass_frontend` installed with the test requirements), files
  `frontend_latest/app.*.js`, `core.*.js` and the chunk with `formatNumber`.
- **`hass.locale.number_format`** is one of `language`, `system`, `comma_decimal`,
  `decimal_comma`, `quote_decimal`, `space_comma`, `none`. Numbers are formatted
  with `Intl.NumberFormat` and these locales: `comma_decimal` `["en-US", "en"]`,
  `decimal_comma` `["de", "es", "it"]`, `space_comma` `["fr", "sv", "cs"]`,
  `quote_decimal` `["de-CH"]`, `system` `undefined` (the browser), otherwise the
  language. `none` is `"en-US"` with `useGrouping: false`.
- **`hass.locale.time_format`** is one of `language`, `system`, `12`, `24`. `12`
  means AM/PM, `24` not; for `language` and `system` the frontend formats
  `new Date("January 1, 2023 22:00:00")` with `toLocaleString` (the language, or
  `undefined` for `system`) and uses AM/PM when the result contains `10`. Times are
  then written with `hourCycle` `h12` or `h23`.
- **A lost connection** (for example a restart) rejects every command still open
  with `{type: "result", success: false, error: {code: 3, message: "Connection
  lost"}}` (home-assistant-js-websocket, `_handleClose`). A command sent while
  disconnected is rejected with the number `3`. An error of the server rejects with
  its `error` object, `{code, message}`.
- **An error with numbers:** when the server passes a `translation_key` to
  `send_error`, the `error` object also carries `translation_key`,
  `translation_domain` and `translation_placeholders` (read 2027-01-01 in
  `homeassistant/components/websocket_api/messages.py`, `error_message`, Home
  Assistant 2026.10 as installed with the test requirements). The page reads the numbers of a refusal from there.
- **The sidebar opens** when an element fires the event `hass-toggle-menu`
  (bubbling, composed): the app listens for it (`app.*.js`). The page uses its
  own menu button for it, as `ha-menu-button` is not a public interface.
- **Dark or light:** `hass.themes.darkMode` is `true` while the dark theme is
  shown.
- **The panel has no height.** Measured 2027-01-01 in a browser on Home
  Assistant 2026.12.4 (#47): `ha-panel-custom`, which holds the page, is as
  high as its content, so `height: 100%` on the page does nothing and the
  whole document scrolls. At 360 × 700 the bar of the tabs lay at 1152 to
  5543 px; with `height: 100dvh` on the page it lay at 636 to 700 px and only
  the content scrolled. `design.css` (at 8cbc018) does it: with the class
  `page` on the host, `.frame` is the screen height (`100dvh`, else `100vh`)
  minus the safe areas top and bottom (#53, #63).
- **The page of an integration** is `/config/integrations/integration/<domain>`
  (the frontend links to it so, for example for `bluetooth`); the page links
  to it for `lares` and for `familylink`.
- **Symbols:** the frontend ships the paths of Material Design Icons in
  `static/mdi/*.json`, each a map of the name without `mdi:` to the path of a
  24 × 24 drawing. `frontend/symbols.js` copies the ones the page needs;
  `tests/test_page.py` compares them.

### The sidebar of a user

Used by `sidebar.py` to hide the entry for users the page is not for
(ADR-0008, #94). **There is no public interface** for it.

- **Tried:** on Home Assistant 2026.12.4 with a user without administrator
  rights. **Read:** 2027-01-02 in the code of Home Assistant 2026.10.4
  (`homeassistant/components/frontend/storage.py`, as installed with the test
  requirements) and frontend 20260930.5.
- **Where:** the frontend keeps `{panelOrder, hiddenPanels}` per user under the
  key `sidebar` of the user store: `async_user_store(hass, user_id)`, its
  `data`, and `await store.async_set_item(key, value)`, which saves at once and
  tells the subscribers. *Edit sidebar* writes the same list
  (`frontend/set_user_data`). An open browser follows at once; it lasts through
  reload and restart.
- **The browser's own list.** While the server has no `hiddenPanels` for a
  user, the browser uses `sidebarHiddenPanels` from its `localStorage`. A list
  written on the server covers it and would bring that user's hidden pages
  back, so Lares writes only once the browser has sent its list.
- **An empty list `[]` covers it too.** A key Lares created is removed again.
- **The page a user starts with** stays visible whatever the list says.
- **Users:** `user_added`, `user_updated` (also when switched on or off) and
  `user_removed` are fired on the bus with `{"user_id": ...}`
  (`homeassistant/auth/__init__.py`, 2026.10.4).
- **The browser** finds the frontend's connection as
  `document.querySelector('home-assistant').hass` and sends with `callWS`.

## Google Family Link through HAFamilyLink

Used by the tablet adapter (ADR-0005). Google has no public API for this.

- **Measured:** 2026-12-30, HAFamilyLink 2.11.0 on Home Assistant 2026.12, two
  evenings of use with Android tablets, read from the history of the entities
  and the code of the integration.
- **Actions:** `familylink.add_time_bonus` (`entity_id` of the switch of the
  device, `bonus_minutes`), `familylink.reset_bonus`.
- **A bonus runs by the clock**, from its creation, not by use. It overrides
  bedtime.
- **A bonus cannot be changed.** Several run side by side; each ends at its
  creation plus its length. Only the newest is reported.
- **`reset_bonus` deletes every bonus of the day.** When it runs just before a new
  bonus is created, the tablet locks in between, for 10 to 30 s.
- **The check inside `add_time_bonus` accepts any running bonus**, also an older
  one. It does not prove that the new one exists.
- **Cadence and limits:** values are polled about once a minute;
  `homeassistant.update_entity` asks for fresh ones. A change takes 5 to 25 s to
  show. Entities become unavailable for seconds to half a minute several times a
  day. An open page follows the entities of *Which entity carries which value*
  for the devices it shows and gets a new view at most once in 2 s after one
  changed; the view of every minute stays for the time that runs down between
  two polls (#167). That asks Google for nothing more.
- **Not measured:** whether somebody using the tablet notices a second bonus
  (ADR-0005, *Not proven yet*).

### Which entity carries which value

- **Measured:** 2027-01-01, HAFamilyLink 2.11.0 on Home Assistant 2026.12, three
  Android tablets: the entity registry, the live states, and the code of the
  integration (`sensor.py`, `switch.py`, `client/api.py`).
- **Two kinds of device.** The *account* of a child and each *tablet* are devices
  of their own. **Both have switches**: the account has six (`bedtime`,
  `school_time`, `daily_limit`, ...), each with a `translation_key`; a tablet has
  one, **without** a `translation_key`. A switch alone therefore does not make a
  tablet. Every tablet also has the sensor `device_active_bonus`, no account has.
- **Other integrations can add entities to the same device**, so always filter by
  the platform `familylink`.

Entities of a tablet, found by `translation_key`:

| Value | Entity | Format |
|---|---|---|
| Time left | sensor `device_screen_time_remaining` | whole minutes, `min`. The bonus while one runs, else what is left of the daily limit. `unknown` without a daily limit and without a bonus. **Without a daily limit it is 0 while a bonus runs**: 2.11.0 works out `remaining_minutes` only while a limit is on (`client/api.py`). Read from the code, not measured on a tablet; Lares takes the larger of it and the bonus then |
| Bonus left | sensor `device_active_bonus` | whole minutes, `min`, rounded **up**; 0 without a bonus. Counted down from the creation time Google reports. Attribute `bonus_granted_minutes`: the length of the newest bonus |
| Screen time today | sensor `device_daily_screen_time` | minutes with one decimal, `min` |
| Bedtime | sensor `device_next_restriction`, **attributes only** | see below |
| Locked | the switch without `translation_key`, attribute `locked` | `true`, `false` or `null` (not known) |

- **Today's daily limit** is in two attributes of the time left:
  `daily_limit_enabled` (bool) and `daily_limit_minutes` (whole minutes). They
  are reported while the tablet is locked too. Source: measured on the locked
  tablet on 2027-01-01, `daily_limit_enabled` `true` and `daily_limit_minutes`
  the minutes of today (#55). Lares reads them before an unlock (ADR-0005,
  amendment #52).
- **No entity says when the time ends.** The end is the time of the last report of
  `device_active_bonus` (`State.last_reported`) plus its minutes, at most one
  minute late. Without a bonus there is no end by the clock: a daily limit runs by
  use.
- **The state of the switch is not the lock.** It is `off` too when the time is
  used up, during bedtime and during school time. Only `locked` tells. Turning the
  switch off locks the tablet, turning it on unlocks it. Both do more than that,
  see *Measured on a real tablet*.
- **The state of `device_next_restriction` is a sentence in English**, never parse
  it. Its attributes: `bedtime_active` (bool); `bedtime_start` and `bedtime_end`,
  ISO 8601 with offset, of today's window, also after it has passed, missing when
  there is none; `next_scheduled_type` (`bedtime` or `school_time`) and
  `next_scheduled_start`, from tomorrow on. The next bedtime is `bedtime_start`
  while it lies ahead, else `next_scheduled_start` if its type is `bedtime`, else
  unknown.

Entities of the account:

- Sensor `always_allowed_apps`: attribute `apps`, a list of `name` and `package`,
  missing when there is none. These apps count in the screen time too. Lares
  reads it for the kept app times (ADR-0010).
- Sensor `screen_time`: attribute `apps`, a list of `name`, `package`, `minutes`
  (one decimal) and `time`, most used first, over all devices of the child.
  Lares no longer reads it (#167): the apps come per device, see below.
- Both lists may be cut to fit 16 KB; then the attribute `truncated` is `true`.
- The device of the tablet points to the account with `via_device_id`.

### Screen time and apps of one device

- **Read:** 2027-01-02 in the code of HAFamilyLink 2.11.0 (`sensor.py`, `client/api.py`, `coordinator.py`), **not measured** on a device.
- The sensor `device_daily_screen_time` (state class `total_increasing`, `min`) has an attribute `apps` of its own: `name`, `package`, `time`, `minutes` (one decimal), most used first, of this device only. It is `[]` without usage, missing while the device has no data, and cut to fit 15000 bytes, then `truncated` is `true`. It has **no** attribute `date`.
- Screen time and apps are the sessions of the current date in the time zone of Home Assistant. Values of an earlier day are not served as today's.
- `name` is the package name when Google gives no title.
- The attributes are recorded by the recorder, so past days can be read from the history while it keeps states.

### Long-term statistics

- **Read:** 2027-01-02, Home Assistant 2026.10.4 (`components/recorder/statistics.py`, `purge.py`, `components/sensor/recorder.py`) and <https://www.home-assistant.io/integrations/history/>.
- `statistics_during_period(hass, start, end, statistic_ids, period, units, types)` runs in the executor of the recorder; `period` `day`/`month` follow the time zone of Home Assistant; row `start` is a timestamp in seconds. Purging removes short-term statistics, never the hourly ones.
- A `total_increasing` value below 90 % of the one before counts as a new cycle.

### How the actions behave

- **Read:** 2027-01-01 in the code of HAFamilyLink 2.11.0 (`__init__.py`,
  `permissions.py`, `client/api.py`).
- **`reset_bonus` takes the same `entity_id` as `add_time_bonus`** (the switch of the
  tablet) and nothing else is required. Without a bonus it does nothing and raises
  nothing.
- **`bonus_minutes`** is a whole number from 1 to 1440.
- **Both wait** for the first fresh data after a start, and `add_time_bonus`
  returns only after Google's answer was checked for some seconds.
- **A failure can be any exception**, not only `HomeAssistantError`: the handlers
  also let `ValueError` and the errors of their own client (not signed in, session
  expired) through.
- **Who may call them:** a call without a user is trusted. A user who is no
  administrator is refused when the option *Users allowed to control Family Link*
  lists others.

### Measured on a real tablet

- **Measured:** 2027-01-01, HAFamilyLink 2.11.0, one Android tablet with a daily
  limit of 0 minutes, outside bedtime, the screen off all the time. Read from the
  entities, nobody watched the screen.
- **A second bonus replaces the time left, it is not added to it.** With 8 minutes
  left, a new bonus of 13 showed 13. In between the tablet was never reported as
  closed. Each bonus showed after about 10 s.
- **Locking ends the running bonus.** The integration deletes the newest bonus and
  then locks; the time left is 0 and does not come back with the unlock. An older
  bonus is not deleted.
- **A bonus on a locked tablet opens it while it runs**, `locked` is `false` then.
  When it ends, the lock is back.
- **Unlocking opens more than the lock had closed.** The daily limit no longer
  applied afterwards: the switch was `on`, `daily_limit_enabled` of the time left
  `false`, `restriction_reason` `none`, although the tablet had been closed by its
  limit before the lock. No attribute shows that it was an unlock
  (`lock_override_code` is empty).
- **Setting today's limit again puts it back:** `familylink.set_daily_limit` with
  the `entity_id` of the switch and the same `daily_minutes` as before. The tablet
  was closed by its limit again after about 10 s, without a lock.
- **Not measured:** unlocking during bedtime, a limit above 0, and how long the
  effect of an unlock lasts when nothing is set.
