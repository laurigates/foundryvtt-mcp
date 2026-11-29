# Live provider, session and catalog verification

The `providers-live` Vitest project checks real configured providers through
`FoundrySessionManager` and `ToolCatalog`. It performs reads, checks target
identity and response provenance, and closes its connections. It does not call
document mutation tools or write compatibility evidence into manifests.

This project is separate from the legacy `live` project, which includes native
mutation tests, and from `parity`. Its setup never waits for the historical
server on port `30001`. Selecting only `providers-live` is required for the
read-only run described here.

## Prerequisites and explicit opt-in

Install the repository dependencies and start a genuine, licensed Foundry
runtime with the intended world open. Each selected backend must already be
installed, authenticated and able to read that world. A reachable setup page is
not a ready target. For ThreeHats, configure the exact paired `clientId`; for
the local bridge, configure its own API URL and key. The harness neither starts
Foundry nor installs a bridge, pairs clients or downloads proprietary software.

Use [live-targets.example.json](../../examples/live-targets.example.json) as a
configuration template. Keep a private edited copy outside the checkout. Remove
targets you do not intend to test, replace the `.invalid` URLs and identity
placeholders, and provide the environment variables explicitly referenced by
`usernameEnv`, `passwordEnv` and `apiKeyEnv`. No credential values are included in
the example. The runner does not load `.env` files.

The configuration uses the production target parser and supports the same
provider kinds, including `composite` and trusted local `external` providers.
See [Provider configuration](providers-and-targets.md) for those contracts. There
is no limit of two providers or a discovery scan for additional endpoints.

The live tier adds two requirements to the ordinary target schema:

- Every target, including a single target, must declare `expectedWorldId`.
  A supported provider-level pin is also accepted and normalized. Matching
  target/provider pins must agree under the production parser.
- Every target must have `writeEnabled: false`, or omit the field to use its
  default. A configured `true` is an error, not silently overridden.

Run from the repository root:

```bash
FOUNDRY_LIVE_TARGETS_FILE=/absolute/private/live-targets.json \
  bun run test:integration --project providers-live
```

Alternatively set `FOUNDRY_LIVE_TARGETS_JSON` to the same JSON structure in the
process environment. Set exactly one source. Ordinary `FOUNDRY_TARGETS_FILE`,
`FOUNDRY_TARGETS_JSON`, `FOUNDRY_URL` and the global write flag do not opt into or
select targets for this suite. Explicit credential environment references are
still resolved; credentials are not inherited from another target.

Without either live target source, the project reports one explicit skipped
test and creates no provider. That successful process exit is **not live
verification**. An empty, unreadable or invalid configured source fails. Once
targets are configured, any connection failure, unready world, identity mismatch
or failed check fails the run; it is never converted to a skip. All configured
targets must pass preflight, even when other targets are healthy.

The test setup briefly bootstraps the shared logger with an inert unit-test
configuration. It restores the environment before loading live credential
references, reads no ordinary target file, and never connects that placeholder
target. Actual sessions receive only the live configuration.

## What the read-only checks establish

| Check | Actual path and condition |
|---|---|
| Target state and identity | `list_targets` and `get_target_status` report each configured ID, target label, backend kind/stable ID, a nonempty backend label, ready state and the pinned world. Composite backend details are checked recursively. |
| World reads | Target-qualified `foundry://targets/<id>/world/settings` calls the provider's `getWorldInfo()`. The world ID in the JSON payload must match the configured pin. There is no MCP tool named `get_world_info` in this catalog. |
| Provenance | The resource metadata must contain the selected `target_id`, pinned `world_id` and current session generation. The session context must still be current when the read settles. |
| Repeated routing | Every target is read concurrently, then read again in reverse order. Each response is checked against its own configuration. |
| Visible cache ownership | When a provider exposes a snapshot, its world ID is checked and snapshot/collection object references must not be shared across targets. Providers without a cache are not required to fabricate a snapshot. |
| Target selection | Unknown IDs are rejected. With multiple configured targets, unqualified status calls and world resources are rejected as ambiguous. With one configured target, the legacy unqualified aliases remain usable. |
| Connection isolation | The final check closes only the first target's connection. Its resource must fail, the other targets must retain their contexts and remain readable, and an omitted multi-target selection must remain ambiguous. |
| Cleanup | All session closures are attempted, including after failed startup. A cleanup rejection fails the run even if the provider already reports disconnected. Teardown owns pending connections and closes a connection that finishes opening late. |

