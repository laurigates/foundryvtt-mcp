# Provider and integration revision — 29 November 2026

## Scope and authorization

Work continues on `feat/multiworld-provider-overhaul`, initially at
`420aa7f7cb1d8a47b0de0b42261c259ce25f3f45`. The owner requested implementation
and verification before splitting the contribution into separate pull requests,
with a commit at each substantial completed step. No new pull request, review,
reaction or discussion comment is part of this work.

The architecture must remain open to multiple providers. The maintainer's local
REST bridge is one implementation, alongside Socket.IO, compatible ThreeHats
read APIs and explicitly configured external provider packages.

## Decisions guiding the implementation

- The host dispatches named operations with validated arguments; it sends no
  JavaScript source to a transport, including an opt-in scripting route.
- Document writes remain on the authenticated Socket.IO `modifyDocument` path.
  A provider must not advertise a mutating integration operation without an
  explicitly supported Socket.IO execution contract.
- Provider implementations expose actual capabilities. The local bridge's
  `{success, data}` HTTP response is distinct from other relays' envelopes.
  An unimplemented adapter operation remains unavailable with an explanation.
- Runtime integration packages require an explicit identity/location allowlist.
  Filesystem discovery remains a deliberate development/package-check action.
- Foundry and upstream compatibility use declared inclusive bounds, with no
  invented live `verified` claim. Core document reads remain independent from
  executable adapter availability.
- Adapter discovery is target-scoped and compact, preserving exact package
  identities and validating each operation's own schema.
- Existing single-target routing, world identity checks, native writes and
  unknown-write outcome handling remain regression requirements.

## Review findings to verify

In addition to the outstanding architectural requests, the code review identified
generic actor data lost without a projection descriptor, local demo tools hidden
on non-dnd5e worlds, JSON Schema resource caches shared across independent
contracts, and ambiguous integration failures after a possible write. These are
being addressed with focused regression tests.

## Verification and environment

The repository dependencies and the Bun, Just and Gitleaks tools are being
prepared locally. Tool release archives are verified against their published
SHA-256 digests. The full quality gate and package smoke checks must run before
implementation milestones are reported as complete.

The initial dependency installation was denied because registry access had not
been explicitly authorized. The owner subsequently authorized dependency setup;
installation then succeeded. Test temporary files use a workspace-local directory
because the environment has no default `/tmp`.

A separate local checkout of `foundryvtt-docker-compose-base-v1` is being prepared
for potential real Foundry testing. That infrastructure repository will receive
no commits or remote changes. No Foundry license or credentials are stored in
this repository, and none belong in verification logs. A live test is still
pending; unit tests and simulated transports are not evidence of live support.

## Checkpoint

This document records the implementation plan and the reviewed baseline.
Implementation edits are still in progress at this checkpoint. Follow-up commits
will record the completed changes and the exact verification results.
