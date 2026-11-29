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

## Verification environment

Node 24.22.3, Bun 1.4.5, Just 1.59.0 and Gitleaks 8.30.1 were installed locally.
Downloaded tool archives were checked against their published SHA-256 digests.
Dependencies installed successfully after explicit authorization, including
`bun install --frozen-lockfile --ignore-scripts`. The environment has no default
`/tmp`; checks set `TMPDIR` to a private workspace test directory. No dependency
versions, lockfile or coverage thresholds were changed for this revision.

The first dependency attempt was denied before registry access was authorized.
That block was resolved by the owner's later authorization; it is not an
outstanding verification limitation.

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
| Local Compose | `config --quiet` passed; infrastructure repository tracked diff remains empty |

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

The optional Docker runner now preserves startup/test failure through teardown,
reports teardown failure after otherwise successful tests, handles interruption
and forwards project selection without a shell. Docker is not needed for the
Node.js verification path.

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

## Actual runtime limits and local Foundry preparation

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

A separate local checkout of `p4535992/foundryvtt-docker-compose-base-v1` was
prepared without changing its tracked files or pushing anything. Compose template
parity and configuration validation passed. The prepared single service binds
only `127.0.0.1:30001`, matching the existing integration-test port. Secret files
are private and ignored by Git. The owner subsequently supplied a license, which
is provisioned only in the private local configuration with restricted file
permissions; it is not included in this repository or verification output.

There is no usable Docker engine or daemon socket in this workspace. The owner
selected native Node.js and supplied the Foundry **13.351** and **14.371** Node
archives. Both were extracted into private, separate application/data directories.
The archive-declared engine ranges require Node `>=20.18.0 <23.0.0` for 13.351
and `>=24.22.3 <25.0.0 || >=26.13.1 <27.0.0` for 14.371. The local launchers use
**Node 22.23.5** and **Node 24.22.3**, respectively, and validate those ranges
before launch. Docker is optional.

Both real Foundry processes were started, probed and stopped. `GET /api/status`
returned HTTP 200 with the expected build and `active:false`; their license
pages returned HTTP 200. Listeners were restricted to loopback and logs stayed
private. Host network-interface enumeration is unavailable in this environment;
the local preload omits address discovery on that specific host error. It does
not modify application files or licensing checks. Server and probe processes
were supervised together, with teardown after each probe.

A configured `providers-live` run against the real, unlaunched 14.371 server
failed at preflight as expected; it did not turn the reachable license/setup
state into a successful or skipped world check. This is negative readiness
evidence, not an authenticated-world test.

Native activation remains pending. The supplied server code shows that EULA
signing sends the license to Foundry's official signature service. The local-only
license has not been submitted to that service. No world is launched, and the
archives include no game system. Authenticated document round-trips, installed
system/module behavior and live bridge/ThreeHats checks therefore remain pending.
Keep license values, signatures, signed URLs, credentials, application archives
and runtime data outside this repository and its logs.

## Remaining work after this revision

1. Complete authorized native activation and prepare a disposable world with its
   exact system/module versions, then run the real native read/write round-trip and
   record exact Foundry/system/module builds and outcomes.
2. Verify the deployed local bridge and ThreeHats versions against real clients;
   fixture agreement is not live evidence.
3. Implement or agree the actual Foundry-side named adapter handlers before
   enabling their package operations. Do not restore source transport as a shortcut.
4. Only then divide the completed work into the requested independent contributions.
   No split or new pull request is performed during this revision.

See [ADR-015](../adrs/0015-explicit-read-providers.md),
[provider configuration](../guides/providers-and-targets.md) and
[migration boundaries](../guides/backward-compatibility.md) for the current contract.
