# AGENTS.md

Conventions for AI-assisted contributions to this repo (Claude Code,
Cursor, Codex, Aider, or any other assistant). Read this first if you are
an AI assistant working on a branch, or a human driving one.

---

## Shared Skeleton

These conventions apply across all of chriguschneider's repos and come from
[`repo-standard`](https://github.com/chriguschneider/repo-standard). Repo-specific sections follow below.

### Commit attribution

Commits made with AI assistance carry a `Co-Authored-By:` trailer that
names the tool and model honestly, e.g.:

```
Co-Authored-By: Claude <noreply@anthropic.com>
Co-Authored-By: Codex <noreply@openai.com>
```

The exact string is not load-bearing; what matters is that git history
reflects what did the typing.

### Language

English only in code, comments, commit messages, and these repo docs.
Non-English is fine in chat, but never gets persisted to a file or a
commit.

### Comment discipline

Inline comments earn their place by explaining the *why* (a hidden
constraint, a subtle invariant, a workaround), not by restating the
code. The PR description is the place for context that does not survive
the diff.

### Model selection

Route the model to the difficulty, not the other way round:

- **Haiku** — trivial mechanical: typos, docs, a config default, a bumped
  constant, value validation.
- **Sonnet** — the default: normal bug fixes, tests, CI, well-scoped
  features.
- **Opus** — architectural surface: lifecycle/teardown, concurrency,
  hardening, ambiguous root-cause hunting, anything ADR-worthy.

### Parallel work

- **Branch naming**: `<tool-or-initials>/<issue>-<slug>`, e.g.
  `claude/4-config-flow`.
- **Issue claiming**: `gh issue edit <N> --add-assignee @me` before
  starting, so parallel contributors (and the autopilot) see it is taken.
- **Worktrees**: parallelize along module boundaries, one worktree each:
  `git worktree add ../hass-lares-<issue> <branch>`. One file, one lane.

### Draft PRs

CI runs on every push. If you iterate with several pushes, open the PR as
a **draft** until you expect CI to pass, then mark ready. Direct push to
`master` is not the flow; open a PR.

### Changelog entries

Every PR that changes user-visible behavior adds an entry to
`CHANGELOG.md` under `## [Unreleased]` in the right subsection
(Added/Changed/Deprecated/Removed/Fixed/Security, per
[Keep a Changelog](https://keepachangelog.com/en/1.0.0/)).

**Exemption:** a fix for a feature that never appeared in a released
version needs no entry — it has no user-visible before-state.

Write entries for users: would they click *Update* because of this line?
HACS and release pages show the section as is. Internal work (refactors,
CI, tests) goes in a short *Under the hood* list at the end of the section,
or nowhere.

The release commit (`chore(release): vX.Y.Z`) renames `## [Unreleased]`
to `## [vX.Y.Z] — YYYY-MM-DD`; the release workflow extracts that section
verbatim as the GitHub release notes.

### Generated files and data

- A committed build output (bundle, generated table, PDF) has a CI check
  that it matches its sources, and is regenerated in the same commit as
  the source change. On a rebase conflict, regenerate; never hand-merge it.
- Test fixtures are trimmed real files (keep the real header, encoding and
  a handful of rows), never hand-written. `tests/README.md` says where each
  one was cut from.
- Domain data (lookup tables, codes, thresholds) cites its source:
  `docs/upstream.md`, a URL or a fixture. Nothing is invented.

### Architectural decisions

If a change adds an upstream endpoint or dependency, adds a platform or a
public option, adds a quality gate, or deviates from an existing ADR, it
needs an ADR. Triggers and the template are in
[`docs/adr/README.md`](docs/adr/README.md). Land the ADR with the code.

Claude Code users get automatic prompts via the repo-local skills in
`.claude/skills/`:

- **`commit-guardian`** — before any `git commit`, checks the staged diff
  against accepted ADRs and these conventions. Non-blocking.
- **`documentation-guardian`** — proposes an ADR when an architectural
  change happens and flags changes that contradict an existing decision.

### Automation

Opt-in, draft-PR-only (see [`docs/agent-automation.md`](docs/agent-automation.md)):
add the **`agent:go`** label to hand an issue to Claude, or write
**@claude** in a comment (owner/collaborators only). The model comes from
the issue's labels via `.github/scripts/pick-model.sh`. Unattended runs
use a tool allowlist, cannot write to `.github/` or `.claude/` (path guard
hook), and only act on issue text from people with write access.

---

## Repo-Specific: Lares

### What this is

Nuces for the family: an account per child that parents fill and that is spent on tablet time or pocket money, with a page of its own in the Home Assistant sidebar.

A Nux is worth 5 minutes of tablet or some pocket money, both adjustable.
Children get some every day, parents give, take and spend them. Every change is
recorded with who made it. In stages it becomes the place for everything about
the children and their devices (ADR-0008); each new source needs an ADR first.

It is deliberately **not** a parental control of its own (tablets are controlled
by Google Family Link through another integration, and only if that is there),
**not** a task or learning app, and **not** a bank: pocket money is handed over by
the parents, Lares only keeps count. Sibling repo and model for the page:
[hass-bright-side](https://github.com/chriguschneider/hass-bright-side).

### Repo structure

```
custom_components/lares/
├── __init__.py          # entry setup/unload
├── ledger.py            # accounts and bookings, standard library only (ADR-0003)
├── store.py             # keeps the ledger on disk, daily Nuces at midnight
├── usage.py             # keeps app times per child, device and day (ADR-0010)
├── access.py            # who is a parent, who sees what (ADR-0004)
├── actions.py           # actions for parents
├── services.yaml        # fields of the actions
├── rules.py             # what a Nux is worth, the uses, the daily limit
├── page.py              # the page in the sidebar and its commands (ADR-0006)
├── sidebar.py           # the entry only for parents and children (ADR-0008)
├── setup_commands.py    # the commands of Setup: parents, children (ADR-0008)
├── tablets/             # interface, and family_link.py behind it (ADR-0005)
├── config_flow.py       # parents, children, options
├── sensor.py            # balance per child, read only
├── diagnostics.py       # counts and settings, no names
├── const.py             # DOMAIN, VERSION, constants
├── frontend/
│   ├── lares-page.js    # the page: plain ES modules, no build step
│   ├── page-today.js, page-setup.js, page-statistics.js, statistics-bookings.js
│   ├── setup-parents.js, setup-child.js, setup-rules.js, blocks.js
│   ├── setup-steps.js, setup-humour.js, first-time.js, quips.js
│   ├── nut.js           # the hazelnut and its data URL, the only fixed colours
│   ├── lares-icons.js   # icon set of the sidebar entry, sends the hidden pages
│   ├── design.js        # design.css of the family, unchanged
│   ├── style.js, symbols.js, texts.js
│   └── icon.svg
├── brand/               # icon.png, icon@2x.png
├── strings.json / translations/
└── manifest.json
tests/                   # pytest (+ HA harness) and vitest (*.test.js)
└── README.md
package.json             # frontend tests only (vitest), nothing is shipped
docs/adr/                # decisions
```

### Non-negotiables from the ADRs

Stop and ask rather than break one of these.

- **Only parents change something, and the server checks it.** Every command and
  action that changes anything checks the user first, and no entity can change
  anything. Hiding a button is not a check (ADR-0004).
- **Whole Nuces only, and every change is a booking** with who and when, through
  the one function in `ledger.py`. Bookings are never edited or deleted
  (ADR-0003).
- **What happens on a tablet never changes the account afterwards.** No refund on
  stop, no shorter time when a Nux is taken away (ADR-0003).
- **Adding time never interrupts a running tablet.** `familylink.reset_bonus` is
  for stopping only. Nuces are booked after *more* time is left than before
  (ADR-0005).
- **Nothing about a real family**: no names, user IDs, entity lists, calendars or
  recorded usage, anywhere, including issues and commit messages. Examples are
  Alex, Sam and Mia, parents are Robin and Kim (ADR-0002).
- **Works without everything else.** No network access of its own, no
  `requirements`, no dependency on Family Link or a learning app (ADR-0002).
- **`ledger.py` imports the standard library only** (ADR-0003).
- **Do not claim that adding time without interruption works** until ADR-0005 says
  it was confirmed on a real tablet.

### Release procedure

Releases are automated via tag push (`.github/workflows/release.yml`, ADR-0001):

1. **Update version and changelog**: write the new version into every
   version-synced file; `tests/test_metadata.py` and
   `tests/page.test.js` fail if one differs:

   | File | Field |
   |---|---|
   | `custom_components/lares/manifest.json` | `version` |
   | `custom_components/lares/const.py` | `VERSION` |
   | `custom_components/lares/frontend/lares-page.js` | `PAGE_VERSION` |
   | `package.json` (and `package-lock.json`) | `version` |

   For the last row use `npm version X.Y.Z --no-git-tag-version`, which
   writes both files.
   Then rename `## [Unreleased]` to `## [vX.Y.Z] — YYYY-MM-DD`, add a
   fresh empty `## [Unreleased]` and the link definition. Commit as
   `chore(release): vX.Y.Z`.
2. **Verify**: `pytest -q tests/test_metadata.py tests/test_changelog.py`
   and `npm test`.
3. **Wait for CI on the merge commit**: the release workflow refuses a
   tag whose commit has no *finished* green CI run, and a run that is
   still in progress does not count. `gh run list --workflow ci.yml
   --commit <sha>` must show `completed` / `success` before you tag.
4. **Tag** with an **annotated** tag whose message is the release title:
   `git tag -a vX.Y.Z -m "what changed"`.
5. **Push**: `git push origin vX.Y.Z`. The workflow verifies the tag
   against the manifest, extracts the notes, packages `lares.zip`
   and creates the release. HACS reads it.

### Testing

- `pip install -r requirements_test.txt` once.
- **Lint**: `ruff check custom_components tests`.
- **Tests**: `pytest -q`. Metadata/changelog tests are stdlib-only;
  integration tests use `pytest-homeassistant-custom-component`
  (`hass` fixture, `enable_custom_integrations`). Lares has no upstream of its
  own; tablets are played by a fake adapter, never by a real account
  (ADR-0005).
- **New behavior gets a test**: a config-flow field gets a flow test, a
  stored field that identifies the user gets a diagnostics assertion, a command
  that changes something gets a test for every kind of user (ADR-0004).
- **Page**: `npm ci` once, then `npm test` (vitest, Node, no browser) and
  `npm run check` (syntax of every module). The page's pure helpers are
  exported so they can be tested without a DOM.

### Home Assistant pitfalls

Lessons from real integrations; several shipped with every test green.

- **`vol.Required` with an empty-string default blocks the form.** The UI
  treats `""` as "not filled in" and refuses to submit, while a test that
  calls `async_configure` with a value passes. Use `vol.Optional` for
  fields that may stay empty, or a real default; give a required field no
  default at all.
- **Open cards only see what the coordinator announces.** A dashboard card
  re-renders when the entity it watches writes a new state, and coordinator
  entities only write state when the coordinator calls its listeners. Data
  that changes outside `_async_update_data` (a forecast, a service call, a
  push message) must go through `coordinator.async_set_updated_data(...)`
  or `coordinator.async_update_listeners()`; changing an attribute and
  waiting does nothing for an open card.
- **Availability follows the data, not the last poll.** An entity is
  available when the coordinator has data it can show
  (`coordinator.data is not None`), not only when the last update
  succeeded. One failed poll must not blank every card; data that is too
  old to trust is the entity's call, made explicitly.
- **Never block the event loop.** No synchronous I/O, and no parsing of big
  CSV/JSON payloads on the loop: `await hass.async_add_executor_job(parse,
  payload)`. HA logs "Detected blocking call" and the whole UI stalls.
- **Diagnostics redact secrets and location.** Users attach the diagnostics
  file to public issues. Everything in `diagnostics.py` goes through
  `async_redact_data`; API keys, tokens, passwords, coordinates, postal
  codes, hosts and serial numbers are in `TO_REDACT`, and
  `tests/test_diagnostics.py` proves it. A new stored field that identifies
  the user is added to `TO_REDACT` in the same PR.

### The page

The page in the sidebar (ADR-0006) lives in
`custom_components/lares/frontend/`: `lares-page.js` (element `lares-page`)
with its modules `page-today.js`, `page-statistics.js` (with
`statistics-bookings.js`, `statistics-all.js` and `stats-blocks.js` behind it), `page-setup.js` (with `setup-parents.js`,
`setup-child.js`, `setup-rules.js`, `setup-steps.js` and `setup-humour.js` behind it), `first-time.js`, `quips.js`, `blocks.js`, `design.js`, `style.js`,
`symbols.js` and `texts.js`, and the colour icon `icon.svg`. It ships in the
release zip with the integration. They are plain ES modules with **no build step**: the
committed files are what browsers run. The root `package.json` exists only
for the page's tests (vitest); nothing from npm is shipped.

- **Registration.** `page.py` serves `frontend/` under
  `/lares_static/<fingerprint>/` (not under `/lares`: the frontend answers
  every path below a panel with its index page) and adds the panel `/lares`
  with `panel_custom` on every setup, removing it on every unload. The
  fingerprint is a hash of every file in `frontend/`, so all modules change
  together and may be cached. A static path cannot be unregistered, so each
  folder is added once per HA run. Dashboards do not load the page; the only
  module that goes through `add_extra_js_url` is `lares-icons.js`, the icon
  set `lares:lares` of the sidebar entry, added and removed with the panel
  (ADR-0006). It imports nothing. `tests/test_page.py` checks it.
  Once per load it also sends the hidden pages of its browser
  (`lares/sidebar`, a few tries a second apart), so that `sidebar.py` can hide
  the entry for whoever has `access` `none` without covering their own list
  (ADR-0008, `docs/upstream.md` *The sidebar of a user*). That is comfort, not
  protection; `tests/test_sidebar.py` and `tests/icons.test.js` check it.
- **Shown by default; the option *show_page* hides it.** Changing it reloads
  the entry, so the page comes and goes without a restart. A taken address
  logs a warning, the rest works, and the other panel is never removed.
- **Tabs.** Today, Statistics and Setup, each at `/lares/<tab>`; the rules for
  everybody are pages of Setup (`/lares/setup/rule/nux`, `.../limit`), and the
  old `/lares/rules` leads to Setup (to Today for a child). Statistics names the
  child in the address, `/lares/statistics/<child>`, and its full list of
  bookings is `/lares/statistics/<child>/bookings`; an unknown child, and for a
  child a sibling, lead to `/lares/statistics`, and so does the old
  `/lares/activity`. The tab
  follows `route` from Home Assistant, so the back button, a reload and a
  bookmark agree; a click navigates like the frontend does (`pushState` and
  `location-changed`). The tabs follow the WAI-ARIA tabs pattern (arrow keys,
  Home, End, roving tabindex).
- **Versions.** `manifest.json`, `const.py` `VERSION`, the page's
  `PAGE_VERSION` and `package.json` move together (`tests/test_metadata.py`,
  `tests/page.test.js`).
- **Untrusted text.** The page writes text with `textContent`, never
  `innerHTML`; `tests/page.test.js` looks for it.
- **The design of the family.** The page follows
  [the rules](https://github.com/chriguschneider/repo-standard/blob/master/docs/home-assistant-design/README.md)
  that all extensions of the family share. `design.js` is their
  [`design.css`](https://github.com/chriguschneider/repo-standard/blob/master/docs/home-assistant-design/design.css)
  unchanged, with the source and the commit in its first line;
  `tests/page.test.js` compares it with a stored hash. A new version is
  copied in whole, never edited here. What Lares adds or does differently
  goes in `style.js`.
- **Symbols.** `symbols.js` draws them inline, with the paths of Material
  Design Icons as `hass_frontend` ships them (`tests/test_page.py` compares);
  `ha-icon` and `ha-menu-button` are not a public interface.
- **Texts and themes.** Every text is in `texts.js`, English and German with
  the same keys; German says *du*, *Sackgeld* and writes *ss*. Colours come
  only from the theme variables of Home Assistant and from `design.js`;
  nothing is wider than 320 px.
- **Changelog: say what the user must do.** Every changelog entry that
  changes the page or Python ends with *requires restart*: the fingerprint is
  computed when the entry is set up, so new page files reach the browser only
  after a restart.
