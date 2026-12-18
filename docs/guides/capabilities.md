# FoundryVTT MCP capability matrix

This page describes the **target-scoped overhaul** on `feat/multiworld-provider-overhaul`. It summarizes source contracts, not verified live compatibility with every Foundry version, game system or module. For the implementation details see `src/tools/catalog.ts`, `src/tools/definitions.ts`, `src/providers/`, `src/tools/resources.ts` and [ADR-011](../adrs/0011-provider-session-integration-overhaul.md).

## Discovery and target routing

The static catalog defines **33 core tools** (22 read/query/utility tools and
11 mutating tools). The existing five management tools remain available. Adapters
add one `list_operations` index and, when at least one named read is ready, one
`read_operation` dispatcher. There are therefore **at most 40 MCP tool
definitions** in the current implementation, independent of installed adapter
operation count. Actual discovery still reflects target capabilities.

`src/index.ts` uses `ToolCatalog` for both `tools/list` and `tools/call`. The catalog:

- resolves `target_id` to a session; it is optional only with one configured target;
- uses the same capability registration and availability gate for discovery and dispatch;
- keeps local demo tools available on all systems, including an offline target;
- checks connected state, provider capabilities and write opt-in on the selected target;
- allows provider-specific narrowing of core tools and corresponding resources;
- lists adapter contracts in a target-specific index rather than flattening them into MCP tools;
- emits catalog-change notifications on session and integration state changes.

`src/foundry/capabilities.ts` owns the core source table and `ToolCapabilityRegistry`.
Each target registers its validated named-read operations separately.
`src/tools/availability.ts` supplies the shared gate and the historical
transport-only helpers. An operation registered for one target grants no access
on another. A tool visible in the global catalog can still be unavailable on an
individual target.

## Connection modes

Connection modes are resolved within a target. Provider kinds have separate capabilities and execution contracts:

| Provider | Connection and supported contract | Writes |
|---|---|---|
| `socketio` | Native authenticated Foundry session and world cache; optional historical REST augmentation | Existing core writes through `modifyDocument`, with opt-in |
| `legacy-rest` | Historical `/api/*` bridge selected by legacy environment configuration | No native write path |
| `local-rest-api` | Explicit local bridge with implemented API endpoints and named operations | No adapter or REST document writes |
| `threehats` | Explicit ThreeHats HTTP API with supported read endpoints | No `/execute-js` and no HTTP document writes |
| `rest-api` | Explicit `foundry-mcp-named-v1` contract, configured endpoint and implemented operation list | Named reads only; this contract is not assumed to exist in any upstream bridge |
| `external` | Explicitly configured, trusted local Node provider package | Read-only extension contract; no automatic remote package download |
| `composite` | Native Socket.IO core plus an explicitly selected execution provider for the same world | Core writes remain on native Socket.IO |

Providers advertise only their implemented ports. Supported tools are further
narrowed through `supportsTool` when a provider implements fewer operations than
its transport mode would otherwise permit. A partial HTTP API must not imply a
complete world snapshot or working diagnostics.

Core ports include `core.read`, `core.cache`, `core.write`, `compendium.read` and
`diagnostics.read`. Adapter named reads require both `runtime.named` and
`runtime.execute`, an explicitly classified operation, compatible package versions
and a successful runtime probe. An operation name is not proof that its remote
implementation exists.

`FOUNDRY_API_KEY` remains the historical bridge credential. Explicit targets use
their own provider settings. Composite connections must agree on world, origin,
system and Foundry generation; see [providers and targets](providers-and-targets.md).
No mode retries an uncertain write through a different provider.

A composite currently requires both connections to be ready. An independent
`socketio` target can provide separately available native access. Unit tests and
fake endpoints do not establish live compatibility with either named provider.

### Optional historical bridge on a Socket.IO target

`restUrl` and `restApiKey` add the historical `/api/*` bridge to one native target. This corresponds to upstream's dual transport mode and is independent of the ThreeHats relay used for integration bindings. The legacy environment selects this native-plus-bridge combination when `FOUNDRY_API_KEY`, `FOUNDRY_REST_URL` and native credentials are present. Explicit targets use only their own provider configuration. In this mode every bridge call is bracketed by an identity probe (`GET /api/world`), so the bridge cannot answer for a different world, system or origin; see [ADR-0011](../adrs/0011-dual-mode-transport.md).

Socket.IO continues to serve the world cache, combat, journals and native writes. The optional bridge supplies prepared actor values, Foundry's dice engine, compendium search and REST diagnostics. Failed reads fall back where a native/local answer exists. A bridge transport failure pauses bridge requests, while a server error pauses that capability, for 30 seconds. Neither mechanism changes target or retries an uncertain write. Native reads remain available when the optional bridge is unavailable; this differs from the two required connections of a `composite` provider.

## Core read, query and utility tools (22)

