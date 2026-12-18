# Provider revision: readiness and proposed pull request sequence

## Group A extraction

The combined implementation and the live results below are preserved at
`dbfd249`. The provider branch now tracks the multiworld work separately from
these native fixes:

| Fix | Standalone branch in the p4535992 fork |
| --- | --- |
| A1. Session cookie renewal | `fix/group-a1-session-renewal` |
| A2. MCP stdio output | `fix/group-a2-stdio-output` |
| A3. Native snapshots and document mutations | `fix/group-a3-native-documents` |

The per-target generation checks, cancellation and scoped recovery metadata
belong to the provider implementation. The live harness and its fixture
safeguards remain here. The recorded live runs exercised A and B together;
repeat those checks after integrating the standalone fixes into the native
provider.

## Baseline and decision

This audit starts from `0c4d7a331b3a8de89d33768a65abc31cccd1625b` on
`feat/multiworld-provider-overhaul`. It compares the implemented code with the
requirements already recorded during the provider revision. It does not establish
whether the maintainer has added or changed requirements since that discussion.

The follow-up implementation and portable-test checkpoints are `31ed04df`,
`d7a3619b` and `15ea5130`. Their final quality gate passed 1,518 Vitest tests in
84 files plus 646 package tests. The evidence below distinguishes these new
checks from the native matrix already recorded at the baseline.
The follow-up audit also includes published checkpoints `31ed04df` and
`d7a3619b`, plus the new portable native stdio verification described below.

The MCP host, provider boundaries, target isolation and native document path have
implementation and regression evidence. The complete integration feature is
**not ready to be described as finished**: the shipped system/module operation
contracts still need an installed Foundry-side implementation and a supported
transport for calling it. Live checks of the actual system, module and HTTP
provider combinations also remain outstanding.

The distinction matters when splitting the branch. Independent native fixes can
be proposed without asserting that the integration backend is complete. The
integration contribution must keep its explicit completion gates below.

See the [revision report](provider-revision-2026-11-29.md) for the recorded test
results and the [provider ADR](../adrs/0016-explicit-read-providers.md) for the
current design decisions.

## Requirement audit

Here, **satisfied** means implemented and covered by the evidence stated in the
row. **Partial** means a useful part exists but the complete requirement lacks
implementation or live evidence. **Blocked** identifies a missing contract or
component that prevents a truthful end-to-end claim.

