# Testing Requirements

The project uses Bun, Just, Vitest and Playwright. Prefer the `justfile` recipes; see [development.md](development.md) and the [Development Guide](../../docs/guides/development.md).

## Tiers

| Tier | Command | Scope |
|---|---|---|
| Unit | `just test` | Vitest: core handlers, provider/session/catalog contracts, offline and fake-I/O cases |
| Type safety | `just check-types`, `just check-types-scripts`, `just check-types-live` | TypeScript source, scripts and live harnesses (separate tsconfigs; no live connections) |
| Quality gate | `just qa` | Biome lint + all three TypeScript checks + integration bindings + Vitest coverage |
| Package smoke | `bun run smoke`, `smoke:dotenv`, `smoke:integrations`, `smoke:pack` | Startup, load order, packaged integration contracts, installed package assets |
| Live providers | `bun run test:integration --project providers-live` | Explicit read-only target configuration through the production session manager and catalog |
| Live native mutations | `bun run test:integration --project live` or `just test-integration-docker --project live` | Authenticated native reads and reversible write checks; requires a disposable launched world |
| Browser E2E | `just test-e2e` | Playwright tests; requires browser and running setup |

The regular repository test workflow runs build, script typechecking, Vitest, startup/dotenv/package smoke checks and Biome. Do not assume that it performs the relay or live Foundry tiers. Add tests to the relevant tier whenever a feature changes.

## Architecture-specific coverage

- Different `target_id` values must not share mutable world data, credentials or integration state; identical upstream document IDs must remain isolated.
- `ToolCatalog` must apply consistent rules in `tools/list` and `tools/call`. Test offline targets, unavailable capabilities, single/multiple target ambiguity, read-only configuration, conflicting integration schemas and target-qualified resources.
- Providers must reject stale generations and world/origin changes. A lost write response is `outcome_unknown`, not permission to retry.
- Test runtime probes, JSON Schema validation, arbitrary source-ID preservation, named dispatch, explicit package allowlists, missing packages and manager cleanup.
- Test native Socket.IO `modifyDocument` and rejection of HTTP/runtime mutations. Test local bridge and ThreeHats against their separate real-shaped HTTP contracts; remote APIs are not interchangeable.
- Cache/query behavior includes incremental document broadcasts, explicit refresh, world-content search and plain-text excerpts.
- Cover both single v13-style acknowledgements and v14 `{ results: [...] }` acknowledgements, including errors in side-effect responses and `modifyDocumentBatch` broadcasts.
- Optional legacy REST augmentation belongs to one Socket.IO target. Cover read fallback and bridge cooldowns without changing another target's capabilities, credentials or write path.
- Verify packaged imports and adapter bindings from a working directory outside the checkout.
- Keep source tests (`src/**/__tests__`), package tests (`systems/*/tests/`, `modules/*/tests/`) and live tests (`tests/integration/`, `tests/live/`) independent.

## Live Foundry tier

- `tests/integration/setup.ts` supplies the existing Socket.IO connection helper.
- `tests/integration/global-setup.ts` **waits** for the configured server's join endpoint (`FOUNDRY_URL`, default port `30001`); it does not start Foundry. Node.js and Docker installations use the same tests.
- The preflight uses bounded requests and manual redirects. A setup page is not a ready world, and a join response is only reachability evidence; tests must authenticate and read the launched world's data.
- The `live` project in `vitest.integration.config.ts` owns that global setup and requires explicit world credentials (`FOUNDRY_USERNAME` or `FOUNDRY_USER_ID`, plus `FOUNDRY_PASSWORD`). The separate `parity` project reads its own environment, has no global setup and skips when its prerequisites are missing; selecting it alone must not wait for the `30001` server.
- The separate `providers-live` project uses only `FOUNDRY_LIVE_TARGETS_FILE` or `FOUNDRY_LIVE_TARGETS_JSON`, requires a world pin even for one target, rejects write-enabled targets, and skips explicitly without opt-in. Configured targets that fail identity, readiness or operation checks must fail. Ordinary `FOUNDRY_TARGETS_*` configuration does not opt into live tests. See the [live verification guide](../../docs/guides/live-verification.md).
- For container runs, use `just test-integration-docker`. The local `.env.integration` file (copy from `.env.integration.example`) needs your Foundry license and download credentials. Compose interpolation and `env_file` are different; shell-only variables may not reach the container.
- `docker-compose.test.yml` pins Foundry's image tag and `FOUNDRY_VERSION`. Change both together. A local override is read from the shell by Compose, not from the container `env_file`.
- `src/__tests__/foundry-version-pins.test.ts` checks those two defaults. Compose interpolation does not read `env_file`, and an explicit `environment` entry takes precedence over it.
- The container uses transient storage and may start without an active world. Authenticating into a world requires world bootstrap.
- Mutation integration tests require an appropriate GM/owner and a disposable world. They attempt restoration in `finally` blocks and verify state by reading it back; cleanup failures are test failures. Skip explicitly when a fixture cannot be restored through the public API, including null initiative/turn values. A lost creation acknowledgement can leave an unknown outcome, so these tests do not guarantee rollback after a transport failure. Never replay an uncertain creation.
- The old bridge's compendium endpoint may not exist in your local bridge setup. A relay fake is not a live ThreeHats compatibility test.

## Evidence and release claims

Local unit tests, the fake relay, and smoke/package tests verify source contracts and packaging, **not** live upstream API or Foundry-version support. Only update `compatibility.tested` for system/module integrations after actually testing the stated combination, and record version, commands, outcomes and known limitations. The [overhaul implementation record](../../docs/prps/provider-session-integration-overhaul.md) contains dated baseline evidence rather than a guarantee about subsequent commits.