| Tool | What is implemented | Availability/limits |
|---|---|---|
| `roll_dice` | Dice total and breakdown | Grammar/remote evaluation depends on provider |
| `search_actors` | Search world actors by name/type | Returns summaries, not a full list of embedded items |
| `get_actor_details` | Basic actor information | Requires an actual actor ID |
| `search_items` | World item search | Not a search of every actor's inventory |
| `get_scene_info` | Current/selected scene metadata | Read-only; does not activate a scene |
| `generate_npc` | Demonstration NPC text | Available on every system, including offline; creates no Actor |
| `generate_loot` | Demonstration loot text | Available on every system, including offline; creates no items |
| `lookup_rule` | Placeholder response | Available on every system; **no real rules database** |
| `diagnose_errors` | Placeholder diagnosis | Not a real error investigator |
| `get_health_status` | Connection and cache health summary | Partial without legacy diagnostics |
| `get_combat_state` | Current combat snapshot | Needs `core.cache` |
| `get_chat_messages` | Recent world chat | Needs `core.cache`; no posting tool |
| `get_users` | Users/online presence | Needs `core.cache` |
| `search_journals` | Journal name and page search | Needs `core.cache` |
| `get_journal` | Journal page excerpts | Needs `core.cache` |
| `search_world` | Search actors, items, scenes and journals by names **and selected narrative fields** | Needs `core.cache`; plain-text match excerpts, no semantic ranking or compendium-wide search |
| `get_world_summary` | World metadata and collection counts | Needs `core.cache` |
| `refresh_world_data` | Explicit resynchronization of the selected world | Needs `core.cache`; may invalidate session/integration state |
| `search_compendium` | Pack search with filters | Requires `compendium.read` from a historical bridge, standalone or augmenting Socket.IO |
| `get_recent_logs` | Historical REST backend logs | Requires `diagnostics.read` |
| `search_logs` | Historical REST backend log search | Requires `diagnostics.read` |
| `get_system_health` | Historical REST backend health metrics | Requires `diagnostics.read` |

`search_world` uses `src/foundry/world-search.ts` and returns the matching field/excerpt for content hits. It searches selected actor descriptions/biographies, item descriptions, scene annotations/tokens and journal page content, with HTML converted to plain text. It does not index arbitrary module fields or use an external search engine.

### Source data and prepared game values

The native `world` snapshot contains stored source data rather than all values prepared by a running game system. Actor projections stay owned by the selected system package and Foundry generation. D&D 5e values that can be derived from source data include ability modifiers, character class levels and proficiency; runtime-dependent armor class, character maximum HP and saving-throw totals must not be presented as invented defaults. The optional historical bridge can supply its prepared actor fields. A missing field remains unavailable when no valid source provides it. See [derived values](../adrs/0012-derived-values-from-source-data.md).

Native cache updates follow both `modifyDocument` broadcasts and v14 `modifyDocumentBatch` events. An explicit `refresh_world_data` resynchronizes after missed updates; generic cache updates do not fully cover synthetic unlinked-token actors. See [live cache](../adrs/0013-live-world-cache-from-broadcasts.md) and [version-specific wire shapes](../adrs/0014-foundry-v13-v14-wire-shapes.md).

## Core mutating tools (11)

| Tool | Action |
|---|---|
| `update_actor_attributes` | Patch supported actor system attributes |
| `create_actor_item` | Create an embedded item on an actor |
| `update_actor_item` | Update an actor's embedded item |
| `delete_actor_item` | Delete an embedded item |
| `create_journal_entry` | Create a journal with text pages |
| `start_combat` | Create an encounter from selected scene tokens |
| `next_turn` | Advance an active encounter |
| `end_combat` | Delete an active encounter |
| `set_initiative` | Set a combatant's initiative |
| `move_token` | Move a token in a scene |
| `apply_status_effect` | Add/remove a status effect on a token actor |

All core writes require `core.write`, a native Socket.IO source, the selected
target's `writeEnabled: true` and remote user permissions. They use
`modifyDocument`, including in a composite target. No REST provider accepts
`core.modify_document` as a substitute, and the compact adapter dispatcher never
exposes mutating operations as reads.

Destructive operations have no general undo. An interrupted write may return `outcome_unknown` even if it was applied. **Inspect the selected world before retrying; never assume retries are safe.**

Operation context checks stop unsent steps from continuing after a refresh,
reconnect, shutdown or completed call. Ordinary same-target work waits for
locally tracked provider requests even after a public error. A local
timeout still cannot establish whether a remote mutation completed. Invalid
native acknowledgement data is also an unknown outcome, not success.

Foundry v14 may acknowledge a native write with `{ results: [...] }`, containing a primary response and side effects. The provider checks all response entries for errors and returns the primary result. This does not turn multiple target operations into a transaction or authorize replay after a timeout.

## Management and the compact operation index

