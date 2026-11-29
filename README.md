# FoundryVTT MCP Server

![FoundryVTT MCP — AI assistants at your virtual tabletop](docs/assets/banner.webp)

## Provider and integration overhaul

This branch introduces target-scoped providers for all MCP access, independent
connections to multiple Foundry worlds, and JavaScript integrations in separate
`systems/<id>/<foundry-generation>/` and `modules/<id>/<foundry-generation>/`
directories. Each generation has a self-contained package. Exact upstream IDs are preserved in operation
keys: `system_{id}_{operation}` and `module_{id}_{operation}`. Optional operations
use a compact `list_operations` index and `read_operation` dispatcher. Existing environment
configuration is converted into one target; explicit multi-target calls use `target_id`.

- [Providers and target configuration](docs/guides/providers-and-targets.md)
- [Development guide and project handoff](docs/guides/development.md)
- [Backward compatibility and migration boundaries](docs/guides/backward-compatibility.md)
- [Writing system and module integrations](docs/guides/writing-integrations.md)
- [Choosing core, system and module calls](docs/guides/core-system-module-calls.md)
- [Current provider and named-operation decisions](docs/adrs/0015-explicit-read-providers.md)
- [Original overhaul rationale (partly superseded)](docs/adrs/0011-provider-session-integration-overhaul.md)
- [Current revision and verification record](docs/discussions/provider-revision-2026-11-29.md)
- [Earlier implementation record](docs/prps/provider-session-integration-overhaul.md)
- [Example target configuration](examples/targets.example.json)

Available integrations are listed in the [module bridge catalog](docs/bridges/modules.md)
and [system bridge catalog](docs/bridges/systems.md). These catalogs record adapter
versions, upstream source references, Foundry requirements and verification
status, and link to each package's README for installation, operations and examples.
The integration support and maintenance scope starts at **Foundry VTT 13,
inclusive**; earlier generations are outside that scope. The loader selects the
package matching the connected target's generation, then applies its upstream
version and capability checks. A missing generation remains unavailable; the
server does not borrow another generation's adapter. Individual package gates
and actually tested combinations are documented separately. The host is Node-only. Packages contain reference bindings and schemas; runtime
calls send names and JSON arguments to independently implemented backend handlers.
Current standard local bridge and ThreeHats APIs do not implement the shipped
package names and probes, so those operations remain unavailable with an explanation.