| Requirement | Status | Implementation and evidence | Remaining acceptance condition |
|---|---|---|---|
| Node-only MCP host | Satisfied | The host uses Node modules; the strict manifest rejects the old subprocess entrypoint. `src/integrations/__tests__/manifest-errors.test.ts` rejects a Python entrypoint, and package checks validate all six variants. | Preserve this boundary when adding the Foundry-side module. |
| Send operation names and JSON arguments; never transport or evaluate binding source | Satisfied in the host | The integration manager dispatches versioned operation names and probes. Built-in HTTP and external-provider boundaries reject scripts and document writes. Legacy script-transport settings fail validation. Generated binding bodies remain reference/test assets. | The future Foundry-side module must import static handlers and must not execute those generated script strings. |
| Use the local bridge's actual routes and `{success,data}` envelope | Partial: contract implementation present | `local-rest-api` maps fixed `/api/*` routes and limits; HTTP fixture tests reject the wrong envelope and unsupported arguments. | Run against a deployed supported bridge and record its exact version. Fixture tests are not live bridge evidence. |
| Keep ThreeHats and other providers distinct and configurable | Satisfied as an extension contract; live compatibility partial | Configuration has explicit provider kinds. ThreeHats selects one exact client and uses its read endpoints. A custom named REST contract is separate. Trusted local external factories create independent instances. Status describes the selected provider and composite roles. | Verify real ThreeHats and bridge clients. Do not advertise a package read unless the selected backend implements its exact operation and probe. |
| Keep document mutations on authenticated native Socket.IO | Satisfied for exposed core writes | HTTP/external paths reject writes, composites route core mutations through native `modifyDocument`, and target write opt-in defaults to false. Native mutation/readback/restoration tests passed on both recorded builds. | Preserve the restriction when introducing integration handlers; existing adapter mutation contracts are not executable MCP features. |
| Load executable packages only from an explicit identity/location allowlist | Satisfied | `integrationPackages` defaults to `[]`. Runtime loading checks declared kind, ID, generation and contained files; unlisted packages are not discovered. Allowlist tests include identity mismatches, independent target lists and conflicting locations. | Require equally explicit activation for any new Foundry-side package registrations. |
| Express Foundry/upstream minimum, verified and maximum versions accurately | Satisfied for declaration and enforcement; live package evidence partial | Manifest/range tests cover inclusive bounds, generation selection and the requirement for recorded live combinations before `verified` claims. All six shipped packages retain `verified: null` and `tested: []`. | Populate evidence only after testing the exact Foundry, system and module builds together. The native synthetic fixture cannot establish these combinations. |
| Keep discovery compact as packages grow | Satisfied | The catalog exposes a bounded set of core/management tools plus `list_operations` and the conditional `read_operation`. The operation index is paginated, preserves package IDs and resolves schemas in the selected target. A regression verifies a maximum of 40 tools independently of operation count. | Preserve the bound and verify real named operations through the same catalog when their backend exists. |
| Preserve single-target use and make multiworld selection explicit | Satisfied for implemented paths | Environment-only configuration retains the default target and legacy resource aliases. Multiple configured targets require world pins and explicit selection, even if one is offline. Recorded MCP stdio checks used two worlds with identical document IDs and different data. | Repeat named-operation isolation once an actual integration backend is available. |
| Execute system/module operations inside Foundry through named handlers | Blocked | The host-side manager, operation schemas, probes and availability reporting exist. No installable companion `module.json`/entrypoint or implemented transport registers the shipped `system.*` / `module.*` names in Foundry. | Implement the static handlers and a supported extension/transport contract; then prove the full MCP-to-Foundry path. |
| Preserve reliable results during concurrency, disconnects and partial writes | Satisfied for the tested native cases | Authentication renewal, world acknowledgements, post-write cache invalidation, delayed snapshots, per-call context fencing and confirmed partial Combat creation now have regressions. Controlled failure cases passed on both recorded Foundry builds. | Keep these regressions with the relevant code during extraction; any new provider lifecycle behavior needs its own failure tests. |
| Make connection cleanup failures visible and close partially established providers | Satisfied for the tested lifecycle cases | `31ed04df` adds nine regressions for rejected/synchronous cleanup, pending connections, idempotent close ownership and preservation of the original connection error. Both composite children are attempted and awaited. | Keep provider and session cleanup changes together with their regressions in the extracted foundation/backend contributions. |
| Keep document identifiers within the intended local bridge route | Satisfied for the identified navigation-segment defect | `d7a3619b` rejects `.` and `..` before URL construction. Six regressions cover actor, item and scene lookups, requiring rejection before any HTTP request. | Preserve this validation in any additional route mapper. It does not establish live bridge compatibility. |

Key implementation references:

- [Target/provider configuration](../../src/config/targets.ts),
  [provider registry](../../src/providers/registry.ts), and
  [composite provider](../../src/providers/composite.ts).
- [Package manifest and allowlist loader](../../src/integrations/manifest.ts),
  [integration manager](../../src/integrations/manager.ts), and
  [version compatibility](../../src/integrations/types.ts).
- [Session lifecycle](../../src/sessions/session.ts),
  [MCP catalog](../../src/tools/catalog.ts), and
  [native document provider](../../src/providers/document-provider.ts).

## Evidence already available

The combined branch records the following successful checks and their scope:

