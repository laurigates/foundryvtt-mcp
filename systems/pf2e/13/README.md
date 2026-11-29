# Pathfinder 2e integration — Foundry 13

## Current MCP availability

This directory contains operation contracts and fixture-tested implementation
references. The host exposes their available reads through `list_operations` and
`read_operation`; `system_pf2e_<operation>` is an operation identifier,
not a separately advertised MCP tool. Package mutations are unavailable through
this interface. Supported core document writes use native Socket.IO.

The example configures Socket.IO plus the actual local REST bridge and explicitly
allowlists `systems/pf2e/13`. It leaves writes disabled. That bridge and the ThreeHats
provider do **not** implement this package's operation/probe names, so its adapter
reads remain unavailable until a separately configured backend implements them.
Installing the package, enabling the module or setting `writeEnabled` cannot add
those backend routes. No JavaScript source is sent through a provider and no
Python worker is used.

This autonomous package preserves **one experimental read contract**:
`system_pf2e_get_actor_data`. It returns the selected Actor's identity and
unmodified source `system` object. No system roll, rule calculation, activity,
resource or mutation operations are available in this variant.

| Metadata | Value |
|---|---|
| System ID | `pf2e` |
| Foundry generation | **13**; `foundryGeneration: 13` |
| Adapter version / update | **0.1.1** / **2026-11-22** |
| Upstream system release | **[PF2e 7.12.2](https://github.com/foundryvtt/pf2e/releases/tag/pf2e-7.12.2)** |
| Upstream tag / reference kind | `pf2e-7.12.2` / official release |
| Resolved source commit | [`522dec9d289c7da8b69ac0167b11ccd639871fef`](https://github.com/foundryvtt/pf2e/commit/522dec9d289c7da8b69ac0167b11ccd639871fef) |
| Upstream released on | **2026-04-06** |
| Upstream-declared Foundry compatibility | Minimum **13.348**, verified **13.351**, maximum **13**, from the [release manifest](https://github.com/foundryvtt/pf2e/blob/522dec9d289c7da8b69ac0167b11ccd639871fef/system.pf2e.json) |
| Source inspected / latest compatible release checked | **2026-11-22** / **7.12.2** for Foundry 13 |
| Status | **Experimental** |
| Adapter Foundry range | minimum/maximum **13**, verified **null** |
| Adapter upstream range | minimum **7.12.2**, verified **null** |
| Tested live combinations | **None**; `compatibility.tested: []`, `upstream.verifiedAt: null` |
| Operations | **1 read, 0 writes** |

The historical operation schema, binding and probe are preserved byte-for-byte.
The host selects this folder only for a target reporting Foundry generation 13;
its original capability probe is not a substitute for generation selection.
An absent generation or absent matching package does not authorize fallback to
another generation. Declared ranges and provider readiness further restrict execution.

The upstream source reference is **PF2e 7.12.2**, separately from adapter
**0.1.1**. It records the release examined for the preserved raw Actor-data
contract. The original capability probe is unchanged; the host now declares
PF2e 7.12.2 as the upstream minimum, with no upper bound within Foundry 13. This
execution range is not a live compatibility claim. PF2e 8.x requires Foundry 14 and belongs to the separate
generation-14 package. See [UPSTREAM.md](UPSTREAM.md) for the source evidence and
scope of inspection.

## Install and use

Keep this entire directory together when copying it. It includes its manifest,
original binding/probe, generator, tests and examples; it has no
runtime or build import from another generation or package. Install it as
`systems/pf2e/13/` beneath an integration root. The shared host still owns
provider transport, target routing and the operation lifecycle.

Use Node.js 18+ for the host and local contract tooling. Copy
[examples/targets.example.json](examples/targets.example.json), replace its world,
Foundry origin and local-bridge URL placeholders, and set `FOUNDRY_TARGETS_FILE`
to the copy's absolute path. Supply the referenced username, password and bridge
API key through environment variables. The sample explicitly allowlists this
generation and uses `writeEnabled: false`.

For this read to activate, an independently configured provider must implement
`system.pf2e.13.get_actor_data` and its `#probe`. The sample local bridge
does not provide those names. See the
[provider guide](../../../docs/guides/providers-and-targets.md) for backend
configuration, and inspect availability before attempting a read.

Call `list_systems` and `list_operations` for the intended target. Only after the read is available:

```json
{
  "name": "read_operation",
  "arguments": {
    "target_id": "pf2e-13-demo",
    "operation": "system_pf2e_get_actor_data",
    "arguments": { "actor_uuid": "Actor.REPLACE_ACTOR_ID" }
  }
}
```

The result keeps its original contract: `{id, uuid, name, type, system}`.
`target_id` selects the connection; only inner `arguments` enter package validation;
`actor_uuid` resolves only inside that target's runtime. Missing Actors and
incorrect document/system identities are errors. The legacy runtime permission
behavior has not been replaced with a different contract.

[Manual examples](examples/workflows.md) and [JSON recipe](examples/workflows.json)
retain the original direct-tool-shaped contract recipe. For an available read,
use the `read_operation` wrapper shown above. This variant makes no promise about
Foundry-14 APIs.

## Core display projection

`actor-projection.json` declares the PF2e source paths the shared core uses to
display HP and AC (`system.attributes.hp` and `system.attributes.ac`). It carries
no validation bounds, so the core attribute write path applies no PF2e-specific
limits, matching the behaviour before the projection existed. The file restores
the HP and AC fields the pre-projection client mapped generically; it is a display
projection, not a live compatibility claim.

## Validate this folder independently

From this directory, with no sibling generation present:

```bash
node build.mjs --check
node --test tests/*.test.mjs
```

`node build.mjs --write` regenerates the manifest and preserved scripts from
package-local sources. Local tests are fixtures, not live Foundry verification.
Update the source reference after inspecting the relevant upstream release and
record live combinations only after actual live tests; do not copy either claim
from another generation.
