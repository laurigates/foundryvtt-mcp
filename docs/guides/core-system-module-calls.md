# Choosing core, system and module calls

Core tools and adapter operations expose different contracts. A generic document
edit, a system rules action and a module transaction can have different effects.
There is no automatic `module > system > core` precedence or substitution.

The current MCP surface keeps the existing core tools and uses a compact,
per-target operation index for adapters. Installing more packages does not add
one MCP tool per operation. See [capabilities](capabilities.md) for the tool and
provider inventory.

## Targets and identity

Each target addresses one active world on one Foundry instance, with one selected
system and potentially several active modules. Different targets keep separate
connections, credentials, permissions, caches and session generations.

Use `target_id` whenever more than one target is configured, including when only
one is online. Configure `expectedWorldId` for each explicit multi-target entry.
Reconnecting a target revalidates its identity; it does not silently select a
different world. Legacy single-target configuration retains its existing routing.
See [providers and targets](providers-and-targets.md).

A document ID belongs to its world. Reading `Actor.abc` on one target never makes
that identifier valid on another. A cross-target workflow is an explicit read,
transformation and separately authorized destination operation. It is not an
atomic transaction or automatic system conversion.

## Find and inspect an adapter operation

`list_systems` and `list_modules` report configured package status, selected
Foundry generations and failures. `list_operations` provides the operation index
for the selected target, including unavailable operations and their reasons.
These tools describe packaged integrations; they are not a complete inventory of
all installed Foundry modules or runtime overrides.

A summary request can filter by exact `kind` and package `id`:

```json
{
  "name": "list_operations",
  "arguments": {
    "target_id": "campaign-a",
    "kind": "module",
    "id": "item-piles",
    "limit": 50
  }
}
```

The index returns `operations`, `total`, `offset` and `next_offset`, plus target
and session provenance. The default page size is 50 and the maximum is 100.
Summary rows include the exact operation `name`, package identity, availability
and any reason for unavailability. Missing or incompatible packages remain
diagnosable without removing healthy integrations.

Request one exact operation to obtain its schemas:

```json
{
  "name": "list_operations",
  "arguments": {
    "target_id": "campaign-a",
    "operation": "module_item-piles_get_items"
  }
}
```

A registered operation's `inputSchema` describes the object to pass as
`arguments` to `read_operation`. Its `outputSchema` describes the response
wrapper containing `target_id`, `world_id`, `session_generation` and `result`.
The wrapper preserves local JSON Schema references and nested resource IDs.
Unavailable operations may have status and a reason without executable schemas.

Schemas belong to the selected target. Two generations may expose the same
operation name with different schemas; neither target overwrites or disables the
other. Inspect the destination's contract before every cross-target workflow.

## Invoke a named read

Use the returned `name` verbatim. Do not reconstruct it from a normalized package
ID or an upstream method name:

```json
{
  "name": "read_operation",
  "arguments": {
    "target_id": "campaign-a",
    "operation": "module_item-piles_get_items",
    "arguments": {
      "actor_uuid": "Actor.example"
    }
  }
}
```

This is an invocation shape, not a claim that the operation is available on a
particular installation. The package must be explicitly configured, the matching
Foundry generation selected, its versions accepted, the required named operation
implemented by the provider, and its probe ready. The integration manager
validates input and output and rechecks readiness at execution.

`read_operation` is advertised with `readOnlyHint: true`. It rejects adapter
mutations even if the target enables native writes. No `write_operation` tool is
exposed. Existing names such as `module_item-piles_get_items` are operation
identifiers in the index, not separately callable MCP tools. Calling one as an
MCP tool name is rejected rather than bypassing the dispatcher.

No script source, arbitrary method name or executable code is accepted from MCP.
The provider invokes a registered named operation with JSON arguments. Merely
shipping a binding file in a package does not install its implementation into a
running Foundry module or bridge.

## Choose by the intended effect