| Evidence | Result and scope |
|---|---|
| Full quality gate | At `15ea5130`: 1,518 Vitest tests in 84 files and 646 Node package tests; type checks, lint and unchanged coverage thresholds passed. The earlier baseline had 1,473 Vitest tests. |
| Distribution checks | The baseline passed build, startup smoke and fresh-package installation, including legacy imports/declarations and six package variants with 258 schemas and 168 recipe contracts. The follow-up build and actual compiled MCP startup passed again. |
| Native Foundry checks | The recorded baseline has 41 selected cases on 13.351 and 41 on 14.371, with zero fixture-dependent skips and persisted-state restoration after each phase. This complete legacy matrix was not rerun during the subsequent provider audit. |
| Actual MCP stdio process | Two simultaneous worlds with colliding document IDs; target-specific reads/writes, offline-target rejection, read-only target enforcement and restoration passed with zero protocol errors. |
| Production provider/session/catalog live suite | Four configured native checks passed. The optional adapter-read case was explicitly skipped because no cases were configured. |
| Portable built-MCP native suite | At `15ea5130`, three real two-world runs passed: 13.351 as writer, 14.371 as writer, and no enabled writer. Each passed with zero protocol errors and independent persisted-state restoration. Thirty focused configuration/safety regressions cover the harness boundaries. |
| Controlled snapshot race | A real earlier snapshot was held while a newer broadcast or acknowledged write arrived. The old behavior reproduced the defect; the corrected behavior retained the newer state on both builds. |
| Controlled partial creation | Real parent creation followed by server rejection of the child request. The corrected MCP result retained the confirmed parent ID without replaying either write; cleanup and independent restoration passed on both builds. |

These are results for the combined branch, not proof that each future extracted
pull request builds or passes independently. They also do not verify installed
D&D5e, PF2e, Item Piles, the local HTTP bridge or ThreeHats. The exact boundaries
and final coverage percentages are in the [revision report](provider-revision-2026-11-29.md).

### Recent corrections that must survive the split

| Checkpoint | Behavior to preserve | Principal regression files |
|---|---|---|
| `148370d5` | Use the session cookie renewed during login; reject invalid or cleared session cookies without reporting their values. | `src/foundry/__tests__/auth.test.ts` |
| `bbb4043d` | Reserve stdout for MCP protocol messages at normal and debug log levels. | `src/__tests__/stdio-protocol.test.ts`, `src/utils/__tests__/logger.test.ts` |
| `ed1c696f` | Handle world requests through acknowledgements, bound `retryAfter`, invalidate after acknowledged writes, preserve null/deletion semantics and treat Item updates as deltas. | `native-world-requests.test.ts`, `native-write-readback.test.ts`, `world-cache.test.ts`, item-handler tests and native live mutation/combat cases |
| `89484003` | Prevent old snapshots from overwriting newer state and preserve confirmed creation references across partial failure, cancellation and response fencing. | `native-world-requests.test.ts`, `native-write-readback.test.ts`, `native-combat-creation.test.ts` |
| `31ed04df` | Attempt and await both composite connection/cleanup paths, preserve cleanup failures across repeated disconnects and retain the original connection failure. Nine focused regressions include eight reproductions of the old defects and one guard for existing error preservation. | `src/providers/__tests__/composite-lifecycle.test.ts`, `src/sessions/__tests__/cleanup.test.ts` |
| `d7a3619b` | Reject dot navigation segments before local bridge actor/item/scene requests. All six new cases reproduce the earlier defect and check that no request is sent after the fix. | `src/providers/__tests__/http-read-providers.test.ts` |
| `15ea5130` | Make real built-MCP collision, write/readback and restoration checks reproducible with explicit fixtures, strict rejection checks and sanitized failure reporting. | `tests/live/native-stdio*.ts`, `src/__tests__/native-stdio-verification.test.ts` |

The native test files named without a directory above are under
`src/foundry/__tests__/`. Tests accompany their behavior change; they are not
postponed to a final testing-only contribution.

The portable suite lives in `tests/live/native-stdio-config.ts`,
`native-stdio-harness.ts` and `native-stdio.live.test.ts`; its 30 focused
regressions are in `src/__tests__/native-stdio-verification.test.ts`. Configuration
must explicitly identify distinct pinned worlds and colliding document IDs. A
write requires both one target-level opt-in and its explicit fixture write case;
the no-writer configuration is also supported. The subprocess configuration is
round-tripped through the production input schema without internal runtime-only
provider fields.

