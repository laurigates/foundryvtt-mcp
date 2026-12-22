# `scripts/` Is Type-Checked Separately — Still Smoke-Run It

`tsconfig.json` includes only `src/**/*`, so `bunx tsc --noEmit` and
`just check-types` say nothing about `scripts/`. A second project,
`tsconfig.scripts.json`, covers `scripts/**/*` (#266, #273):

- `just check-types-scripts` runs it, and `just qa` includes it;
- `.github/workflows/test.yml` runs it in the "Type-check scripts" step.

## What it still misses

- **Runtime behaviour.** Prompts, network calls, exit codes and output are not
  types. When you edit a script, run it (`bun run <script>` or
  `bunx tsx scripts/<x>.ts`) before trusting it.
- **The `.js` scripts** (`smoke-test.js`, `smoke-dotenv.js`, `smoke-pack.js`).
  `allowJs` includes them, but `checkJs` is off, so their bodies are not checked.
- **`tests/` and `*.test.ts`.** Neither project includes them; Vitest strips
  types without checking them.

## Why the second project exists (PR #193)

`scripts/test-connection.ts` shipped two bugs through a green `just qa` and CI
while `scripts/` was unchecked: a call to `client.connectWebSocket()`, which does
not exist (it is `connect()`), and a read of `config.foundry.useRestModule`,
which is not in the config type and was silently `undefined`. Only
`bun run test-connection` surfaced them; the second project now catches both
kinds at check time.
