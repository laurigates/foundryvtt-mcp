# D&D5e integration — Foundry 13

## Current MCP availability

This directory contains operation contracts and fixture-tested implementation
references. The host exposes their available reads through `list_operations` and
`read_operation`; `system_dnd5e_<operation>` is an operation identifier,
not a separately advertised MCP tool. Package mutations are unavailable through
this interface. Supported core document writes use native Socket.IO.

The example configures Socket.IO plus the actual local REST bridge and explicitly
allowlists `systems/dnd5e/13`. It leaves writes disabled. That bridge and the ThreeHats
provider do **not** implement this package's operation/probe names, so its adapter
reads remain unavailable until a separately configured backend implements them.
Installing the package, enabling the module or setting `writeEnabled` cannot add
those backend routes. No JavaScript source is sent through a provider and no
Python worker is used.

This autonomous package preserves **one experimental read contract**:
`system_dnd5e_get_actor_data`. It returns the selected Actor's identity and
unmodified source `system` object. No system roll, rule calculation, activity,
resource or mutation operations are available in this variant.

| Metadata | Value |
|---|---|
| System ID | `dnd5e` |
| Foundry generation | **13**; `foundryGeneration: 13` |
| Adapter version / update | **0.1.1** / **2026-11-22** |
| Upstream system release | **[D&D5e 5.3.3](https://github.com/foundryvtt/dnd5e/releases/tag/release-5.3.3)** |
| Upstream tag / release date | `release-5.3.3` / **2026-05-07** |
| Resolved source commit | [`965ad2d0cf5d063dac675ba078b5bd3c3c0dd449`](https://github.com/foundryvtt/dnd5e/commit/965ad2d0cf5d063dac675ba078b5bd3c3c0dd449) |
| Upstream Foundry declaration | [`system.json`](https://github.com/foundryvtt/dnd5e/blob/965ad2d0cf5d063dac675ba078b5bd3c3c0dd449/system.json): minimum **13.347**, verified **14**; this adapter selects **generation 13 only** |
| Source inspection / latest compatible release check | **2026-11-22**; **5.3.3** is the latest stable release supporting generation 13 found in the official release catalog |
| Status | **Experimental** |
| Adapter Foundry range | minimum/maximum **13**, verified **null** |
| Adapter upstream range | minimum **5.3.3**, verified **null** |
| Tested live combinations | **None**; `compatibility.tested: []`, `upstream.verifiedAt: null` |
| Operations | **1 read, 0 writes** |

The historical operation schema, binding and probe are preserved byte-for-byte.
The host selects this folder only for a target reporting Foundry generation 13;
its original capability probe is not a substitute for generation selection.
An absent generation or absent matching package does not authorize fallback to
another generation. Declared ranges and provider readiness further restrict execution.

The inspected upstream reference is D&D5e **5.3.3**, covering the manifest,
Actor registration, inheritance and source serialization used by this raw read.
Newer stable **6.x** releases require Foundry **14.367** and are not the source
baseline for this directory. The upstream manifest's `verified: 14` is its own
declaration; it does not change this package's generation or record a live test
of this adapter. See [UPSTREAM.md](UPSTREAM.md) for the inspected files and scope.

The source pin identifies the code examined. The host now requires an upstream
version at least 5.3.3, within Foundry generation 13; the preserved capability
probe adds no exact system pin or source-manifest build check. That open upper
range and a successful probe do not establish live compatibility with every
system release.

## Install and use

Keep this entire directory together when copying it. It includes its manifest,
original binding/probe, generator, tests and examples; it has no
runtime or build import from another generation or package. Install it as
`systems/dnd5e/13/` beneath an integration root. The shared host still owns
provider transport, target routing and the operation lifecycle.

Use Node.js 18+ for the host and local contract tooling. Copy
[examples/targets.example.json](examples/targets.example.json), replace its world,
Foundry origin and local-bridge URL placeholders, and set `FOUNDRY_TARGETS_FILE`
to the copy's absolute path. Supply the referenced username, password and bridge
API key through environment variables. The sample explicitly allowlists this
generation and uses `writeEnabled: false`.

For this read to activate, an independently configured provider must implement
`system.dnd5e.13.get_actor_data` and its `#probe`. The sample local bridge
does not provide those names. See the
[provider guide](../../../docs/guides/providers-and-targets.md) for backend
configuration, and inspect availability before attempting a read.

Call `list_systems` and `list_operations` for the intended target. Only after the read is available:

```json
{
  "name": "read_operation",
  "arguments": {
    "target_id": "dnd5e-13-demo",
    "operation": "system_dnd5e_get_actor_data",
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

## Validate this folder independently

From this directory, with no sibling generation present:

```bash
node build.mjs --check
node --test tests/*.test.mjs
```

`node build.mjs --write` regenerates the manifest and preserved scripts from
package-local sources. Local tests are fixtures, not live Foundry verification.
Update the source pin after examining the corresponding release and record live
combinations only after actual runtime tests; do not copy those claims from
another generation.

`actor-projection.json` preserves the historical display projection unchanged.
Its presence is not a fresh verification of those fields against a Foundry-13
D&D5e release.