| Tool | Purpose |
|---|---|
| `list_targets` | List configured targets and statuses even while worlds are offline |
| `get_target_status` | Inspect target identity, capabilities and integration failures |
| `list_systems` / `list_modules` | Inspect explicitly configured packages, generations, variant errors and readiness |
| `reconnect_target` | Reconnect just the selected target |
| `list_operations` | Paginated target-specific operation summaries, unavailable reasons and selected operation schemas |
| `read_operation` | Invoke a registered named read using that target's schema and session; never a mutation |

`list_operations` accepts `target_id`, optional exact `kind` and package `id`, an
optional exact operation `operation`, `offset` and `limit` (default 50, maximum
100). Summaries do not include every schema. Selecting one operation includes
its `inputSchema` and response `outputSchema`, avoiding a large tool-discovery
payload. The response includes `total` and `next_offset` for pagination.

Invoke it using the exact returned name:

```json
{
  "name": "read_operation",
  "arguments": {
    "target_id": "campaign-a",
    "operation": "module_item-piles_get_items",
    "arguments": { "actor_uuid": "Actor.example" }
  }
}
```

The nested `arguments` object is validated against that target's operation schema.
The example is not a compatibility claim: the package, named implementation and
probe must actually be available. The existing `system_{id}_{operation}` and
`module_{id}_{operation}` identifiers preserve exact package IDs, but are no longer
individual MCP tool names. Direct invocation as an old tool name is rejected.

The dispatcher is annotated read-only and rejects writes regardless of target
write opt-in. There is no exposed adapter mutation dispatcher. Status may report
a package operation as unavailable because its write path is unsupported; a core
patch must not be described as an equivalent system or module transaction.

Packages use `systems/<id>/<generation>/` and `modules/<id>/<generation>/` and are
loaded only from explicitly allowed package IDs and locations. Selection never
falls back to another Foundry generation. Both Foundry and upstream support use
`minimum` / `verified` / `maximum` ranges. `verified` records performed runtime
evidence; it must not be populated from a source reference or unit-test fixture.

The same operation name can have different schemas on different targets. The
catalog indexes and validates each independently, including when JSON Schema
`$id` values are reused across package generations. It never picks a schema by
load order or suppresses both targets because their contracts differ.

Malformed packages remain diagnosable without suppressing healthy integrations.
An absent executable adapter also does not remove generic core HP/AC already
present in source data. Core projections and existing native mutation bounds are separate from executable adapter version compatibility, so changing an adapter range cannot remove native validation safeguards. A malformed optional
display descriptor falls back to generic reads, while package-directory escapes
remain rejected.

Integration results include `target_id`, `world_id`, `session_generation` and
`result`. Result schemas preserve local references and nested resource scope.
Typed errors omit `structuredContent` when it would violate the success schema.
See [choosing calls](core-system-module-calls.md) for inspection and invocation
examples and [writing integrations](writing-integrations.md) for package setup.

The D&D 5e, PF2e and Item Piles packages remain experimental. Contract tests,
source-version gates and fake endpoints establish no live compatibility by
themselves. A named binding implementation must exist in the configured provider
or companion Foundry module before an adapter becomes usable.

## MCP resources: 9 base definitions, target-qualified URLs

`src/tools/resources.ts` defines 9 resource types. The catalog only lists resources from **ready targets** whose provider supports their required capability and corresponding read operation. For example:

```text
foundry://targets/campaign-a/actors
foundry://targets/campaign-a/items
foundry://targets/campaign-b/combat
```

| Base resource | Contents |
|---|---|
| `foundry://actors` | Up to 100 actor summaries with IDs and total count |
| `foundry://items` | Up to 100 world item summaries with IDs and total count |
| `foundry://scenes` | Scenes |
| `foundry://scenes/current` | Active scene |
| `foundry://journals` | Journal entries |
| `foundry://users` | Users/presence |
| `foundry://combat` | Active combat state |
| `foundry://world/settings` | World/system settings |
| `foundry://system/diagnostics` | Legacy REST diagnostics, capability-dependent |

When only one target is configured, unqualified legacy resource aliases are also listed and remain readable, subject to readiness and capabilities. With multiple targets use `foundry://targets/<target_id>/<path>`; duplicate upstream document IDs across different worlds are not interchangeable. Core tool content keeps its original shape, with target provenance added in `_meta`; see [Backward compatibility](backward-compatibility.md).

## Not exposed as generic MCP capabilities

There is no unrestricted JavaScript execution tool, automatic cross-world synchronization, cross-world transaction support, universal rules lookup, or native pack-write tool. The shipped D&D 5e, PF2e and Item Piles adapters are intentionally narrow. Live Foundry/system/module compatibility must be demonstrated separately.

For a client connecting to a remote Linux Foundry host, see [Remote Linux](remote-linux.md) for networking and [Providers and targets](providers-and-targets.md) for the current target-scoped configuration.
