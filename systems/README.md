# System integrations

For included systems, adapter/upstream versions, source references and verification
status, see the [system bridge catalog](../docs/bridges/systems.md). Each package
README documents its contract and limitations.

Each exact Foundry system ID has independent numeric generation packages, such
as `systems/<id>/13/` and `systems/<id>/14/`. Each contains its own manifest,
README, fixed bindings/probes and tests. `foundryGeneration` must match its
location. No variant borrows implementation files from a sibling generation.

Runtime selection requires an explicit target allowlist:

```json
{
  "integrationPackages": [
    { "kind": "system", "id": "dnd5e", "path": "systems/dnd5e/14" }
  ]
}
```

Relative paths resolve against the installed server package root; reviewed
external directories can use absolute paths. An omitted or empty list loads no
runtime packages. `integrationsEnabled: true` alone does not authorize discovery.
Build/test commands separately inspect local packages without enabling them.

The selected package must match the world's system ID, Foundry generation and
both declared version ranges. The provider must implement the exact named read
and its `#probe`, and readiness must succeed. The local bridge and ThreeHats
providers implement their own documented APIs, not the bundled system operation
names. Installing package files does not add backend routes.

Use `list_operations` with a target ID to inspect availability and schemas, then
`read_operation` for an available `system_{id}_{operation}` identifier. Hyphens
are preserved. These identifiers are not separate MCP tools. The chosen target
owns its operation schemas; different targets may select different generations.

Package sources retain system-specific rolls/mutations as reviewed contracts and
fixture tests. They are unavailable through the current named-read MCP surface.
Supported generic core writes use native Socket.IO with target write opt-in.
Do not turn a failed system workflow into an automatic core attribute patch.
See the [call selection guide](../docs/guides/core-system-module-calls.md).

`compatibility.foundry` and `compatibility.upstream` use inclusive `minimum` and
`maximum` bounds plus optional nullable `verified`. `verified` requires an actual
recorded live combination; an inspected release is not a live test. The bundled
packages retain `verified: null`, `compatibility.tested: []` and
`upstream.verifiedAt: null`. An upstream package's own Foundry verification is
recorded separately and does not certify this adapter.

Integration maintenance begins at Foundry 13. Each versioned package further
selects one exact generation. That floor does not claim support for every later
Foundry or system release.

Core data access stays independent of optional executable adapters. A missing
system package or unsupported named route does not disable generic core reads.
An optional `actor-projection.json` is selected by identity and generation to
preserve familiar display fields and existing bounds. Unknown/missing projections
retain raw system data and generic HP fallback rather than borrowing another
variant's descriptor.

The host, contract tooling and tests use Node.js; no Python adapter worker is
required. Providers own credentials, connection lifecycle and execution. Contract
files never open a connection or select the target for an MCP call.

Third-party repositories can distribute complete generation directories. Copy a
reviewed variant, configure its identity/location and backend implementation,
then refresh/reconnect. See the
[installation and authoring guide](../docs/guides/writing-integrations.md#install-a-third-party-adapter).

## Upstream source references

Keep adapter version/update separate from inspected upstream code. Select the
latest official release compatible with this Foundry generation; if no releases
exist, use the latest compatible tag; if neither exists, use the default-branch
commit and full hash. Record the resolved commit and source-inspection date
independently of live verification. Missing provenance does not establish that
upstream lacks releases/tags.

Follow the [source-reference policy](../docs/guides/writing-integrations.md#upstream-source-references).
Only actual live checks populate range `verified` values,
`compatibility.tested` and `upstream.verifiedAt`.
