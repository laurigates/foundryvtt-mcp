# Provider and integration revision — 29 November 2026

## Scope and checkpoints

Work continues on `feat/multiworld-provider-overhaul`, from
`420aa7f7cb1d8a47b0de0b42261c259ce25f3f45`. The initial review/scope checkpoint is
`2704e11473be0dfa210a78db17ce202b0f46df1b`. The MCP-side runtime implementation is
`8fb4f82da3b8a49e7e4abad8bd35d161fa33d352` (74 source, test and generated-contract files). The owner requested implementation and
verification before dividing the contribution into independent changes, with a
commit at each completed milestone. No new pull request, review, reaction or
discussion comment is part of this work.

The architecture remains open to native Socket.IO, the maintainer's local bridge,
ThreeHats read APIs and explicitly installed external providers. Provider choice
is a configuration decision per target and is visible in status.

## Completed implementation

### Distinct provider contracts

- `local-rest-api` implements the bridge's fixed `/api/*` routes and
  `{success,data}` envelope, including its actual argument and pagination limits.
- `threehats` uses `/world-info`, `/clients`, `/get` and `/search`, requiring one
  exact configured client and matching world/system identity. It claims only
  implemented reads, without arbitrary source execution or HTTP mutations.
- `rest-api` is an explicit custom `foundry-mcp-named-v1` contract, with a required
  route, operation allowlist and world/origin identity on every success. Missing
  or mismatched identity invalidates the connection; snapshot identity must agree.
- `external` loads an exact trusted local Node module with a versioned factory,
  stable ID and a fresh instance for each target. The registry rejects singleton
  reuse, conflicting IDs, unnamed operations and document-write capability.
- `composite` has native `core` and an explicitly chosen `execution` provider.
  Both connections must identify the same world. Tracking the pair of child
  generations avoids collisions when a plugin resets its counter.
- `providerDetails` identifies the selected implementation and both composite
  roles without exposing credentials or local plugin paths.

### Runtime and discovery

The host remains Node-only. It sends operation names and JSON arguments, never
binding source. `runtimeMode`, `executeJsPath` and the old scripting environment
settings are rejected. Document mutations stay on authenticated native
Socket.IO `modifyDocument`; HTTP and external runtime paths reject writes.

Executable integration packages require explicit `{kind,id,path}` allowlist
entries, optionally narrowed by generation. Installed files alone cannot activate
packages. Development tools retain deliberate filesystem discovery. Foundry and
upstream compatibility use inclusive bounds; the six packages retain
`verified:null` and `tested:[]`, with no fabricated live result.

MCP discovery is bounded to 33 core tools, five management tools, a paginated
`list_operations` index and `read_operation`. Package operations retain exact
upstream IDs in indexed keys. There is no generic mutation dispatcher and no
individual adapter-tool compatibility alias. Runtime schemas and probes are
checked in the selected target's context.

### Additional defects found and corrected

| Defect | Correction and regression |
|---|---|
| Basic HP/AC disappeared without an optional projection descriptor | Preserve finite stored values without inventing derived values |
| Executable compatibility bounds changed native projection/write validation | Keep core projection and existing attribute safeguards independent of optional runtime availability |
| Reused JSON Schema `$id` collided across packages or refreshes | Independent strict schema registries for each contract |
| A custom error code or non-Error rejection after mutation could lose uncertainty | Preserve `outcome_unknown` after every unconfirmed possible write; never replay |
| A provider factory could share one object/cache between targets | Reject reused instances, including execution providers nested in composites |
| Composite child generation sums could collide | Observe the child-generation pair and advance a monotonic composite epoch |
| Local bridge optional `undefined` arguments failed strict validation | Omit known absent values after rejecting unknown fields |
| Provider-specific diagnostics probed unsupported legacy endpoints | Respect actual capabilities, tool support and observed connection reports |
| Local text helpers disappeared on other systems or HTTP providers | Retain local availability without a live connection; test real HTTP provider classes offline |
| Nested credentials appeared in error/status surfaces or external startup failures | Redact configured values and encoded forms at diagnostic boundaries, including real subprocess startup |
| Successful health diagnostics could repeat a secret in a connection error | Redact diagnostic results separately from successful game-document data |

The startup regression launches Node with a local provider module and verifies
that a factory failure preserves useful message/stack text, redacts the configured
key, exits with status 1 and leaves stdout empty. HTTP route tests use local
fixture servers. Neither is a live Foundry compatibility test.

## Verification

No dependency versions, lockfile or coverage thresholds were changed for this
revision.

### MCP/provider implementation validation

The following checks were completed after the final runtime corrections:

