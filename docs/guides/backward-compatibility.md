# Backward compatibility of the provider overhaul

This branch preserves existing single-world core usage while making provider
selection and target identity explicit. The 2026-11-29 revision intentionally
removes branch-only script transport, REST mutations and per-operation MCP tools.
It does not publish a new npm release. See [Providers and targets](providers-and-targets.md)
for the current configuration contract.

## Preserved core contracts

| Existing usage | Current behavior |
|---|---|
| `FOUNDRY_URL`, username/user ID, password and native transport settings | One target named `default`; no target file required |
| `FOUNDRY_API_KEY` | Historical `/api/*` compatibility, or native augmentation when paired with `FOUNDRY_REST_URL` and native credentials; never reinterpreted as a ThreeHats key |
| Explicit `FOUNDRY_PROVIDER=socketio` | A key alone cannot switch the selected provider |
| `FOUNDRY_WRITE_ENABLED=true` | Single-target opt-in only; native capability and Foundry permissions are still required |
| Existing supported core tool names and parameters | Retained; `target_id` is optional for exactly one configured target |
| Core tool content | Original order and shape retained; provenance is additive in `_meta` |
| `refresh_world_data` | Refreshes the target lifecycle and retains the core success/count response |
| Base resource URIs such as `foundry://actors` | Listed and readable for one ready, capable target, alongside qualified URIs |
| Unknown tool name | MCP `MethodNotFound`; removed individual adapter tools also follow this rule |
| `dist/foundry/client.js` | Compatibility exports for `FoundryClient`, legacy types and `probeRestModule` remain |
| Old `Config` objects and custom `ToolContext.foundryClient` | Adapted to the same provider/session/handler implementation |

A single native call remains valid:

```json
{ "name": "search_actors", "arguments": { "query": "Hero", "limit": 10 } }
```

With several configured targets, supply `target_id` on every routed call. Each
target must declare `expectedWorldId`; the number of online targets never
silently changes routing. Explicit target configurations do not inherit global
credentials or the global write flag.

## Provider migration

| Earlier branch configuration or assumption | Current replacement |
|---|---|
| `rest-api` meant ThreeHats or any relay | Use `threehats` for ThreeHats and `local-rest-api` for the maintainer's bridge |
| An upstream relay was assumed to expose `/mcp/operation` | `rest-api` now requires the explicit `foundry-mcp-named-v1` contract, `runtimePath` and read operation allowlist |
| `runtimeMode`, `executeJsPath`, `FOUNDRY_REST_RUNTIME_MODE`, `FOUNDRY_REST_EXECUTE_JS_PATH` | Removed and rejected; no source transport replacement |
| Relay document mutations / `core.modify_document` | Native Socket.IO `modifyDocument`; use a composite when runtime reads are also needed |
| Optional custom response identity | Required `{worldId,origin}` on every successful custom named response, including a matching snapshot |
| One assumed relay backend in `composite.execution` | Explicit local bridge, ThreeHats, custom named HTTP or external provider |
| Provider-specific code changes for every future backend | Explicit trusted local provider plugin with a stable ID and new instance per target |

`FOUNDRY_PROVIDER=composite` in the legacy environment uses ThreeHats for
execution. Use JSON targets for other compositions. A composite requires both
connections and matching world/system identity; it does not degrade to another
provider when one component fails.

Provider labels and both composite components are visible in `providerDetails`.
Capabilities and `supportsTool` constrain discovery and dispatch to the actual
API. ThreeHats, the local bridge and a custom named endpoint have different read
surfaces; changing only an endpoint URL is not a supported migration.

## Integration package migration

The host is Node-only. Manifests no longer accept `entrypoint`; Python workers,
`pythonExecutable`, `integrationTimeoutMs` and the Python test tier are removed.
Package bindings remain versioned reference implementations and contract-test
assets. The host sends operation names and JSON arguments to an independently
implemented backend; it does not send or evaluate binding source in Foundry.

Executable packages require `integrationPackages`, an explicit allowlist of
`{kind,id,path,foundryGeneration?}` entries. The default is empty. Offline package
build/check tools still discover packages intentionally. Runtime startup does
not execute newly copied files just because they are present.

Generation directories such as `systems/dnd5e/13/` and `modules/item-piles/14/`
remain independent. The observed generation chooses the exact variant, with no
nearest-version fallback. Manifests now declare Foundry and upstream
`minimum`/`verified`/`maximum` bounds. A non-null verified version requires
matching evidence in `tested`. Current source baselines retain `verified:null`
and `tested:[]` until an actual live test is recorded.

Basic native reads and existing write validation do not depend on loading an
optional integration. An invalid optional descriptor cannot remove basic HP/AC
values or bypass existing attribute bounds. Derived values are only claimed
when their source is available. Local `generate_npc`, `generate_loot` and
`lookup_rule` remain local helpers, including when a target is offline or uses
a different game system; their D&D-oriented descriptions are retained.

## Compact operation catalog

Core and management tools keep their names. Optional package operations are
indexed through `list_operations` and invoked through `read_operation`. Their
identifiers, input schemas and result schemas remain available in the index,
but each is no longer a separate MCP tool.

Before:

```json
{ "name": "module_item-piles_get_items", "arguments": { "target_id": "campaign", "actor_uuid": "Actor.example" } }
```

Now, when the selected backend implements this read and its probe:

```json
{
  "name": "read_operation",
  "arguments": {
    "target_id": "campaign",
    "operation": "module_item-piles_get_items",
    "arguments": { "actor_uuid": "Actor.example" }
  }
}
```

There is no compatibility alias that bypasses the new dispatcher, and no generic
mutation dispatcher. Standard local bridge and ThreeHats installations do not
currently implement the shipped package names/probes; unavailable entries report
that limitation. Enabling a manifest cannot add handlers to an upstream module.

## Reliability and evidence

Sessions retain independent caches, credentials, queues and generations.
Stale continuations cannot dispatch after replacement or close. Unknown write
outcomes are never automatically replayed, including provider-specific errors
and non-Error rejections. Schema validators are isolated so repeated `$id` values
in independent packages or refreshes cannot contaminate another target.

Diagnostics and public errors redact configured credentials, including nested
plugin options. Successful game payloads are not rewritten. The local bridge's
missing origin is reported honestly; a configured value is not presented as an
observed value.

Historical source probes and earlier implementation records are dated evidence,
not verification of this revision. Current commands and results belong in
[the revision record](../discussions/provider-revision-2026-11-29.md). Required
gates remain unchanged:

```bash
just qa
just build
bun run smoke
bun run smoke:dotenv
bun run smoke:integrations
bun run smoke:pack
```

The pre-commit checks also require Gitleaks and lint-staged. HTTP fixtures and
package tests verify the local implementation; live Foundry, bridge and relay
compatibility requires a separately configured disposable world. Do not mark a
manifest as live verified based on fixture or packaging tests.
