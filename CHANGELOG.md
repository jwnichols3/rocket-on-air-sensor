# Changelog

## Unreleased

- Added screensavers for the CrowPanel: four Christmas designs and twelve everyday ones
  (nature, sky and city), grouped by theme in the menu. They play on holidays, after work
  hours or whenever the state is AVAILABLE, with the date and time and the word AVAILABLE
  as separate options on top. Hours are set per day of the week on the panel's own page.
- Added a Screensavers section to the admin console for adding and deleting them, from a
  picture or an `.onsaver` file. No reflash is needed.

## Companion module 0.9.0

- Added immediate sleep/wake acknowledgement and a native draining progress strip to
  linked toggle presets. The estimated ten-second confirmation window starts after
  delivery and finishes early only on a fresh physical transition.
- Late confirmation shows checking, then an unresolved notice after twenty seconds.
  Busy suppression, missing delivery, lost contact, and Receiver restarts remain distinct
  from a confirmed panel change.
- Coalesced repeated toggle presses while a transition is pending, with a visible WAIT
  response. Explicit sleep/wake actions can override it; rapid state cycling is unchanged.
- Added a matching press accent to linked state-cycle presets and separate panel progress
  variables. Existing action IDs, observed-state artwork, and cycle overrides are retained.

## Companion module 0.8.1

- Corrected the diagnostics preset's text sizing for Companion's native button canvas
  so status, command outcome, and module version remain readable on physical keys.

## 0.3.0

- Added an optional Apple-signed Mac Receiver app with a native supervisor and pinned
  official Node runtime. JavaScript updates reuse that installed runtime, reducing
  unintended identity changes from package-manager updates.
- Added bounded supervised network-consent probes, signature/hash verification,
  runtime replacement rollback, and explicit legacy-runtime selection.
- Added `receiverInstanceId` and `statusSequence` to status transports so clients can
  order observations independently of wall-clock time and identify Receiver restarts.
- Added a bounded Companion deployment CLI with target validation, private backups,
  package inspection, explicit activation, identity verification, and rollback.

## Companion module 0.8.0

- Migrated to module API 2.2, including ESM loading, object variables, sections, and linked
  presets supported by Companion 5.1.1.
- Preserved existing action/feedback IDs and added an upgrade for legacy interpolated
  set-state options. Existing copies remain copies until deliberately migrated.
- Added linked cycle/toggle presets with a configurable cycle ring and a compact diagnostics
  preset showing Receiver/panel health, module version, and last-command outcome.
- Consume ordered Receiver observations, reject retired Receiver instances and older state,
  keep equal-sequence contact alive, and recover failed table pulls without waiting for
  another state change. Older Receiver protocol support remains available at a fresh boundary.
- Surface authentication/configuration failures immediately in diagnostics. Expose accepted
  Receiver identity and sequence alongside the existing module identity variables.


## Companion module 0.7.3

### Fixed

- Late responses from old connections and superseded HTTP requests no longer overwrite
  newer state observations; table refreshes are coordinated.
- The Light health preset presents connection loss, no data, and intentional sleep explicitly.
  Existing copied health buttons also stop showing green during lost contact/no data through
  the broadened `light_not_confirming` feedback, with its existing ID preserved.
- The contact-age variable updates between connection-condition changes.
- State and sleep labels distinguish Receiver intent, physical confirmation, and manual sleep.

### Added

- Running module version and commit variables, backed by embedded build identity.
- Sideload package version/hash validation and synchronized module manifest/lock versions.
- Current upgrade guidance, including explicit version activation and copied-preset migration.

The module remains on API 1.14. Product version 0.2.0 and firmware are unchanged.

## 0.2.0

This is the first tagged On Air product release. The Receiver, admin console, and SwiftBar
share a product version; Companion and ESPHome retain their independent version schemes.

### Added

- A visible version in SwiftBar's On Air About panel.
- One version command for package manifests, lockfile records, and SwiftBar metadata,
  with a consistency check in the local verification gate.
- GitHub tag/release guidance and running-build identity in the Receiver health response.
- Primary-panel readiness reporting, independent of service availability and secondary panels.
- Offline browser verification against HTML generated from current firmware source,
  explicit live-device checks, and a command to compile both firmware boards.

### Fixed

- Concurrent configuration saves can no longer leave memory and disk with different settings.
- Failed listener rebinding preserves the previous device targets, state table, and sessions.
- Environment passphrases remain authoritative through saves, reset, and restart.
- Replacing the primary panel clears old confirmation and supervisor evidence.
- Duplicate state IDs are rejected inside the row editor, including staged-row collisions.
- Failed updates restore the matching server and admin console, including interrupted
  replacement and rollback of older installations without a console bundle.
- Device connection errors retain safe network cause codes for diagnosis.

### Documentation and checks

- Updated current architecture, installation, authentication, recovery, and release guidance.
- Added regression coverage for configuration concurrency, primary evidence, credentials,
  version drift, release rollback, and redacted firmware diagnostics.
- Preserved the local verification gate and existing firmware rollback protection.