| Check | Observed result |
|---|---|
| `just qa` | Passed: Biome, source TypeScript, script TypeScript, package tests and coverage gate |
| Vitest | **1,302 passed**, 72 files, zero failures |
| Node integration-package tests | **646 passed**, zero failures; six independent generation packages |
| Coverage | Statements **80.74%**, branches **73.54%**, functions **83.07%**, lines **80.87%**; existing thresholds unchanged |
| `just build` | Passed; six generated package contracts checked and TypeScript compiled |
| `bun run smoke` | Built entrypoint started and terminated cleanly |
| `bun run smoke:dotenv` | Startup with configuration supplied through a local dotenv file passed |
| `bun run smoke:integrations` | Six packages, **258 strict schemas**, **168 recipe contracts** passed; bindings/probes compiled only |
| `bun run smoke:pack` | Fresh tarball installed in a separate consumer; legacy imports/declarations, packaged integration checks and installed-server startup passed |
| Gitleaks staged scan | Passed; no detected secrets in the implementation changes |
| Repository pre-commit hook | Passed: required Gitleaks and lint-staged/Biome checks |
| Configuration examples | Root three-target file and all six generation examples passed the actual target parser |
| Documentation | Edited relative links/anchors checked; `git diff --check` passed |

Biome retains existing warnings and its configuration deprecation notice; the
quality gate exits successfully without changing lint rules or coverage floors.
The package smoke installs the actual tarball in a fresh temporary consumer, not
just an import from this checkout. Its temporary consumer and tarball are cleaned
up by the existing smoke script. No release was published.

### Follow-up: preparing trustworthy live checks

The subsequent milestone builds on `0e1129a` and keeps the work in the same
branch. It adds an opt-in `providers-live` project that uses the production
target parser, session manager and catalog. Every target needs an explicit
world pin, and write-enabled configurations are rejected. Without opt-in the
project skips explicitly; a configured failed connection, wrong world or
unavailable requested read fails. It checks provider labels, world resources,
provenance, repeated concurrent routing, visible snapshot/collection sharing,
single-target aliases and closed-target isolation. Optional adapter read cases
require actual implemented handlers. This does not establish document-ID
collision, broadcast or native-mutation behavior in a real world.

Startup and teardown retain ownership of pending connections. All closures are
attempted and cleanup rejection remains a failure, including when a provider
already reports disconnected. A connection finishing after teardown begins is
also closed. Diagnostics withhold private configuration and response payloads.

The existing native live tests now require explicit world-user credentials and
respect the configured URL, including a native Node.js installation. Join
preflight uses bounded requests and manual redirects; setup redirects are not
accepted as world readiness. Mutation cases read back changes and attempt exact
restoration in `finally`. Null combat values that cannot be restored through
the public API produce an explicit skip before mutation. A failed cleanup is
visible; an uncertain creation acknowledgement still cannot guarantee rollback.

The follow-up passed `just qa`, including the new `check-types-live` gate:
**1,361 Vitest tests in 77 files** and **646 Node package tests**. Coverage was
**80.89% statements, 73.89% branches, 83.07% functions and 81.03% lines**, with
thresholds unchanged. The 59 additional offline regressions cover the live
harness, preflight, subprocess exit status and failed-mutation cleanup. Build
and startup smoke passed. A fresh package install also passed legacy
imports/declarations, six packaged integration checks (258 strict schemas and
168 recipes) and installed-server startup; all 22 published file entries existed.
The isolated `providers-live` command without opt-in
reported **one skipped test**, as intended; this is not a live compatibility pass.

See [Live verification](../guides/live-verification.md) for the exact configuration,
commands and evidence boundaries.

### Follow-up: native verification on Foundry 13 and 14

The native path was exercised against **Foundry 13.351** and **14.371** on
2026-11-29. The worlds used a minimal synthetic system with stored actor
attributes, embedded items, journals, linked tokens and combatants. This verifies
generic native document behavior; it does not verify game-system rules or module
APIs.

The following implementation checkpoints were published:

- `148370d5`: use the authenticated session cookie returned by `POST /join`.
  The previous client was rejected by 14.371 after reusing its invalidated
  pre-login session. The corrected path also connected successfully to 13.351.
- `bbb4043d`: send diagnostics to stderr. Tests launch the actual MCP entrypoint
  and validate every stdout line with the SDK's protocol parser at default and
  debug log levels.
- `ed1c696f`: request world snapshots through acknowledgement callbacks, honor
  bounded `retryAfter` responses, invalidate snapshots after confirmed writes,
  preserve native null/deletion semantics, and report Item update deltas without
  assuming unchanged fields were returned. Live tests now honor their explicit
  timeout and verify persisted combatants independently of the returned count.
- `89484003`: preserve newer broadcasts and confirmed writes when a snapshot
  arrives late, and retain confirmed parent IDs when a multi-step creation fails.
  The controlled failure checks are detailed below.

