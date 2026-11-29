# Provider and integration revision — 29 November 2026

## Scope and checkpoints

Work continues on `feat/multiworld-provider-overhaul`, from
`420aa7f7cb1d8a47b0de0b42261c259ce25f3f45`. The initial review/scope checkpoint is
`2704e11473be0dfa210a78db17ce202b0f46df1b`. The completed runtime implementation is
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

### Final validation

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

## Actual runtime limits and local Foundry preparation

The standard local bridge and ThreeHats do not currently implement the shipped
`system.*` and `module.*` operation names and probes. Core reads are mapped
to their respective implemented contracts; package reads remain unavailable
until matching handlers exist in a backend. Adapter mutation contracts remain
reference/test assets, unavailable through the current compact MCP interface.

HTTP APIs without response identity use before/after world checks. A complete
world switch and return between those probes remains undetectable. The local
bridge does not currently report an observed Foundry origin; configured expected
values are never represented as observations. Native core checks origin in a
composite.

A separate local checkout of `p4535992/foundryvtt-docker-compose-base-v1` was
prepared without changing its tracked files or pushing anything. Compose template
parity and configuration validation passed. The prepared single service binds
only `127.0.0.1:30001`, matching the existing integration-test port. Secret files
are private and ignored by Git; no actual Foundry license was provided or stored.

There is no usable Docker engine or daemon socket in this workspace. A local
fallback launcher for the official Foundry Node distribution was prepared, using
separate application/data directories, a loopback-only listener guard and private
logs. Its guard was tested independently; Foundry itself was not started.

A real Foundry test still requires the licensed official Node distribution ZIP
or a temporary download URL and local activation, followed by a disposable world
and the exact system/module versions. No live Foundry, bridge or ThreeHats test
has been claimed. Keep all license values, signed download URLs, credentials,
application archives and runtime data outside this repository and its logs.

## Remaining work after this revision

1. Run the real native read/write round-trip in a disposable licensed world and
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
