# Development guide and project handoff

This guide describes the target-scoped provider/session architecture on `feat/multiworld-provider-overhaul`. For architectural rationale see [ADR-011](../adrs/0011-provider-session-integration-overhaul.md), for configuration see [Providers and targets](providers-and-targets.md), and for extension contracts see [Writing integrations](writing-integrations.md).

## Start here when continuing the project

**Handoff updated: 2026-11-29.** This is the canonical development/handoff document.
The implementation is an experimental architecture under review. Local test
success, an inspected upstream release and a populated directory are separate
from live compatibility or readiness to merge.

The generation-package implementation was published at
[`742751d`](https://github.com/p4535992/foundryvtt-mcp/commit/742751dfd89ab604eed00ac2ce3fd154a35b82f0).
The follow-up review documented here builds on that baseline; the commit is a
historical reference, not a claim that it is still the branch head. Check the
actual local revision and changes before editing. Preserve unrelated work.

For the reasoning and open decisions, read the
[discussion draft](../discussions/provider-integration-expansion-draft.md).
It is material for a possible future PR discussion, not a record of an opened PR
or an approval to merge. The [verification record](../prps/provider-session-integration-overhaul.md)
contains dated results and remaining validation gaps.

### Current implementation

| Area | Implemented behavior |
|---|---|
| Target ownership | One active world and one system per target, with independently evaluated modules; several targets can coexist |
| Providers | Native Socket.IO, historical REST, local bridge, ThreeHats, explicit custom named HTTP, trusted local plugins and composite paths with distinct capabilities |
| Integration layout | Self-contained `systems/<id>/<generation>/` and `modules/<id>/<generation>/` packages |
| Variant selection | Exact Foundry generation, then installed identity/version, runtime capability, readiness and permission checks |
| Public interface | A compact `list_operations` / `read_operation` surface; target-local operation IDs preserve exact upstream IDs |
| External adapters | Explicit per-target IDs and locations in `integrationPackages`; separate offline discovery/scaffold, no hardcoded list of package IDs |
| Compatibility migration | Foundry/upstream `minimum` / `verified` / `maximum` ranges; flat layout remains explicit opt-in, mixed flat/numeric layouts are rejected |
| Core/system/module coexistence | Core reads/projections stay usable without executable adapters; named adapter reads require provider implementation; native core writes use Socket.IO |
| Verification state | Experimental; no shipped variant has a live-tested compatibility matrix |

The six bundled packages are examples of the contract, not a closed list of
identities supported by the loader. Their operation counts describe package contracts,
not independently advertised MCP tools or currently implemented bridge routes.
Local bridge and ThreeHats providers do not implement the bundled package
operation/probe names; an explicitly registered backend must supply them. Adapter
mutations remain unavailable through the public interface. Generation 15 and later can follow the same
layout once a separate compatible implementation is supplied. No generation-15
adapter or live support is established by the current directory convention.

| Package | Adapter / inspected upstream | Coverage and scope |
|---|---|---|
| `systems/dnd5e/13/` | `0.1.1` / D&D 5e `5.3.3` | Original `get_actor_data` only; upstream minimum 13.347 |
| `systems/dnd5e/14/` | `0.2.0` / D&D 5e `6.1.1` | 25 operations; new rules operations require Foundry 14 build 367+ |
| `systems/pf2e/13/` | `0.1.1` / PF2e `7.12.2` | Original `get_actor_data` only; upstream minimum 13.348, maximum 13 |
| `systems/pf2e/14/` | `0.2.1` / PF2e `8.7.1` | 22 operations; new rules operations require Foundry 14 build 361+ |
| `modules/item-piles/13/` | `0.2.1` / Item Piles `3.3.4` | 40 operations, generation 13 only |
| `modules/item-piles/14/` | `0.2.1` / Item Piles `3.3.4` | 40 operations, generation 14 only |

Consult the [system](../bridges/systems.md) and [module](../bridges/modules.md)
catalogs and package READMEs for exact source commits, API coverage and exclusions.
The root README should remain generic and link to those catalogs. Keep specific
module/system version claims in their dedicated documentation.

The generation-13 source references were established on **2026-11-22** from the
latest compatible official releases and their relevant Actor serialization
sources. Their adapter versions, raw-read behavior and capability checks remain
unchanged. The newer release for another Foundry generation is not the correct
reference for an older directory.

### Read these files before changing a boundary

| Question | Starting points |
|---|---|
| How does a target bind to a world and survive refresh/reconnection? | `src/sessions/session.ts`, `src/sessions/manager.ts`, `src/providers/operation-context.ts` |
| Which transport actually executes an operation? | `src/providers/types.ts`, `factory.ts`, `registry.ts`, `document-provider.ts`, `local-rest-api.ts`, `threehats.ts`, `rest-api.ts`, `composite.ts` |
| How are manifests and variants selected? | `src/integrations/manifest.ts`, `manager.ts`, `types.ts` |
| How is a binding called and fenced? | `src/integrations/manager.ts`, `src/providers/operation-context.ts` |
| Which tool/schema is public across multiple targets? | `src/tools/catalog.ts` and its catalog/protocol/schema tests |
| Where do system display fields and patch bounds come from? | `src/providers/projections.ts` and the selected system's `actor-projection.json` |
| How are external packages created and checked? | `scripts/create-integration.mjs`, `integration-packages.mjs`, `integrations.mjs` |
| Where should an integration behavior be edited? | The selected generation's authored `src/` files; regenerate its manifest/bindings/probes afterward |

### Invariants to preserve

- **Keep the three versions separate.** Foundry generation selects the directory;
  upstream release/commit identifies the inspected contract; adapter version
  identifies our implementation. A session-generation counter is a different
  concept used to invalidate stale work.
- **Never borrow an adjacent generation.** Unknown/missing variants withhold their
  operations. A malformed unselected variant remains diagnostic without activating it.
  Package runtime/build resources must not depend on sibling generations.
- **Separate core data from adapter execution.** Executable operations must pass
  the configured allowlist, Foundry/upstream ranges and provider/probe gates.
  Display projections validate identity and generation independently of optional
  adapter execution. Preserve core HP/AC mapping and generic raw-data fallback.
  Composite connections must reject known, different Foundry generations.
- **Keep the public contract stable.** Do not normalize IDs or change the original
  raw-read schemas silently. Different generations may implement the same
  operation with different schemas. Resolve and validate the requested target's
  schema through the operation index; do not create a global schema conflict.
- **Choose effects explicitly.** A core HP patch, system damage workflow and module
  transaction are different operations. Use current runtime instances so wrappers
  participate; do not bypass them through a captured base prototype.
- **Classify side effects honestly.** Chat-producing/resource-consuming rolls and
  mutations remain `readOnly: false` in package contracts. The public named-read
  interface cannot dispatch them. Supported core writes require target opt-in
  and native Socket.IO. Keep runtime ownership/message-visibility checks in
  contract fixtures; their presence does not establish a supported write route.
- **Fence uncertain work.** Preserve the originating target/session/callback token.
  `outcome_unknown` is not permission to retry, switch provider or perform a
  substitute core write. An interrupted request may already have changed Foundry.
- **Separate evidence.** Declare deliberate numeric version bounds. Keep both
  range `verified` values absent/null, `tested: []` and `upstream.verifiedAt: null`
  until the corresponding live checks occur. Inspected upstream source and
  upstream's own Foundry verification are separate from adapter verification.
- **Keep provider instances isolated.** Every target needs a fresh provider with
  its own state. Exact local plugin paths are explicitly configured; factories
  returning a shared singleton are rejected. Multi-target configuration requires
  expected world IDs; routing never chooses whichever world happens to respond.

### Historical review and evidence — 2026-11-22

The follow-up to `742751d` applied manifest execution restrictions to core
projections, rejected differing known composite generations, and corrected PF2e
chat-result visibility. The current revision deliberately separates core display
projections from adapter execution restrictions to preserve generic core behavior.
The composite/visibility checks remain relevant. The PF2e generation-14 adapter
is `0.2.1`; its upstream baseline remains `8.7.1`.

The final local pass on **2026-11-22** used Node **24.22.3** and Python **3.12.14**.
The Python tier was removed afterwards; the table records the historical baseline.

| Check | Observed result |
|---|---|
| `npm run test:bindings` | 646 passed; all 6 independent generation packages checked |
| Offline schema/recipe checks | 258 schemas and 168 recipes; 168 unknown-property and 280 missing-required-field cases rejected |
| Changed host files | 7 syntax checks passed; this is not TypeScript typechecking or Vitest execution |
| Documentation and packaging | 99 relative links checked; offline pack lists 355 files and includes both handoff/draft documents plus all six variants' runtime/docs/examples |
| Full host toolchain, installed runtime and live Foundry | Not completed in this environment |

The [dated verification record](../prps/provider-session-integration-overhaul.md)
distinguishes this pass from earlier isolated-package and recorded-output checks.
Do not carry forward a historical test result as proof for a later revision.

Those runtime-suite results belong to the review published as `329eeaa`. The
subsequent generation-13 source-reference update changed documentation, upstream
metadata and the existing metadata assertions. Its package checks and targeted
tests are recorded separately; it did not change host behavior, bindings, probes,
operation schemas or adapter versions.

### Next work should resolve these gaps

Run the full host gates and installed-runtime checks for the actual revision,
then record results in the dated implementation record. A past environment's
missing dependencies are not a permanent project limitation. Live compatibility
still requires an actual licensed Foundry world, the selected system/module and
an implemented provider route; fixture servers and schema tests do not provide
that evidence. Node 18+ remains the package's declared runtime range; Node 24
checks alone do not establish the entire minimum-version matrix.

Remaining design work includes concrete implementations of package read names
for each backend, incompatible upstream releases within one Foundry generation,
flat-layout retirement, external package/provider trust and update management,
and generated-contract review cost. Cross-target schema selection is already
local to each target. A semantic intent resolver remains a proposal; no automatic
core/system/module preference engine is implemented.

For the next change, identify the affected boundary first, read its contract and
tests, make a narrow change, regenerate affected packages and record the checks
actually run. Do not extend API coverage or advance a source pin merely because
a newer release exists. Select the latest compatible release for the actual
upstream product and generation; use a tag only when releases do not exist, or a
full commit hash only when neither releases nor tags exist. Missing provenance
is not evidence that upstream has no releases.

## Toolchain and conventions

- Node.js 18+ and TypeScript ES modules (`.js` suffixes in source imports); Bun is the preferred package manager (`bun.lock`).
- Use the `justfile` recipes for repeatable local checks. Biome formats/lints, Zod checks external data and Vitest tests TypeScript and package contracts.
- Follow **RED → GREEN → REFACTOR** for behavior changes. Write tests for new behavior and for any fixes affecting a public contract.
- Keep secrets out of commits and logs; the pre-commit hook requires Gitleaks and runs `lint-staged`. Never use `as any` to bypass contract validation.
- Use conventional commit messages (`feat(scope):`, `fix(scope):`, `docs:`, `test:`, etc.).

## Architecture and ownership

| Location | Responsibility |
|---|---|
| `src/index.ts`, `src/tools/catalog.ts` | MCP startup/shutdown, discovery, calls and resources |
| `src/sessions/` | Target resolution, lifecycle, identity and operation queue |
| `src/providers/`, `src/diagnostics/` | Transport, core ports, world cache, execution and scoped diagnostics |
| `src/integrations/` | Allowlist loading, manifest/range validation, selection, probes and named read dispatch |
| `systems/<id>/<generation>/`, `modules/<id>/<generation>/` | Independent game-system and module packages |
| `src/config/` | Environment migration, explicit target schemas, credentials and routing IDs |
| `src/foundry/` | Authentication, data types and generic cache/search helpers |
| `src/tools/definitions.ts`, `router.ts`, `handlers/` | Static core contracts, dispatch and provider-independent handlers |
| `tests/integration/`, `tests/live/`, `tests/e2e/` | Native live tests, opt-in provider/catalog checks and browser test tiers |

`src/foundry/client.ts` is a **compatibility re-export**, not the application's shared client. New handlers accept `FoundryCore` from `src/providers/types.ts`. A `FoundrySession` owns one provider, cache, integration manager, generation/identity guards, write settings and pending operations. Different targets may run concurrently; work within a target is serialized.

The [backward compatibility contract](backward-compatibility.md) covers legacy
environment settings, client imports, custom tool contexts and MCP payloads.
Preserve core content and put provenance in `_meta`; capture its session context
before dispatch and verify it again immediately before constructing the response.
`BaseTool` and `ToolRegistry` normalize old `foundryClient` contexts to the same
provider instance. Keep this adapter at the extension boundary.

Supported built-ins are `socketio`, `legacy-rest`, `local-rest-api`, `threehats`
and `rest-api`. The latter requires an explicitly implemented custom
`foundry-mcp-named-v1` endpoint; it is not an alias for ThreeHats. `external`
registers a trusted local provider module, and `composite` combines native core
with a named-read backend. Their capabilities differ, and failed operations do
not switch providers. See the provider guide for each actual upstream contract.
There is no Python runtime or arbitrary JavaScript execution transport.

## Add or change a core MCP tool

1. Add/update its JSON input schema in `src/tools/definitions.ts` and add tests for the contract.
2. Implement the handler under `src/tools/handlers/` using `FoundryCore`, without constructing a new client or changing a global active world.
3. Wire dispatch in `src/tools/router.ts` and test routing/error handling.
4. Register capabilities and read/write classification in `src/foundry/capabilities.ts`, the shared source for discovery and execution. Review target-local provider support in `src/tools/catalog.ts`; unknown operations must fail closed.
5. Keep `src/tools/availability.ts` and its legacy-transport tests consistent with that shared registry. Provider `supportsTool` can narrow real backend support; it does not replace capability/write checks.
6. Cover offline targets, multiple target IDs, disabled writes, capability mismatch, stale generations and result provenance in catalog/session tests.

For resources, update `src/tools/resources.ts` and the corresponding capability/routing logic in `src/tools/catalog.ts` / `src/tools/router.ts`. Public resources are target-qualified (`foundry://targets/<target_id>/actors`); unqualified aliases only work when exactly one target is configured.

## Add a provider or change transport behavior

- Implement `FoundryCore` / `FoundryProvider` from `src/providers/types.ts`. A new trusted backend can export a version-1 `providerPlugin` from an exact local file configured through `external`; no central factory edit is needed. Add a built-in to `factory.ts` only when maintaining it in this repository.
- Validate configuration in `src/config/targets.ts`; a target ID is not a remote world ID or a relay client ID.
- Give each connection its own lifecycle, cache, identity checks, capability set and generation handling. Do not return results from an obsolete connection.
- Use `src/providers/operation-context.ts` at dispatch boundaries: check the originating operation immediately before sending and track the actual local provider request until it settles. Multi-step methods and callbacks must retain the original context; capturing a fresh generation for each send is insufficient.
- Keep the target queue occupied by tracked provider work after an operation failure. Lifecycle replacement may invalidate the old generation, but cannot roll back completed remote steps or prove remote cancellation after a timeout.
- Make connection/authentication stages bounded and abortable, and share cleanup completion across concurrent `close()` calls. Never admit a missing/blank world ID as a session identity.
- Keep external/HTTP execution named and read-only. Supported core document mutations use native Socket.IO. Never replay uncertain writes automatically; report `outcome_unknown` and require inspection.
- Validate mutation acknowledgement envelopes/results before returning success. Update supported journal-page broadcasts and mark cached changes stale when they cannot be applied safely.
- Keep system-specific projections in `systems/<system-id>/<generation>/actor-projection.json`. Pass the target's actual Foundry version to projection/validation helpers; never borrow a descriptor from another generation.
- Add provider, session and protocol regression tests. Live compatibility with a specific Foundry version requires an actual world test; mocked or fake-relay tests cannot establish it.

## Add a system or module integration

1. Put a trusted, self-contained package in `systems/<upstream-id>/<generation>/` or `modules/<upstream-id>/<generation>/`, preserving the exact upstream ID. `npm run create:integration -- --kind module --id example-module --foundry 14` creates an unavailable starting skeleton.
2. Supply `manifest.json` with matching numeric `foundryGeneration`, `README.md`, fixed JS bindings/probes and package tests. Validate the contract using `src/integrations/manifest.ts`.
3. Add the exact ID/location to each intended target's `integrationPackages`. The shared manager loads only that allowlist and dispatches names; it never evaluates package source in the Node request path.
4. Use operation identifiers `system_{id}_{operation}` or `module_{id}_{operation}` inside the compact index/read tools. Never normalize hyphens, merge target schemas or expose arbitrary execution.
5. Implement the corresponding versioned name and `#probe` independently in the provider/backend. Built-in local bridge and ThreeHats APIs do not automatically gain those routes. Advertise reads only when both names, runtime readiness and version bounds agree.
6. Declare Foundry/upstream `minimum`, `maximum` and honest nullable `verified` fields. Record the inspected source separately from live-tested combinations; source review alone leaves experimental verification empty.

The system and module packages keep authored registries, domain handlers and
helper factories under their generation's `src/` directory. Run
`npm run generate:integrations` after editing those sources, then
`npm run check:integrations`. Discovery covers every local package without a
central list of IDs; generators, when supplied, verify deterministic output and
reject drift/orphan files. `npm run test:bindings` discovers Node binding/tooling
tests. Existing system
and Item Piles aliases select their respective packages across generations.
Generated files remain standalone scripts; they are not compiled in the request
path. A hand-authored external package does not require a generator.

`check:integrations` checks local layout, required files, basic metadata, binding
syntax and optional generator drift. Full manifest/schema validation still
belongs to the host's Zod/Ajv checks and Vitest/installed-runtime tests; the basic
checker is not a replacement for those gates. Installing an adapter also does
not install its upstream Foundry package or any external dependencies.

Copying a complete directory makes it eligible for offline package inspection;
runtime loading additionally requires an explicit target allowlist and implemented
provider operation/probe names. Do not import a sibling generation's source.
Refresh/reconnect after configuration changes and inspect selected generations. Legacy flat
packages without generation metadata remain loadable only when not mixed with
numeric variants for the same ID. Test missing/unknown generations, per-target
selection, nonselected broken variants and same-generation name collisions.

Keep system rules separate from administrative document edits. The
[core/system/module selection guide](core-system-module-calls.md) documents
runtime overrides, explicit namespaces and why a failed rule operation must not
fall back to a generic core patch. Call the actual runtime object, without
bypassing module wrappers through a captured prototype.

Runtime package errors must remain local to their package; keep strict loader
validation available through explicit offline discovery and smoke checks. A
closed operation context must not dispatch again from a delayed callback. Include wrapped-output schema tests for local
references, recursive roots and nested resource IDs: validation of the unwrapped
operation result alone does not prove the MCP output contract.

The detailed manifest and binding contract is in [Writing integrations](writing-integrations.md).

## Development and validation

```bash
bun install --frozen-lockfile
just qa                    # Biome, source/scripts/live TypeScript, bindings, Vitest coverage
just build                 # TypeScript -> dist/
bun run smoke              # Installed entry point startup
bun run smoke:dotenv       # dotenv load order
bun run smoke:integrations # Packaged integration payload and contract path
bun run smoke:pack         # npm package in a fresh consumer (requires dependency resolution)
bun run test:item-piles    # Generation check and standalone Node binding contracts
bun run test:systems       # Generation checks and both system binding contracts
bun run check:integrations # Every discovered package and optional generator
bun run test:bindings      # All discovered Node binding/tooling contracts
just docs-check            # TypeDoc check
just antipatterns          # ast-grep scan
```

You may run narrower checks while iterating (`just test`, `just check-types`, `just check-types-scripts`, `just check-types-live`, `just lint`). The live typecheck uses `tsconfig.live.json` without opening a Foundry connection. Before committing, run `just qa` and the relevant build/smoke checks. The regular GitHub test workflow also runs build, script typecheck, Vitest, startup/dotenv/package smoke tests and Biome; not all integration gates are part of that workflow.

### Live tests and evidence boundaries

- `bun run test:integration --project providers-live` exercises explicitly configured read-only targets through `FoundrySessionManager` and `ToolCatalog`. It requires a world pin per target and uses separate `FOUNDRY_LIVE_TARGETS_*` opt-in configuration. With no opt-in it reports a skip; a configured but unavailable target or named read fails. See [Live provider verification](live-verification.md).
- `bun run test:integration --project live` exercises the native authentication/read/write tests against an already running, disposable Foundry world. Set `FOUNDRY_URL` (default port `30001`) and explicit world-user credentials. The server can run directly with Node.js; Docker is optional. These tests attempt restoration in `finally`, verify writes and restores by reading back, and report cleanup failures. An uncertain creation acknowledgement still cannot guarantee rollback.
- `just test-integration-docker --project live` manages the optional test container and forwards the selected project. It needs a local `.env.integration` with the requisite credentials/license. Startup/test failure status survives teardown, and a teardown failure also fails an otherwise successful run. Do not point mutation tests at a production world.
- An unqualified `bun run test:integration` selects all projects, including native mutation tests. Select `providers-live` explicitly for the read-only pass.
- `just test-e2e` runs Playwright; it requires the matching browser/runtime setup.
- `bun run smoke:integrations` tests local package/contract loading, **not** real upstream D&D 5e, PF2e or Item Piles compatibility.
- A successful package smoke test validates shipped assets and runtime paths; it does not substitute for an external Foundry/relay integration test.
- Record commands, versions and actual results. The dated baseline in [the implementation record](../prps/provider-session-integration-overhaul.md) is historical evidence, not proof of the current commit's status.

## API documentation

```bash
just docs
just docs-check
```

TypeDoc output is generated under `build/docs/`. Document public provider contracts and configuration, rather than presenting `FoundryClient` as the production application's sole API.