| Live verification | Foundry 13.351 | Foundry 14.371 |
|---|---|---|
| Authentication, connection, world data, read contracts and resources | 34 passed | 34 passed |
| Actor currency, embedded item, active effect and token mutation cases | 4 passed | 4 passed |
| Combat creation, initiative and turn cases | 3 passed | 3 passed |
| Total selected native cases | **41 passed** | **41 passed** |
| Fixture-dependent skipped cases | **0** | **0** |
| Independent persisted-state restoration checks | Passed after every phase | Passed after every phase |

Combat creation was tested with no active encounter; initiative and turn changes
were tested with an active encounter. Tests excluded deliberately by those phase
filters are separate from fixture-dependent skips. Restoration compared document
state while excluding audit timestamps, and checked that temporary encounters
were absent afterward.

A separate test launched the built MCP server through the SDK's stdio client
with both worlds connected simultaneously. Corresponding documents deliberately
shared IDs while their names and values differed. It passed initialization,
tool/resource discovery, concurrent and reversed reads, response provenance,
ambiguous/unknown target rejection, isolation from an unavailable third target,
and write rejection on the read-only target. A write on the enabled target was
observed by the next ordinary read, left the other world unchanged, and was
restored with an independent server readback. No manual refresh tool was used.
The earlier build reproduced the stale-value failure on that same write/read
sequence; the corrected build passed with zero protocol errors.

The production session/catalog `providers-live` suite also passed all **four
configured native checks** across the two targets, including closing one target
without substituting or disconnecting the other. Its optional adapter-read case
was explicitly skipped because no adapter read cases were configured. That skip
is not a claim of adapter compatibility.

At `ed1c696f`, `just qa` passed **1,446 Vitest tests in 80 files** and **646 Node
package tests**. Coverage was **81.51% statements, 74.97% branches, 83.55%
functions and 81.66% lines**. Build, startup smoke, fresh-package installation,
legacy imports/declarations and packaged contract checks passed. These package
checks still cover six variants, 258 schemas and 168 recipe contracts; they do
not execute system/module operations in Foundry.

### Concurrent snapshots and partially completed creation

Two additional failure paths were reproduced and corrected after the first live
checkpoint:

1. A delayed world snapshot could overwrite a newer document broadcast or a
   confirmed write in the same connection. A per-provider content revision now
   detects that conflict. Only the snapshot read is retried, at most three times
   after the first attempt and within the original deadline. Snapshot publication
   and write invalidation happen inside their acknowledgement callbacks, closing
   the additional Promise-continuation window. Continued contention produces
   `snapshot_busy`; the next ordinary read can recover without reconnecting.
2. Creating a Combat and then failing to create its Combatant documents lost the
   ID of the already-created parent. The ID is now recorded from its validated
   acknowledgement and retained through cancellation, reconnection and the final
   catalog response check. Confirmed partial results use `partial_failure`;
   uncertain results remain `outcome_unknown`. Counts come from distinct valid
   IDs actually acknowledged by the server. The implementation neither repeats
   the write nor deletes the created encounter automatically.

The creation record belongs to one call and contains only validated document
references. Decorating an error creates a new error instance, preserving its
contract; it does not modify a frozen error or contaminate another call that
reuses the same exception.

Both fixes were checked against **13.351 and 14.371** with controlled timing and
failure injection. For the snapshot case, an actual server snapshot was held
while another authenticated socket changed the document; releasing the older
response reproduced the failure before the correction and preserved the newer
value afterward. A separate case confirmed the same protection for a write
acknowledgement without a broadcast to its sender.

For partial creation, the second native request was deliberately directed at a
nonexistent parent to obtain a real server rejection. Before the correction the
MCP result lost the confirmed Combat ID. Afterward it returned an error containing
that ID, the real parent remained observable, and exactly one parent request and
one child request were sent. Test cleanup subsequently removed the temporary
encounter and independently confirmed restoration. These are controlled failure
tests, not claims that normal valid requests should fail.

The final quality gate passed **1,473 Vitest tests in 81 files** and **646 Node
package tests**. Coverage was **81.64% statements, 75.18% branches, 83.78%
functions and 81.78% lines**, with thresholds unchanged. The 27 additional
regressions cover snapshot conflicts and partial-creation boundaries, including
late replies, concurrent refreshes, recovery after contention, reused/frozen
errors and connection changes between writes. Build, startup smoke and the
fresh-package smoke checks also passed.

The final built artifact then repeated all **41 selected native cases per
version**, with zero fixture-dependent skips and successful persisted-state
restoration. The two-world MCP stdio round-trip also passed again with **zero
protocol errors**, followed by the four configured native `providers-live`
checks. The optional unconfigured adapter-read case remained explicitly skipped.

### Follow-up: provider cleanup and portable MCP checks

The subsequent requirement audit found and corrected two additional defects:

