# Project: foundryvtt-mcp

Model Context Protocol (MCP) server bridging AI assistants with FoundryVTT tabletop gaming software.

## Tech Stack

- **Language**: TypeScript (ES modules, `.js` imports for MCP SDK compatibility)
- **Runtime**: Node.js (Bun as package manager)
- **Test**: Vitest (unit + integration), Playwright (E2E)
- **Lint/Format**: Biome (linting + formatting)
- **Validation**: Zod schemas

## Essential Commands

```bash
just qa                # Lint, TypeScript (src + scripts), bindings and Vitest coverage
bun run build          # Compile TypeScript
bun run dev            # Development mode with hot reload
bun test               # Unit tests (Vitest)
bun run test:integration # Integration tests (needs :30001 container + .env.integration — prefer `just test-integration-docker`)
bun run test:e2e       # E2E tests (Playwright, headless)
bun run lint           # Lint code (Biome)
bun run lint:fix       # Auto-fix lint issues
bun run format         # Format code (Biome)
bun run test-connection # Test MCP→FoundryVTT connection
```

## Architecture

### Data Flow

1. MCP discovery and calls use `src/tools/catalog.ts`.
2. The catalog resolves `target_id` through `src/sessions/`.
3. Core handlers consume the target's `FoundryCore` provider interface.
4. Explicitly allowed system/module packages declare schemas and named reads.
   The integration manager dispatches operation/probe names through that target's
   execution provider; no binding source is transported.
5. Responses include target and session provenance.

### Key Modules

| Module | Path | Purpose |
|--------|------|---------|
| Providers | `src/providers/` | Core port, per-instance cache, transport and execution backends |
| Sessions | `src/sessions/` | Target routing, independent lifecycle, identity and generation checks |
| Integrations | `src/integrations/` | Explicit package loader, compatibility and named operation availability |
| Systems/modules | `systems/`, `modules/` | Separate packages: bindings, probes, manifests and READMEs |
| Auth | `src/foundry/auth.ts` | 4-step Socket.IO authentication |
| Config | `src/config/index.ts`, `src/config/targets.ts` | Validated environment and target configuration |
| Tools | `src/tools/definitions.ts` | MCP tool schemas |
| Catalog | `src/tools/catalog.ts` | Unified discovery, target routing and dispatch |
| Types | `src/foundry/types.ts` | FoundryVTT entity interfaces |

### Provider implementation on this feature branch

Providers are selected explicitly per target: `socketio`, `legacy-rest`,
`local-rest-api`, `threehats`, custom `rest-api`, `external`, or `composite`.
The local bridge and ThreeHats have separate real HTTP contracts and capabilities.
A custom named endpoint requires a declared contract, explicit path and operation
allowlist; it is not assumed to exist in either upstream project. External
provider plugins load only from explicit trusted local files and create separate
instances for every target. `providerDetails` makes the selection visible.

A native target may add historical REST read augmentation with paired `restUrl`
and `restApiKey`. A composite instead has explicit native `core` and chosen
`execution` backends, and requires both to identify the same world. Operations
never change target or replay an uncertain mutation automatically.

Without explicit target configuration, legacy environment settings become one
target. `resolveTransportPlan` selects native Socket.IO by default, Socket.IO
with the optional bridge when `FOUNDRY_API_KEY`, `FOUNDRY_REST_URL` and native
credentials are present, and the historical `legacy-rest` provider for a key
without that complete combination. `FOUNDRY_PROVIDER` selects a provider
explicitly. ThreeHats uses separate `FOUNDRY_REST_RELAY_URL`,
`FOUNDRY_REST_API_KEY` and `FOUNDRY_REST_CLIENT_ID` settings.
`USE_REST_MODULE` remains a no-op.

`src/foundry/client.ts` is only a compatibility export. Application code uses
provider interfaces. See [ADR-011](docs/adrs/0011-provider-session-integration-overhaul.md),
[ADR-016](docs/adrs/0016-explicit-read-providers.md)
and the [configuration guide](docs/guides/providers-and-targets.md).

**Tool availability is target-scoped.** `src/tools/catalog.ts` is authoritative
for MCP discovery, dispatch, resources and schema conflicts. It checks target
readiness, actual provider capabilities, tool-specific support and target-local
writes. Local text helpers remain available independently of the game system. A tool may be listed because one configured target supports it but
remain unavailable for a different target; every call is rechecked.

