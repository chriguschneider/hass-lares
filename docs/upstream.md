# Upstream facts

Measured facts about every external system this repo talks to: endpoints,
file formats, units, update cadence, limits, quirks. Agents read this file
before they touch anything that depends on an upstream, and every lookup
table or constant in the code cites a line here, a URL or a fixture.

Write what you **measured**, with the date and how (command, file), not what
a documentation page promises. When the upstream changes, add a dated entry
instead of rewriting history.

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
  day.
- **Not measured:** whether a tablet in use notices a second bonus at all, and
  what is reported as time left then (ADR-0005, *Not proven yet*).