- `31ed04df` preserves failed composite/session cleanup instead of discarding
  rejected results. Every child connection and cleanup is attempted and awaited,
  including synchronous plugin exceptions and connections that finish late.
  Session closure retains the first failure even when its second disconnect
  succeeds. Nine regressions cover these boundaries; eight reproduce failures
  before the correction and one preserves the original connection error.
- `d7a3619b` rejects `.` and `..` as local bridge document IDs. URL normalization
  previously changed the intended actor/item/scene endpoint because percent
  encoding preserves those navigation segments. All six regressions reproduce
  the earlier behavior and now verify rejection before any HTTP request.

`15ea5130` makes the built MCP multiworld test reproducible in the repository as
the separate `native-stdio-live` project. It requires explicit fixture worlds,
colliding actor IDs, distinct names, matching initial HP and an optional single
writer. It verifies target-specific content and provenance, exact disabled-write
errors, offline isolation, immediate post-write reads without a refresh tool,
attempted restoration and independent persisted-state readback. Readback and
cleanup also run when verification fails. Private responses and configuration
are withheld from the test report.

Thirty focused regressions cover the test configuration and failure boundaries,
including distinguishing authorization errors from timeouts or uncertain writes.
A live startup failure also exposed a test-configuration round-trip defect:
the production parser adds an internal provider write flag that the external
configuration schema correctly rejects. The subprocess serializer now omits
that internal field while retaining the explicit target-level flag, with a
regression through the production parser.

The published suite passed with both **13.351 and 14.371** connected in each of
three configurations: the first world as writer, the second world as writer,
and no enabled writer. Every run completed with zero protocol errors and
independent restoration checks. The four configured native `providers-live`
checks also passed again; its unconfigured adapter-read case remained skipped.
Both new-style live projects explicitly skip without their own configuration.
The earlier 41-per-version native matrix and controlled failure results above
remain recorded evidence for their stated checkpoints; these three stdio runs
are additional scenarios, not a rerun of every legacy case.

The final quality gate passed **1,518 Vitest tests in 84 files** and **646 Node
package tests**. Coverage was **81.71% statements, 75.25% branches, 83.95%
functions and 81.85% lines**, with thresholds unchanged. Build, the documented
fixture configuration, type checks and required pre-commit checks passed.
No dependency versions or lockfiles changed.

The historical proposal and implementation records were also corrected to stop
describing Python workers, transported source or implicit activation as current
behavior. This documentation correction does not complete the Foundry-side
handler implementation described below.

## Actual runtime limits

The standard local bridge and ThreeHats do not currently implement the shipped
`system.*` and `module.*` operation names and probes. Core reads are mapped
to their respective implemented contracts; package reads remain unavailable
until matching handlers exist in a backend. Adapter mutation contracts remain
reference/test assets, unavailable through the current compact MCP interface.

This is an implementation gap as well as a live-verification gap. The repository
has no installable companion `module.json`/entrypoint or implemented transport
that registers those package operations inside Foundry. The manifests declare
48 read names across all six variants (D&D5e 1/10, PF2e 1/10, Item Piles 13/13),
each requiring its readiness probe; only variants matching the active world
would apply. Their domain functions are partly reusable, but an allowlist alone
does not install or expose them.

In particular, generated bindings are script bodies with a top-level `return`,
not directly importable browser modules. The PF2e generation-14 registry's legacy
`get_actor_data` entry has a placeholder handler because its build uses the
separate legacy script. Importing the registry mechanically into a companion
would therefore be incorrect. A companion needs static exported functions,
explicit legacy permission checks and a real bridge extension contract; it must
not evaluate transported binding source or assume an undocumented bridge route.

HTTP APIs without response identity use before/after world checks. A complete
world switch and return between those probes remains undetectable. The local
bridge does not currently report an observed Foundry origin; configured expected
values are never represented as observations. Native core checks origin in a
composite.

A configured `providers-live` run against an unlaunched server failed at
preflight as expected. This is negative readiness evidence, not an
authenticated-world test.

Authenticated native document round-trips are verified above. Installed
game-system/module behavior and live bridge/ThreeHats checks remain pending.
The native, unit, package and smoke results do not establish compatibility for
those combinations. Their package manifests therefore retain `verified: null`
and empty live-tested matrices.

## Remaining work after this revision

1. Extend verification from the synthetic core fixture to the intended installed
   game systems and modules, recording their exact builds and operation results.
2. Verify the deployed local bridge and ThreeHats versions against real clients;
   fixture agreement is not live evidence.
3. Implement or agree the actual Foundry-side named adapter handlers before
   enabling their package operations. Do not restore source transport as a shortcut.
4. Only then divide the completed work into the requested independent contributions.
   No split or new pull request is performed during this revision.

See [ADR-015](../adrs/0015-explicit-read-providers.md),
[provider configuration](../guides/providers-and-targets.md) and
[migration boundaries](../guides/backward-compatibility.md) for the current contract.
