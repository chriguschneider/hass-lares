---
name: commit-guardian
description: Before any `git commit` in this repo, verify that staged changes do not contradict an accepted ADR in docs/adr/ or break the conventions in AGENTS.md. Activates when the user says "commit", "commit this", "let's commit", or before running `git commit ...` via Bash. Reports findings as a numbered list referencing ADR number plus file:line, then waits for user confirmation. Non-blocking — the user always decides.
---

# Commit Guardian

Pre-commit ADR and convention check for Lares. Runs before any
`git commit` to catch violations of accepted decisions in `docs/adr/` and
conventions in [`AGENTS.md`](../../../AGENTS.md).

Complementary to [`documentation-guardian`](../documentation-guardian/SKILL.md):
that one triggers when an architectural change *happens*; this one
triggers when a commit is *imminent*.

## Activation triggers

- About to run `git commit ...` via Bash.
- The user says "commit", "commit this", "let's commit", "ready to commit".

## Skip

- The user opts out ("just commit", "skip the check").
- Trivial diffs with no architectural surface: typo/prose fixes,
  whitespace, comment rewording, a single constant/default tweak.
- A pure version bump for a release commit (that is the required sync).

## Workflow

1. `git diff --staged` and `git status` to see what is actually staged.
2. `git rev-parse --abbrev-ref HEAD`. If it is `master`, **stop** and
   offer to create a feature branch (the flow is PR-only).
3. Read every ADR under `docs/adr/` (skip `README.md`, `template.md`) plus
   `AGENTS.md`, unless already in context. Extract checkable rules.
4. Match each finding to a `path:line` in the diff.
5. Output:
   - **All clear:** one line, "All checks pass, proceeding with commit."
   - **Findings:** numbered list, each naming `ADR NNNN` or the convention
     source, the rule, and the offending `path:line`.
6. If anything is flagged, wait for the user. Never block.

## Checkable rules (current)

From AGENTS.md:

- **Kept in sync** — `manifest.json` `version`, `const.py` `VERSION`, `CARD_VERSION` in `custom_components/lares/frontend/lares-card.js` and `package.json` `version` must match. Flag a diff that changes one without the others.
- **Changelog** — a user-visible change adds an entry under
  `## [Unreleased]` that ends with *frontend only (browser reload)* or
  *requires restart*.
- **English only** in code, comments, commit messages.
- **Commit trailer** — an AI-authored commit carries an honest
  `Co-Authored-By:` trailer.
- **No direct commit to `master`.**
- **Explaining comments survive** — flag a diff that deletes a comment
  citing an issue (`#123`) or an ADR: those record why odd-looking code is
  the way it is.
- **Generated artifacts in sync** — a change to sources of a committed
  build output (bundle, PDF, generated table) carries the regenerated
  output in the same commit.

From the ADRs:

- **ADR-0002** — flag real names of people, user IDs (32 hex characters), entity
  IDs other than those of Alex, Sam and Mia, any host or HTTP client in
  `custom_components/`, and an entry in `requirements`.
- **ADR-0003** — flag a balance or booking that is not an `int`, a change of a
  balance outside the one function in `ledger.py`, code that edits or deletes a
  booking, an import in `ledger.py` that is not standard library, and any code
  that books because a tablet was stopped or ran out.
- **ADR-0004** — flag a websocket command or action that changes something
  without checking the user first, an entity platform other than `sensor`, and a
  new command without tests for parent, child, other administrator and no user.
- **ADR-0005** — flag `reset_bonus` outside the function that stops a tablet, the
  word `familylink` outside `tablets/family_link.py` and its tests, a booking
  before more time is left, and a text that presents adding time as proven.
- **ADR-0006** — flag `innerHTML`, a text on the page in one language only, and a
  page module loaded on dashboards (`add_extra_js_url`).

Do not rely on this list being complete: new ADRs land over time, always
re-read `docs/adr/`.
