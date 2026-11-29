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

### Authentication & transport selection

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
[ADR-015](docs/adrs/0015-explicit-read-providers.md)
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

## Reference

- [FoundryVTT API](https://foundryvtt.com/api/)
- [Playwright Docs](https://playwright.dev/docs/intro)
- [MCP SDK](https://modelcontextprotocol.io/docs)
