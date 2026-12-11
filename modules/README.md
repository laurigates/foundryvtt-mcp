# Module integrations

For included modules, adapter/upstream versions, source references and verification
status, see the [module bridge catalog](../docs/bridges/modules.md). Each package
README documents its API contract and limitations.

Each exact Foundry module ID has independent generation packages such as
`modules/<id>/13/` and `modules/<id>/14/`, with a manifest, README, fixed bindings,
probes and tests. `foundryGeneration` must match the package location; sibling
generations are not shared runtime/build dependencies.

A target explicitly authorizes package IDs and locations:

```json
{
  "integrationPackages": [
    { "kind": "module", "id": "item-piles", "path": "modules/item-piles/14" }
  ]
}
```

Paths are relative to the installed server package root, or absolute for reviewed
external directories. No list, or an empty list, means no runtime loading.
`integrationsEnabled` is only a master switch. Offline generation/tests discover
packages separately; copying a directory does not activate it on any target.

The module must be active, its generation and Foundry/upstream ranges must match,
and the provider must support each exact named read and its readiness probe.
Module state and operation availability are independent per target. A module
contract does not require a local system adapter when upstream supplies its own
system integration. Foundry dependencies remain the module's responsibility;
this server neither installs nor manages them.

Use `list_operations` to inspect a target's `module_{id}_{operation}` identifiers
and `read_operation` to invoke an available read. Hyphens are preserved. These
identifiers are not additional MCP tools. MCP arguments are JSON data, not source
code or a runtime function path. The host uses Node.js and no Python worker.

The built-in local bridge and ThreeHats providers expose their actual APIs. They
do not implement the bundled module operation/probe names. A separately configured
backend or trusted local provider plugin must implement those names before reads
can activate. A generic script execution endpoint is not used.

Package mutation contracts and fixture workflows remain available for development,
but current MCP adapter dispatch is read-only. Target `writeEnabled: true` does
not enable Item Piles transactions through `read_operation`. Supported core
writes use native Socket.IO and do not substitute for a failed module workflow.

`compatibility.foundry` and `compatibility.upstream` use inclusive `minimum` and
`maximum` bounds plus optional nullable `verified`. `compatibility.systems`, when
present, restricts remote system IDs without requiring corresponding local system
packages. Unknown versions fail bounded ranges. The bundled ranges have no live
verification: `verified: null`, `tested: []`, `upstream.verifiedAt: null`. Keep an
upstream manifest's own verification separate from adapter evidence.

Integration maintenance begins at Foundry 13. A versioned package still selects
one exact generation and may impose narrower build/upstream requirements; later
generations are not automatically supported.

To install a third-party package, copy the complete reviewed directory, add its
identity/location to each intended target, configure an implementation of its
named reads/probes and refresh/reconnect. See the
[installation and authoring guide](../docs/guides/writing-integrations.md#install-a-third-party-adapter).

## Upstream source references

Keep adapter version/update separate from inspected upstream code. Select the
latest official release compatible with this Foundry generation; use a compatible
tag only if no releases exist, or the default-branch full commit only if neither
exists. Record the resolved commit and source-inspection date independently of
live verification. A newer unexamined release is a pending synchronization target,
not an established implementation baseline.

Follow the [source-reference policy](../docs/guides/writing-integrations.md#upstream-source-references)
and [authoring guide](../docs/guides/writing-integrations.md). Only performed live
checks populate range verification and the tested matrix.