The harness distinguishes the expected authorization rejection from transport
timeouts, uncertain outcomes and unrelated errors. It checks exact target IDs
and HP lines, waits for readiness before discovery and attempts restoration after
uncertain writes. Independent persisted-state readback and process cleanup run
after failures as well as success. Diagnostics expose bounded failure categories,
not response or configuration contents. See the
[portable suite instructions](../guides/live-verification.md#built-mcp-multiworld-fixture-check).

## The remaining Foundry-side implementation gate

The six manifests currently declare **48 read operation names** across their
generation variants: D&D5e has 1/10, PF2e 1/10 and Item Piles 13/13 for generations
13/14 respectively. Each also needs its exact readiness probe. Only packages
matching the active world's generation, system and modules should register.

Three implementation details prevent a mechanical import from being a solution:

1. Generated bindings are script bodies with top-level `return`; they are not
   browser modules that can be imported as installed code.
2. The PF2e generation-14 registry's legacy `get_actor_data` entry has an empty
   handler and relies on a separate generated legacy binding. Importing the
   registry alone would silently expose an invalid implementation.
3. The standard local bridge and ThreeHats providers do not register the shipped
   package operation names. A new route or bridge extension cannot be inferred
   from the custom `foundry-mcp-named-v1` client contract.

Completion requires static exported read handlers, explicit document permission
checks, schema validation, lifecycle registration/unregistration, package/version
selection and a supported way to reach those handlers. Its response identity
and cancellation behavior must match the host's session safeguards. A readiness
probe must test the installed runtime, not merely return the presence of a local
manifest.

Before enabling a family, demonstrate at least one successful and one denied or
unavailable operation through the actual MCP client, plus wrong-world and
disconnected-target cases. Then cover that family's declared reads, including
malformed arguments and missing/inactive APIs. Adding handler code alone does
not justify changing `verified` or the tested matrix.

## Proposed sequence: nine reviewable contributions

The numbering below identifies nine proposed review scopes and a starting order,
not a promise that existing commits can be applied unchanged. The current code
has extraction dependencies that must be resolved as described below. The
integration/backend gates remain explicit.
Choose and record the intended upstream base when the split begins; the local
checkpoint `420aa7f7` is a revision baseline, not a verified upstream merge base.

| No. | Proposed scope | Main areas | Dependencies | Acceptance gate |
|---|---|---|---|---|
| 1 | Renewed native login sessions | `src/foundry/auth.ts` and its focused tests | None beyond the chosen upstream auth interface | Cookie rotation, absent-cookie compatibility and invalid-cookie rejection pass; successful connections on both recorded Foundry generations. |
| 2 | Clean MCP stdio output | Logger and real-entrypoint protocol tests | The logger fix is independent of 1; the current external-provider test fixture requires 5 unless adapted to the selected base | Every stdout line parses as MCP at normal/debug verbosity; diagnostics remain available on stderr; startup smoke passes using a fixture supported by that extracted base. |
| 3 | Provider and target-session foundation | Provider interfaces/facades, target parsing, session manager, operation context/status, core-only catalog and core provenance | Extract the shared configuration schema/types first and resolve the current integration-manager import; include 1 where native authentication is exercised | Preserve single-target behavior, isolate same IDs across targets, reject ambiguous selection, close all owned connections and preserve core context/provenance boundaries. The extracted branch must compile without importing unprovided integration machinery. |
| 4 | Native snapshot and mutation correctness | Native document provider, world cache, write results, core session/catalog outcome fencing and focused native tests | 3; 1 for live authentication | World acknowledgements/retry bounds, post-write readback, concurrent snapshots, partial acknowledgements and confirmed Combat IDs pass; repeat native live cases with restoration. Core outcome fencing is included here, not postponed to 7. |
| 5 | Explicit read backends and extensible providers | Local bridge, ThreeHats, custom named REST, external factory registry, composite identity and configuration | 3 and applicable lifecycle fixes from 4 | Contract tests cover real route/envelope shapes, exact client identity, no fallback, source/write rejection, independent plugin instances, visible cleanup failures and rejection of route navigation segments. Live provider claims require their separately recorded real-client checks. |
| 6 | Node-only integration package contracts | Manifest loader, explicit allowlists, compatibility selection, strict schemas, package tooling and generated contracts | Shared configuration contracts must precede 3; the remaining manager/runtime work uses 3 and named-provider capabilities from 5 | No runtime filesystem discovery without an allowlist; identity/generation/range failures isolate correctly; package checks and install smoke pass; unverified packages remain honestly marked. |
| 7 | Compact target-aware package operation catalog | `list_operations`, `read_operation`, package schemas, adapter availability and operation-discovery migration | 3, 5 and 6 | At most 40 tools independent of package count; pagination, exact package IDs and per-target operation schema selection pass over the real SDK protocol. Preserve the core provenance and outcome guarantees already present in 3/4. |
| 8 | Installed Foundry-side named read handlers | Static handler exports, installable module entrypoint and an agreed supported transport/extension | 5, 6 and 7; supported backend contract still missing | No source evaluation; exact names/probes work through MCP; permissions, inactive APIs, identity, cancellation and generation checks pass. No adapter writes are exposed through `read_operation`. |
| 9 | Portable live verification and supported-combination evidence | Opt-in live configuration/harness, generic fixture requirements, real system/module/provider cases and associated user documentation | The native stdio suite uses 2/3/4 and native authentication from 1; HTTP-provider verification uses 5; named package evidence needs 7/8 | Explicit opt-in, optional single-writer selection, no timeout mistaken for authorization rejection, truthful skips, target isolation, attempted restoration after uncertain writes and visible cleanup failures; record exact successful version combinations before updating compatibility claims. |

Documentation for a changed behavior belongs in that contribution. Contribution
9 gathers the reusable live workflow and observed combination matrix; it is not
a substitute for unit/contract tests or migration instructions in 1-8.
Its native portions can accompany or follow 4 and do not wait for the package
catalog or the blocked Foundry-side handlers. Likewise, the existing HTTP
provider harness can be extracted with 5; only named package live evidence waits
for 7/8.

### Resolve the current extraction seams first

These dependencies are present in the implementation, not just in this plan:

- `src/config/targets.ts` imports `IntegrationPackageLocationSchema` and its type
  from `src/integrations/manifest.ts`. Copying target configuration into 3 while
  leaving the manifest loader for 6 would leave an unresolved dependency. Extract
  the neutral configuration schema/types into a shared prerequisite of 3, or move
  that prerequisite part of 6 ahead of 3. Preserve strict validation and the
  default empty allowlist.
- `src/sessions/session.ts` imports and owns `IntegrationManager`. The foundation
  needs either that prerequisite or a deliberately extracted integration-service
  boundary that is wired to the real manager in 6. It cannot simply delete the
  import and silently ignore configured packages. Preserve explicit availability
  and lifecycle behavior on the assembled branch.
- `src/tools/catalog.ts` currently combines core dispatch and package discovery.
  Extract a minimal core-only catalog for 3, including target-qualified resources,
  legacy single-target behavior and provenance. Keep native write classification,
  cancellation and confirmed-creation outcome fencing with 3/4. Add only the
  package operation index/dispatcher and its schemas in 7.
- The current real-entrypoint stdio regression starts an external fixture
  provider. Applying that test unchanged in 2 would require provider support from
  5. Adapt the fixture to a supported mechanism on the chosen base, preserving
  the real subprocess/protocol assertions, or explicitly stack it after 5. The
  logger correction itself does not justify importing the complete registry.

These are required extraction tasks; they have not been performed or validated
as independently buildable branches. If preserving a seam requires moving a
prerequisite earlier, update the dependency order before opening the series.

The current large provider checkpoint `8fb4f82d` mixes several of these concerns.
It must be decomposed by behavior and dependencies. Blindly cherry-picking it as
one foundation change would preserve the large review surface and could import
catalog or integration assumptions before their prerequisites exist. The later
native checkpoints are useful source references, but tests and context-fencing
changes must travel together even when they span multiple directories.

## Checks required when the split is actually performed

For each proposed contribution, construct a fresh branch or worktree from its
declared base and apply only its intended changes. Verify the resulting diff,
run its focused regression tests and build/type checks, then run the full quality
gate at each completed dependency boundary. Run package installation checks when
published files, declarations or package-loading behavior change.

After assembling the series, repeat the two-target MCP test and the native live
suite on the assembled result. Changes to the installed handler or HTTP-provider
paths need the corresponding live matrix, not just a repeat of the native tests.
Record which cases ran and which were skipped, and retain restoration/cleanup
failure as a failing result.

At this baseline there are no independently extracted contributions and no
independent build/test results for them. This document is a concrete plan for
that next phase. The complete integration claim remains gated by contribution 8
and its real system/module/provider evidence.