`src/tools/availability.ts` is retained for transport-only compatibility helpers and
tests, **not** used as the multi-target MCP gateway. The catalog exposes at most
33 core tools, five management tools, `list_operations` and `read_operation`.
The operation index is target-scoped and paginated; there is no generic mutation
dispatcher or old individual-adapter tool alias. Management discovery remains
available offline; resources are target-qualified.

Write operations require the target's `writeEnabled`, native Socket.IO capability
and Foundry permissions. Document writes use authenticated `modifyDocument` only.
HTTP and external runtime providers reject writes. Unknown outcomes are never
replayed or failed over automatically.

Runtime packages default to an empty identity/location allowlist. Their Foundry
and upstream ranges gate only optional integrations; core reads and native write
validation remain independent. Standard local bridge/ThreeHats APIs do not yet
implement packaged adapter names/probes, so those operations stay unavailable.
Keep `verified:null` and `tested:[]` until a matching live test is actually run.

See [capabilities](docs/guides/capabilities.md),
[development](docs/guides/development.md) and
[write protocol](.claude/rules/foundry-write-protocol.md).
### Transport and availability on upstream main

`src/foundry/transport.ts` (`resolveTransportPlan`) picks one of three modes
from configuration alone (empty values count as unset); the design is
[ADR-011](docs/adrs/0011-dual-mode-transport.md):

- **`socket`** (default, no `FOUNDRY_API_KEY`): authenticates with
  `FOUNDRY_USERNAME`/`FOUNDRY_PASSWORD` and loads the live `worldData` cache.
