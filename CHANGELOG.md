# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Release tags carry a `v` prefix (e.g. `v0.1.0`); the release workflow turns
an annotated tag into a GitHub release using the matching section below as
release notes.

## [Unreleased]

### Added

- Icon: a winking python guards a hazelnut.
- Setup asks who the parents are (at least one Home Assistant user; being an
  administrator is not enough). Children are added under Lares in Devices &
  services, each with a name, an optional Home Assistant user and Nuces per
  day (6 by default). Renaming a child keeps their account. *Requires
  restart.*
- Every child has an account that survives a restart, and a *Balance* sensor
  in whole Nuces on a device of their own. The daily Nuces arrive at local
  midnight; days on which Home Assistant was off are made up at the next
  start. Removing a child removes their account and its history.
  *Requires restart.*

### Removed

- The *update interval* option: Lares fetches nothing. *Requires restart.*

## [v0.0.1] — 2027-01-01

### Added

- Repository scaffold from `repo-standard`: conventions (`AGENTS.md`), ADR
  process, CI, release workflow and opt-in agent automation.

[Unreleased]: https://github.com/chriguschneider/hass-lares/compare/v0.0.1...HEAD
[v0.0.1]: https://github.com/chriguschneider/hass-lares/releases/tag/v0.0.1
