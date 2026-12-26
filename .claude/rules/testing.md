# Testing Requirements

This project uses **bun** + **`just`** (see `development.md` for the full
command reference). Prefer the `just` recipes — they are what CI runs, keeping
local/CI parity.

## Tiers

| Tier | Command | Scope |
|------|---------|-------|
| Unit | `just test` (`bun run test`) | Pure logic, handlers, client methods with mocked I/O. New functions require unit tests; `just test-coverage` for coverage. |
| Integration | `bun run test:integration` | `tests/integration/**` against a **live** FoundryVTT (`docker-compose.test.yml`, port 30001). Real Socket.IO auth + worldData. |
| E2E | `just test-e2e` (`bun run test:e2e`) | Playwright smoke specs (`tests/e2e/**`). |
| Mutation | `just mutation` (`bun run test:mutation`) | Stryker changes `src/` in small ways and lists each change no unit test catches; `--mutate <file>` for one file. CI runs it weekly (`mutation.yml`) and fails below `break` in `stryker.config.json`. |
| Gate | `just qa` | biome + `tsc` + unit Vitest — run before committing. |

## Integration tier (live FoundryVTT)

- Connects through the shared helper `tests/integration/setup.ts`
  (`createConnectedClient`) in Socket.IO mode (`FOUNDRY_USERNAME`/`FOUNDRY_PASSWORD`).
- The Foundry build under test is pinned **twice** in `docker-compose.test.yml`
  — the `image:` tag and `FOUNDRY_VERSION` — and the env var is the one that
  decides what installs. Move both together: `renovate.json` groups both pins
  into one approval-gated PR, and `src/__tests__/foundry-version-pins.test.ts`
  fails unless the tag equals the `FOUNDRY_VERSION` default. To override for
  one run, export `FOUNDRY_VERSION` in the shell; setting it in
  `.env.integration` does nothing, because compose interpolation never reads
  an `env_file:` entry and the `environment:` block overrides it regardless.
- `tests/integration/global-setup.ts` only **waits** for the container at
  `:30001` — it does **not** start it. It belongs to the `live` project in
  `vitest.integration.config.ts`; the `parity` project
  (`parity.integration.test.ts`, against the harness on `:30000`) has no global
  setup and skips itself unless its environment is complete, so running that
  file alone never waits for the container.
- The `live` project connects to `FOUNDRY_TEST_URL`, default
  `http://localhost:30001`, resolved in `tests/integration/target.ts` for both
  the global setup and the specs. It must be a local URL. `FOUNDRY_URL` is
  ignored there, because an `.env` may point it at a real server and the
  mutation specs write (#331); only the `parity` project reads it.
- **Running it:** needs (a) `.env.integration` (copy from
  `.env.integration.example` — the file is gitignored and ships only as the
  `.example`) holding a real `FOUNDRY_LICENSE_KEY` and your real foundryvtt.com
  `FOUNDRY_USERNAME`/`FOUNDRY_PASSWORD`, which the felddy container uses to
  download Foundry. All three must be in that file: a shell export or a project
  `.env` does not reach the container (issue #251). It also needs (b) the ephemeral test
  container up on `:30001`. Use **`just test-integration-docker`** (wraps `bun
  run test:integration:docker`: `docker-compose.test.yml up --wait` → run suite
  → `down -v`). Plain `just test-integration` assumes the `:30001` container is
  already running and otherwise blocks ~120s before failing in global-setup.
- The test container uses tmpfs `/data` + `CONTAINER_PRESERVE_CONFIG=false`, so
  it starts world-less; Socket.IO auth specs need a bootstrapped world (still
  manual — the CI wiring for this tier is gated on `FOUNDRY_*` secrets, issue #183).
- **Write-tool tests** (`mutations.integration.test.ts`) exercise the
  `modifyDocument` write protocol: they require `writeEnabled: true` and a world
  **GM** user, target an actor with a mutable attribute, and **revert every
  mutation**. When no mutable actor / world is available they `ctx.skip()`
  rather than fail — matching the live-world precondition of the other
  integration specs.
- The bridge/REST path is **read-only**. `search_compendium` goes through its
  `GET /api/compendium/search` (bridge v2.1.0+); the `parity` project covers it,
  because the `:30001` test container has no bridge.
- CI runs this tier only once the `FOUNDRY_*` secrets are configured (issue #183).

## Coverage areas

- Tool handlers (read **and** write) and the Socket.IO `modifyDocument` protocol
  (see `foundry-write-protocol.md`)
- Authentication (4-step Socket.IO join) and connection lifecycle
- `foundry://` resource URIs and tool/contract schemas
- World-data caching and querying