- **`dual`** (`FOUNDRY_API_KEY` + `FOUNDRY_REST_URL` + Socket.IO credentials):
  Socket.IO stays primary; the REST bridge
  ([laurigates/foundryvtt-local-rest-api](https://github.com/laurigates/foundryvtt-local-rest-api),
  module + Node bridge server on `:3030`) augments it with prepared dnd5e values,
  Foundry's dice engine, compendium search, logs and system health. A failed
  bridge call falls back to the Socket.IO answer; `connect()` never fails
  because of the bridge. A transport failure pauses the whole bridge, a 5xx
  (e.g. no GM browser client) pauses that capability, both for 30 s; a 4xx
  pauses nothing. The bridge fixes the prepared values and the
  diagnostics/compendium routes depend on (foundryvtt-local-rest-api#8, #6)
  shipped in its v2.1.0; dual mode was checked by hand against a live world
  on 2026-11-26 (see `docs/guides/capabilities.md`).
- **`rest`** (deprecated: the key without Socket.IO credentials, or without
  `FOUNDRY_REST_URL`): the old REST-only *mode* (the bridge itself is current;
  only using it as the sole transport is deprecated) against `FOUNDRY_URL`, with a
  startup warning. It probes the bridge's authenticated `/api/world`
  (`probeRestModule()` in `src/foundry/rest-probe.ts`); `/api/status` is served
  unauthenticated by Foundry core, so it proves neither the module nor the key.
- `USE_REST_MODULE` (seen in some `.env`/example files) is **not read** by
  `src/config/index.ts` — it is a no-op.

**One table decides sources and tool exposure**: `src/foundry/capabilities.ts`
lists, per capability, the sources that can serve it and the preferred one, and
maps every tool to its capabilities. `src/tools/availability.ts` derives
`tools/list` and the CallTool gate from it; `FoundryClient` routes reads with it.
Write tools are offered only where Socket.IO is connected **and**
`FOUNDRY_WRITE_ENABLED=true`. A direct `CallTool` for a hidden tool is rejected
with a reason naming the actual cause; a name absent from the table falls
through to the router's "Unknown tool" error. The per-mode result is recorded in
`docs/guides/capabilities.md` and pinned by
`src/tools/__tests__/capability-matrix.test.ts`; field differences between the
transports are `KNOWN_GAPS` in `src/foundry/parity.ts`.

## Architecture boundaries (read before proposing a design change)

Decisions, not gaps. Each links the ADR that owns it; a change to one starts
as a new ADR, discussed in an issue, before code.

- **Two canonical transports.** Socket.IO to Foundry is primary and carries
  every write; [laurigates/foundryvtt-local-rest-api](https://github.com/laurigates/foundryvtt-local-rest-api)
  is the augment in dual mode. The bridge is **not** legacy: only the
  REST-only *mode* is deprecated. Third-party relays are not a supported
  transport. [ADR-011](docs/adrs/0011-dual-mode-transport.md).
- **Writes only over Socket.IO `modifyDocument`**, behind
  `FOUNDRY_WRITE_ENABLED=true`. Never over REST.
  [ADR-011](docs/adrs/0011-dual-mode-transport.md),
  [ADR-010](docs/adrs/0010-mutation-api-conventions.md),
  `.claude/rules/foundry-write-protocol.md`.
- **No arbitrary JavaScript.** Code that must run inside Foundry is a named
  operation in a companion Foundry module, answered under the bridge's
  response contract
  ([bridge ADR-0003](https://github.com/laurigates/foundryvtt-local-rest-api/blob/main/docs/adrs/0003-response-contract.md),
  [ADR-0006](https://github.com/laurigates/foundryvtt-local-rest-api/blob/main/docs/adrs/0006-named-operations-only.md)).
  No `/execute-js`-style route, not even as an opt-in.
  [ADR-015](docs/adrs/0015-extension-boundaries.md).
- **One capability table.** New tools and extension operations are entries in
  `CAPABILITY_SOURCES` / `TOOL_CAPABILITIES` (`src/foundry/capabilities.ts`);
  availability and the parity tripwires derive from it. No parallel provider
  or availability layer. [ADR-015](docs/adrs/0015-extension-boundaries.md).
- **Node only.** TypeScript on Node, bun as package manager; no Python or
  other runtime dependency. [ADR-015](docs/adrs/0015-extension-boundaries.md).
- **Extension packages**: allowlisted in configuration (no directory
  auto-discovery), Foundry-style `minimum`/`verified`/`maximum` ranges for the
  Foundry generation and the upstream package, `verified` only for a build
  actually run, no silent fallback to another generation, one shared strict
  schema validator. [ADR-015](docs/adrs/0015-extension-boundaries.md).
- **Foundry v13 and v14 both supported** by accepting both wire shapes.
  [ADR-014](docs/adrs/0014-foundry-v13-v14-wire-shapes.md).
- **dnd5e derived values**: compute only what is exact from source data; the
  bridge supplies prepared values. [ADR-012](docs/adrs/0012-derived-values-from-source-data.md).
- **Small PRs, one concern each**, against current `main`; see
  [CONTRIBUTING.md](CONTRIBUTING.md).

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `FOUNDRY_URL` | Single native/legacy target | FoundryVTT server URL |
| `FOUNDRY_USERNAME` | Native authentication | FoundryVTT user |
| `FOUNDRY_PASSWORD` | Native authentication | FoundryVTT password |
| `FOUNDRY_USER_ID` | No | Bypass username→ID resolution |
| `FOUNDRY_API_KEY` | No | Historical `/api/*` bridge key; paired with `FOUNDRY_REST_URL` and native credentials, augments the single Socket.IO target |
| `FOUNDRY_REST_URL` | No | Historical bridge URL; a key without this URL or native credentials retains `legacy-rest` |
| `FOUNDRY_WRITE_ENABLED` | No | Legacy single-target write opt-in; explicit targets use their own `writeEnabled` (default `false`) |
| `FOUNDRY_PROVIDER` | No | Select `socketio`, `legacy-rest`, `local-rest-api`, `threehats`, custom `rest-api` or `composite`; external providers use JSON |
| `FOUNDRY_REST_RELAY_URL` / `FOUNDRY_REST_API_KEY` / `FOUNDRY_REST_CLIENT_ID` | Relay | ThreeHats/custom named endpoint settings, distinct from `FOUNDRY_API_KEY` |
| `LOG_LEVEL` | No | `debug` for verbose output |
| `FOUNDRY_TIMEOUT` | No | Request timeout (ms, default 10000) |
| `FOUNDRY_TARGETS_FILE` / `FOUNDRY_TARGETS_JSON` | No | Mutually exclusive explicit target configuration; `FOUNDRY_URL` is not required when used |

## Rules

See `.claude/rules/` for detailed guidelines:
- `development.md` — TDD workflow, commit conventions, build commands
- `testing.md` — Test tiers (unit, integration, E2E) and requirements
- `foundry-write-protocol.md` — target providers, optional REST read augmentation and the native write protocol and named read boundaries
- `document-management.md` — Document detection and organization
- `release-pipeline.md` — release-please and npm publishing
- `esm-entrypoint-env-loading.md`, `scripts-typecheck-gap.md` — known build traps

Architecture decisions: [`docs/adrs/`](docs/adrs/README.md) (ADR-001..006 in
`docs/blueprint/adrs/`).

## Reference

- [FoundryVTT API](https://foundryvtt.com/api/)
- [Playwright Docs](https://playwright.dev/docs/intro)
- [MCP SDK](https://modelcontextprotocol.io/docs)