| Intended effect | Current path | Limitation |
|---|---|---|
| Find actors, items, scenes or journals | Existing core search/read tools | Finding a document does not execute its game rules |
| Read system-specific or module-specific information | A ready named read through `read_operation` | Requires an actual provider implementation and readiness probe |
| Make an intentional administrative document edit | The corresponding native core write tool | Requires Socket.IO, target write opt-in and Foundry permissions |
| Evaluate a plain dice expression | Core `roll_dice` | Does not perform a system skill check, attack or saving throw |
| Apply a game rule, run a rest, trade with a merchant or transfer inventory through a module | No adapter mutation is currently exposed by the compact dispatcher | Do not substitute a generic document edit and claim equivalent behavior |
| Generate demonstration NPC/loot text or use the placeholder rule lookup | Existing local demo tools | Available on every system for compatibility; the content remains a demonstration, not rules-engine integration |

### Core writes are explicit document operations

- `update_actor_attributes` patches permitted fields in `actor.system`. Setting
  HP does not invoke resistance, damage application, recovery or rest logic.
- `apply_status_effect` changes a generic `ActiveEffect` status. It does not
  implement PF2e condition values, dependencies or rule effects.
- `roll_dice` evaluates its provider's supported dice grammar. It does not obtain
  a system modifier, spend a resource or execute a system action.

All supported core writes stay on Socket.IO `modifyDocument`, including in a
composite target. REST and named-read providers do not offer a substitute write
path. A future adapter mutation needs its own supported native contract and
reviewed execution path before it can be exposed.

## Package generations and display data

Packages use `systems/<id>/<generation>/` and `modules/<id>/<generation>/`.
A Foundry 14 target selects `14/`; it never silently falls back to `13/`. Package
IDs and locations must be explicitly configured. Executable adapter compatibility
uses Foundry and upstream `minimum` / `verified` / `maximum` ranges. A selected
directory or a source reference is not proof of live compatibility.

Core Actor/Item display projections are separate from executable adapter version
support. They select the matching system and Foundry generation and retain source
fields even when a runtime adapter is unavailable for that upstream version.
An absent or malformed optional descriptor leaves generic core reads usable:
existing numeric HP/AC are retained, without inventing maxima, proficiency,
levels or ability modifiers. A different generation's descriptor is never reused.
Existing native mutation bounds remain active independently of executable adapter ranges; generation-specific descriptors still do not cross generations.

## Runtime semantics and session changes

Code running inside Foundry must call current runtime objects or the module's
public API through a named operation implemented by a trusted Foundry module or
bridge. This keeps participating document overrides and wrappers in the method
path. It does not prove that every wrapper has compatible arguments, results,
permission checks or side effects.

The capability registry and catalog apply the same classification to discovery
and dispatch. The selected provider can narrow supported core tools and resources.
Runtime probes can remove an operation after a connection, explicit refresh,
reconnection or a changed runtime context. A stale index never grants permission
to execute an unavailable operation.

Calls retain their original target, world and session generation. Old results are
rejected after a generation change. Target-local operations are serialized, while
different targets may run concurrently. An uncertain native write remains
`outcome_unknown`; there is no automatic retry, transport failover or substitution
with another operation.

Local and fake-provider tests verify these contracts. They do not establish live
Foundry, system, module or bridge compatibility. Only performed tests against the
stated runtime combination justify a manifest's `verified` value or live-testing
record. The reference adapters remain experimental until that evidence exists.

## Implementation references

- [Catalog discovery, index and dispatch](../../src/tools/catalog.ts)
- [Capability source table and target registry](../../src/foundry/capabilities.ts)
- [Shared availability gate](../../src/tools/availability.ts)
- [Integration selection, contracts and probes](../../src/integrations/manager.ts)
- [Session identity and lifecycle](../../src/sessions/session.ts)
- [Core projections](../../src/providers/projections.ts)
- [Provider contracts](../../src/providers/types.ts)