To add an external integration, install its complete package and explicitly
allow its identity and location in the target's `integrationPackages`. No central
registration table is required; newly copied packages do not activate automatically.
See [installing and creating adapters](docs/guides/writing-integrations.md#install-a-third-party-adapter)
for the package contract, validation commands and migration from the older layout.

Provider lifecycles keep delayed multi-step calls bound to their original
session; interrupted mutations can still have unknown remote outcomes and are
never replayed automatically. A composite target requires both its native and
execution connections. See the provider guide for freshness, shutdown and failure
semantics, and the dated verification record for the checks actually performed.

[![npm version](https://img.shields.io/npm/v/foundryvtt-mcp)](https://www.npmjs.com/package/foundryvtt-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A [Model Context Protocol](https://modelcontextprotocol.io/) (MCP) server that integrates with FoundryVTT, allowing AI assistants to interact with your tabletop gaming sessions through natural language.

## Features

- **Dice Rolling** — dice terms and numeric modifiers; available syntax depends on the provider
- **Data Querying** — actors, world items, scenes, journals, users and combat; provider-specific compendium access through the local bridge.
- **Game State Mutations** — opt-in tools for actor attributes, owned items, journals, tokens and combat (target-local write enablement, native Socket.IO capability and Foundry permissions required).
- **Content Helpers** — locally generated NPC and loot *text*; `lookup_rule` is a placeholder, not a rules database.
- **World Search** — searches names and selected narrative content in actors, items, scenes and journals, with plain-text match excerpts
- **Live Connection** — Socket.IO loads the active world, follows document updates and provides a `refresh_world_data` tool to re-synchronize the cached snapshot.
- **MCP Resources** — target-qualified `foundry://targets/<target_id>/...` URIs; unqualified aliases remain available with one configured target.
- **Target-scoped providers** — choose `socketio`, `local-rest-api`, `threehats`, a declared custom `rest-api`, an `external` provider plugin, or explicit `composite`; historical `legacy-rest` remains available. `FOUNDRY_API_KEY` is the local/legacy bridge key; relay keys and per-target write permissions are separate. See the [provider guide](docs/guides/providers-and-targets.md).
- **Optional REST read augmentation** — a Socket.IO target can also use the [historical REST bridge](https://github.com/laurigates/foundryvtt-local-rest-api) for prepared actor values, Foundry's dice engine, compendium search and diagnostics. Native writes and the world cache stay on that target's Socket.IO connection; see [bridge configuration](docs/guides/configuration.md#optional-rest-bridge-augment).
- **System and module bridges** — explicitly allowed packages with named read contracts, a compact operation index and generation/version checks. The selected backend must implement their handlers and probes.

See the **[MCP capability matrix](docs/guides/capabilities.md)** for the complete tool, resource and mode inventory (the canonical source for counts is [`src/tools/definitions.ts`](src/tools/definitions.ts) and [`src/tools/resources.ts`](src/tools/resources.ts)). For remote installations, see the [Linux server / local MCP client guide](docs/guides/remote-linux.md).

## Quick Start

### Prerequisites

- Node.js 18+ (or [Bun](https://bun.sh/))
- FoundryVTT server running with an active world
- MCP-compatible AI client (Claude Desktop, Claude Code, VS Code, etc.)

### Recommended: Create a Dedicated API User

It is recommended to create a separate FoundryVTT user account for the MCP server rather than using your own GM or player account. This provides better security and auditability.

**In FoundryVTT:**
1. Go to **Configuration** → **User Management**
2. Click **Create User**
3. Set a username (e.g., `mcp-api`) and a strong password
4. Assign the **Assistant GM** role (needed to read world data and roll dice)
5. Use this account's credentials in your MCP configuration

**Benefits:**
- Chat messages and actions from the MCP server are clearly attributed to a separate user
- You can revoke access by disabling the API user without affecting your own account
- Limits blast radius if credentials are ever exposed

### Installation

For the **published package** (which may not yet include this branch's overhaul), run without cloning:

```bash
bunx foundryvtt-mcp
```

Or with npx:

```bash
npx -y foundryvtt-mcp
```

### Client Configuration

#### Claude Desktop / Claude Code

Add to your MCP configuration (`claude_desktop_config.json` or `.mcp.json`):

```json
{
  "mcpServers": {
    "foundryvtt": {
      "command": "bunx",
      "args": ["foundryvtt-mcp"],
      "env": {
        "FOUNDRY_URL": "http://localhost:30000",
        "FOUNDRY_USERNAME": "your_username",
        "FOUNDRY_PASSWORD": "your_password"
      }
    }
  }
}
```

#### VS Code

Add to your VS Code MCP settings:

```json
{
  "servers": {
    "foundryvtt": {
      "command": "bunx",
      "args": ["foundryvtt-mcp"],
      "env": {
        "FOUNDRY_URL": "http://localhost:30000",
        "FOUNDRY_USERNAME": "your_username",
        "FOUNDRY_PASSWORD": "your_password"
      }
    }
  }
}
```

To use and test **this overhaul branch** rather than the published package, follow the [branch checkout instructions](docs/guides/providers-and-targets.md#run-the-overhaul-branch).

### Development Setup

For local development or contributing (this example clones the upstream source; see [Running a fork checkout](docs/guides/integration.md#running-a-fork-checkout) to use your own branch):

```bash
git clone https://github.com/laurigates/foundryvtt-mcp.git
cd foundryvtt-mcp
bun install
bun run setup-wizard
```

The setup wizard will detect your FoundryVTT server, test connectivity, and generate your `.env` configuration.

To configure manually, see the [Configuration Guide](docs/guides/configuration.md).

## Environment Variables

The following credentials configure the legacy single-target mode. For explicit
providers, relay credentials, and several worlds, use the
[target configuration guide](docs/guides/providers-and-targets.md).

| Variable | Required | Description |
|----------|----------|-------------|
| `FOUNDRY_URL` | Single native/legacy target | FoundryVTT server URL (e.g., `http://localhost:30000`) |
| `FOUNDRY_USERNAME` | Native authentication | FoundryVTT user account |
| `FOUNDRY_PASSWORD` | Native authentication | FoundryVTT user password |
| `FOUNDRY_USER_ID` | No | Bypass username-to-ID resolution |
| `FOUNDRY_API_KEY` | No | Historical `/api/*` bridge key; with `FOUNDRY_REST_URL` and native credentials, augments the single Socket.IO target |
| `FOUNDRY_REST_URL` | No | Historical bridge URL (e.g. `http://localhost:3030`); without this URL or native credentials, a key retains `legacy-rest` |
| `FOUNDRY_PROVIDER` | No | Explicit `socketio`, `legacy-rest`, `local-rest-api`, `threehats`, custom `rest-api`, or `composite`; external plugins use target JSON |
| `FOUNDRY_TARGETS_FILE` | No | JSON configuration for one or several explicit targets |
| `FOUNDRY_TARGETS_JSON` | No | Inline alternative to `FOUNDRY_TARGETS_FILE` |
| `FOUNDRY_WRITE_ENABLED` | No | Enable game-state mutations — `true` required for the write tools (default: `false`) |
| `LOG_LEVEL` | No | `debug`, `info`, `warn`, or `error` (default: `info`) |
| `FOUNDRY_TIMEOUT` | No | Request timeout in ms (default: `10000`) |

## Usage

Ask your AI assistant things like:

- "Roll 1d20+5 for an attack roll"
- "Find actors named goblin"
- "What's the current combat initiative order?"
- "Find actors, items or scenes with dragon in their name"
- "Generate a random NPC merchant"

## Available Tools

The catalog exposes operations supported by at least one connected target.
Calls with multiple configured targets must specify `target_id`. Use
`list_targets`, `get_target_status`, `list_modules`, and `list_systems` to inspect
availability; `reconnect_target` recovers an individual configured connection.

### Data Access

- `search_actors` — find characters, NPCs, monsters
- `get_actor_details` — detailed character information
- `search_items` — find equipment, spells, consumables
- `search_compendium` — search enabled compendium packs by name/metadata (**requires the REST bridge**)
- `get_scene_info` — current scene details
- `search_journals` — search notes and handouts
- `get_journal` — retrieve a specific journal entry
- `get_users` — list users, roles, and live online status
- `get_combat_state` — combat state and initiative order
- `get_chat_messages` — recent chat history

### Write Operations (require target-local write enablement)

Game-state mutations are **disabled by default**. Native operations use Socket.IO
`modifyDocument`; HTTP runtime providers do not perform document writes.
The native connection user needs the appropriate permissions. Set
`FOUNDRY_WRITE_ENABLED=true` in legacy single-target configuration, or
`writeEnabled: true` on the individual explicit target.

- `start_combat` — begin a new encounter, seeding combatants from tokens (does
  not check for an existing combat — calling it during an active one creates a
  second encounter)
- `next_turn` — advance the active combat to the next turn (wraps to the next round)
- `end_combat` — end (delete) the active combat encounter
- `set_initiative` — set a combatant's initiative in the active combat, moving the
  turn marker with the acting combatant if the reorder shifts them
- `move_token` — move a token to new x/y coordinates on its scene
- `apply_status_effect` — apply or remove a status condition (e.g. prone, stunned) on a token's actor
- `update_actor_attributes` — patch an actor's `system` attributes (HP, currency, spell slots, …)
- `create_actor_item` — add an inline item to an actor
- `update_actor_item` — apply a JSON merge patch to an actor's item
- `delete_actor_item` — remove an item from an actor
- `create_journal_entry` — create a journal entry with one or more text pages
  (GM-only by default; pass `visibility` to let players read it)

### World

- `search_world` — search names and selected narrative fields across actors, items, scenes and journals
- `get_world_summary` — overview of the current world state
- `refresh_world_data` — reload world data from FoundryVTT; needed after a dropped
  connection, whose missed updates are never replayed into the cache

### Game Mechanics

- `roll_dice` — roll dice; dice terms (`NdS`) and whole numbers joined by `+`/`-`, with
  unsupported notation (`4d6kh3`, `1d20r1`, `*`) rejected rather than dropped.
  Additional notation depends on the provider: native local rolling is limited,
  while the local bridge uses Foundry's dice engine. A custom named endpoint
  supports remote rolling only if it implements `core.roll_dice`; ThreeHats does
  not expose this tool through the current provider. parentheses require that remote engine
  and are rejected by the native local roller
- `lookup_rule` — **stub**: returns a templated placeholder, consults no rules source

### Content Generation

These existing local demonstration helpers remain available on any game system
and while targets are offline. Their generated content is D&D-oriented; they do
not become another system's rules implementation. The [system bridge catalog](docs/bridges/systems.md#core-text-demonstrations)
records their availability and limitations. They do not implement game rules.

- `generate_npc` — generate NPC text (not written to the world)
- `generate_loot` — generate treasure text from a challenge rating (not written to the world)

### Diagnostics (availability depends on the selected provider)

- `get_recent_logs` — retrieve filtered FoundryVTT logs
- `search_logs` — search logs by pattern, listing the matching entries
- `get_system_health` — server health status with versions, user/module counts, memory
  and log error counts (no CPU or disk metrics)
- `diagnose_errors` — **stub**: returns a fixed "no errors detected" summary
- `get_health_status` — comprehensive health diagnostics; flags the world snapshot when
  the cache has stopped following live changes

## Available Resources

With multiple targets, use `foundry://targets/<target_id>/<path>`, for example
`foundry://targets/campaign-a/actors`. The aliases below are listed and accepted
when exactly one target is configured and ready. Resource availability follows
provider capabilities. Core tool results preserve their existing content; target
and session information is added in `_meta`.

- `foundry://actors` — up to 100 actor summaries and IDs, plus the total count
- `foundry://items` — up to 100 item summaries and IDs, plus the total count
- `foundry://scenes` — all scenes
- `foundry://scenes/current` — current active scene
- `foundry://journals` — all journal entries
- `foundry://users` — online users
- `foundry://combat` — active combat state; `combatants` are in initiative order, so
  `combat.turn` indexes them directly
- `foundry://world/settings` — world and campaign settings
- `foundry://system/diagnostics` — system diagnostics (requires the REST bridge)

## Troubleshooting

The connectivity and setup helpers ship in the source tree (not the published `bin`), so run them from a dev checkout:

```bash
git clone https://github.com/laurigates/foundryvtt-mcp.git
cd foundryvtt-mcp && bun install
bun run test-connection   # Probe FoundryVTT connectivity
bun run setup-wizard      # Re-run interactive setup
```

Detailed guide: [TROUBLESHOOTING.md](TROUBLESHOOTING.md)

## Development

```bash
bun run build          # Compile TypeScript and make dist/index.js executable
bun run dev            # Development mode with hot reload
bun test               # Unit tests (Vitest)
bun run test:e2e       # E2E tests (Playwright)
bun run lint           # Lint code (Biome)
bun run smoke          # Startup smoke test against the local build
bun run smoke:pack     # Pack-and-install smoke test (mirrors what npx consumers get)
```

See [Development Guide](docs/guides/development.md) for project structure, adding tools, testing, and building.

## Roadmap

See [Feature Tracker](docs/blueprint/feature-tracker.md) for completed and planned features.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT License — see [LICENSE](LICENSE) for details.

## Support

- **Issues**: [GitHub Issues](https://github.com/laurigates/foundryvtt-mcp/issues)
- **Discord**: [FoundryVTT Discord](https://discord.gg/foundryvtt) #api-development
- **Docs**: [FoundryVTT API](https://foundryvtt.com/api/)

## Acknowledgments

- FoundryVTT team for the excellent VTT platform
- Anthropic for the Model Context Protocol
- The tabletop gaming community for inspiration and feedback
