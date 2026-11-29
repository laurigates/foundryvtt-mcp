---
paths:
  - "src/foundry/**"
  - "src/providers/**"
  - "src/sessions/**"
  - "src/integrations/**"
  - "src/tools/**"
---

# FoundryVTT Transport & Write Protocol

Read this before changing document reads, writes, providers, integration bindings or routing. The architecture is target-scoped: see [ADR-011](../../docs/adrs/0011-provider-session-integration-overhaul.md) and [Provider configuration](../../docs/guides/providers-and-targets.md).

## Target and capability boundaries

`src/tools/catalog.ts` is the active MCP discovery **and** execution gate. A target is resolved through `src/sessions/` and checked for readiness, the needed provider capability and the target-local `writeEnabled` flag. `src/tools/availability.ts` retains older transport-only compatibility helpers; it is **not** the authoritative multi-target dispatch path.

| Provider | Core reads/writes | Runtime execution |
|---|---|---|
| `socketio` | Native cache and broadcasts; opt-in `modifyDocument`; optional historical read augmentation | No runtime executor |
| `legacy-rest` | Historical `/api/*` compatibility reads | No package executor |
| `local-rest-api` | Fixed bridge reads and dice without chat; no document writes | Only implemented bridge read names |
| `threehats` | Actual paired-client read endpoints; no document writes | Only implemented ThreeHats read names |
| `rest-api` | Explicit custom snapshot/read contract with mandatory response identity | Exact allowed read names and probes |
| `external` | Explicit trusted local provider; cannot claim `core.write` | Declared named reads only |
| `composite` | Native core and writes | Explicit chosen execution provider; both connections required |

Native augmentation uses a separate bridge URL/key and retains its established
read fallback/cooldown policy. It does not change the write path. Explicit target
lists do not inherit global credentials or the global write flag. Every target
in a multi-target setup and every composite requires a configured world ID.
A local bridge does not currently report origin; never substitute an expected
value for observed identity. See [ADR-015](../../docs/adrs/0015-explicit-read-providers.md).

## Native Socket.IO document writes

The inherited engine is `src/providers/document-provider.ts` (imported through `src/providers/socketio.ts`); `src/foundry/client.ts` is only a compatibility re-export. `assertWriteable()` requires opt-in and an authenticated socket; the remote user must have appropriate GM/owner permission.

Native writes send the Foundry `modifyDocument` event and await a Socket.IO acknowledgement:

```text
socket.emit("modifyDocument", {
  type: "Actor" | "Item" | ...,
  action: "create" | "update" | "delete",
  operation: {
    broadcast: true,
    pack: null,
    modifiedTime: ...,
    data: [...] | updates: [{ _id: ..., ... }] | ids: [...],
    parentUuid: "Actor.<id>"  // for embedded documents
  }
}, acknowledgement)
```

The response includes `type`, `action`, `operation`, `userId` and `result`, and may include `error`. Foundry v14 adds `timestamp` and `sideEffect`. When the operation causes further server-side changes, v14 can return `{ results: [...] }` with side-effect responses and the primary response. Check every entry for an error; the wrapper need not have a top-level error. The provider returns the primary entry's result. Creating an active Combat while another is active is one source of this response shape.

Actor `system` changes use dot-notated `system.*` keys. Do not invent packet shapes or bypass the provider's write guard. The exact wire contract may change by Foundry version.

### Cache and acknowledgements

- `src/foundry/world-cache.ts` applies native `modifyDocument` broadcasts and the ordered entries of v14 `modifyDocumentBatch` events (`{ results: [...] }`). Do **not** mutate the cache manually in an individual document method; keep common acknowledgement and broadcast handling centralized.
- Add new supported document types to `TOP_LEVEL_COLLECTIONS` or `EMBEDDED_COLLECTIONS`. Unmapped and invalid payloads must not corrupt unrelated cached collections.
- Synthetic unlinked-token actors (`Scene.<sid>.Token.<tid>.Actor.<aid>`) cannot be fully updated by the generic world cache and may require `refresh_world_data`.
- A timeout, lost acknowledgement or connection change after dispatch can leave a mutation's outcome **unknown**. Report `outcome_unknown`; never automatically resend the write.
- Every target has its own cache, serialized operation queue, generation and pending-work set. A reconnect may invalidate an old response; it must not cancel another target's work.

## Named runtime reads

The host invokes `execute(operation, args, {readOnly:true})`. It never transmits
JavaScript source, including an opt-in scripting route. `runtimeMode` and
`executeJsPath` are rejected. The local bridge uses its real `{success,data}`
contract; ThreeHats uses its own fixed routes. Neither is assumed to implement
a generic dispatcher.

The custom `rest-api` provider requires `foundry-mcp-named-v1`, an explicit route,
an exact read-name allowlist and a matching `{worldId,origin}` identity on every
successful response. It rejects `core.modify_document`. External provider modules
are explicitly trusted local Node code, require separate instances per target,
and cannot supply document writes through this extension point.

Package bindings are reference implementations and test assets. The host checks
an explicit package identity/location allowlist, generation/range, active upstream,
named operation support, probe and input/output schemas before dispatch. A standard
local bridge or ThreeHats deployment does not currently implement the shipped
package names/probes; report those operations as unavailable.

`list_operations` indexes optional operations and `read_operation` dispatches named
reads only. There is no generic mutation dispatcher. All current game-document
writes remain explicit core tools over native Socket.IO. Future mutating package
support needs its own reviewed native transport contract; a read provider or
manifest flag cannot grant it.

## Verify the native protocol against Foundry itself

The upstream [wire-shape record](../../docs/adrs/0014-foundry-v13-v14-wire-shapes.md) compares Foundry **v13.348** and **v14.369** application source. It records the v14 side-effect acknowledgement and batch-broadcast shapes; it does not establish a live round-trip result for this target-scoped branch. The regression coverage is in `src/foundry/__tests__/modify-document-v14.test.ts` and the provider/cache suites.

Relevant application files are `client/data/client-backend.mjs`, `common/abstract/socket.mjs`, `common/abstract/_types.mjs` and `dist/database/backend/server-backend.mjs`; v13 and v14 archives have different root layouts. Inspect a licensed build matching the target version without copying proprietary runtime source into this repository. A new write feature also needs a reversible round-trip in a disposable world before live compatibility is claimed.

## Other operations and safety boundaries

- Compendium queries are separate from `modifyDocument`; `search_compendium` is gated by `compendium.read` rather than the native world cache.
- REST diagnostics (`get_recent_logs`, `search_logs`, `get_system_health`) require `diagnostics.read`; a generic relay does not automatically implement the historical bridge's diagnostics API.
- Game document operations are authorized both by this MCP server and **by Foundry**. Read the document ID/target before destructive actions and check the outcome afterward.
- Do not add a transport fallback after a write, an automatic cross-world transaction, a global selected world or an unclassified new write operation.

The [capability matrix](../../docs/guides/capabilities.md) and [testing rules](testing.md) describe current catalog gates and verification tiers.