Several target IDs may intentionally address the same world through different
backends. In that configuration, matching world IDs alone cannot distinguish
every possible routing defect. The suite checks session provenance and visible
cache ownership; it does not read an identical actor/document ID from two worlds
and compare expected game content. Such fixture-specific reads, event delivery,
cache updates after mutations and native write round-trips require additional
live tests against a prepared world.

## Optional adapter read cases

The default configuration has an empty `integrationPackages` allowlist. Core
world checks do not establish that any optional package operation works. The
suite reports adapter reads as a separate skipped test when no cases are
provided.

To test an adapter, explicitly allow its ID and package path on the selected
target and deploy a backend implementation of its exact named operations and
probes. The shipped standard local bridge and ThreeHats providers do **not**
implement the system/module package names and probes. Setting a package path
does not add those handlers. See [Writing integrations](writing-integrations.md).

Provide a private nonempty JSON array through exactly one of
`FOUNDRY_LIVE_READ_CASES_FILE` or `FOUNDRY_LIVE_READ_CASES_JSON`. Each entry has:

| Field | Requirement |
|---|---|
| `target_id` | One of the explicitly configured live target IDs. |
| `operation` | The exact public name of an **available read** returned by `list_operations` on that target. |
| `arguments` | An object matching that operation's input schema. |
| `expectedResult` | Optional exact JSON result to compare. Omit only when schema validation and provenance, without an application-specific result expectation, are the intended check. |

The following is a shape template, not an existing operation or a working
backend handler:

```json
[
  {
    "target_id": "replace-with-configured-target-id",
    "operation": "replace_with_exact_available_read_name",
    "arguments": {}
  }
]
```

Run the same isolated project with both private sources selected:

```bash
FOUNDRY_LIVE_TARGETS_FILE=/absolute/private/live-targets.json \
FOUNDRY_LIVE_READ_CASES_FILE=/absolute/private/live-read-cases.json \
  bun run test:integration --project providers-live
```

Before dispatch, the harness requires `list_operations` to return that exact
operation as available and read-only. It then calls `read_operation`, verifies
the result wrapper's provenance and, if supplied, compares `expectedResult`
without printing the data. Configured but absent, unavailable or mutating
operations fail. Cases without explicit live targets also fail rather than
being skipped. The harness creates no replacement handler and invokes no generic
mutation endpoint.

## Reporting and evidence limits

Runtime console output from `providers-live` is suppressed by its project-aware
reporting filter. Harness failures identify the check and target without
printing configuration, URLs, credentials, arguments, world responses or nested
causes. Adapter test names use an ordinal, not their private input data. The
status test adds a Vitest annotation containing only target/backend/world IDs,
reported Foundry and system versions, and the session generation. These fields
are filtered for configured credentials and unexpected text becomes
`unreported`. Review version annotations and every required case outcome before
recording live evidence; a status annotation by itself does not mean the whole
suite passed.

Unit regressions use offline provider doubles with the real session manager and
catalog. They establish harness behavior, including failure and cleanup paths;
they establish no Foundry or upstream version compatibility. Run them and the
harness typecheck without opting into live connections:

```bash
bun run test src/__tests__/live-verification-config.test.ts src/__tests__/live-verification-harness.test.ts
./node_modules/.bin/tsc --noEmit -p tsconfig.live.json
```

A live pass covers only the configured providers, worlds, reported versions and
the cases actually run. No command in this harness changes `compatibility.tested`
or a `verified` value. Leave those values unchanged until the stated combination
has been tested in the actual runtime and its scope and limitations recorded.
