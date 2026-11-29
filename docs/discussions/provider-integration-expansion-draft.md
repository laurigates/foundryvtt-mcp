# Discussion draft: expanding Foundry integrations without coupling them to the core

**Status, 29 November 2026:** revised architectural record. The original proposal
from 22 November is superseded where it described Python workers, transported
JavaScript bindings, automatic package activation or one MCP tool per adapter
operation. Those mechanisms are not the current runtime contract. The current
decisions are recorded in [ADR-015](../adrs/0015-explicit-read-providers.md), with
configuration in the [provider guide](../guides/providers-and-targets.md).

The implementation has verified generic native behavior on Foundry 13.351 and
14.371. Foundry-side named integration handlers and live game-system/module
verification remain incomplete. This document preserves the proposal's useful
boundaries and unresolved questions without treating the earlier implementation
as the current one.

The historical baseline was commit
[`742751df`](https://github.com/p4535992/foundryvtt-mcp/commit/742751dfd89ab604eed00ac2ce3fd154a35b82f0).
The [29 November revision record](provider-revision-2026-11-29.md) identifies the
later implementation checkpoints, corrections and validation evidence.

## 1. Motivation and scope

Reading an Actor document, applying a system's rules and performing a module
transaction are different contracts. A generic HP edit does not establish that
the system's damage workflow ran. A generic ActiveEffect operation does not
establish that PF2e condition dependencies were processed. Provider choice must
preserve those distinctions and the selected world's identity.

Each target represents one active world with one game system and potentially
many modules. Several targets can coexist in one MCP server. Each owns its
connection lifecycle, provider instances, cache, operation context and write
policy. A failed request does not select another provider or another world.

The package model allows integrations to evolve independently of the host and
of other Foundry generations. A package's presence, inspected upstream source or
successful offline tests do not establish live compatibility.

## 2. Current ownership boundaries

| Area | Current responsibility |
|---|---|
| Target configuration | Select the provider, world expectations, credentials, package allowlist and write policy |
| Target session | Own lifecycle, identity checks, operation ordering and reconnect fencing |
| Provider | Expose only its implemented read, document or named-operation capabilities |
| Core tools | Generic reads and utilities; explicit document mutations through authenticated native Socket.IO |
| Integration host | Select explicitly allowed packages, validate contracts and invoke supported named reads |
| System/module package | Declare operation contracts, schemas, probes, version bounds and package-owned domain functions |
| Foundry-side integration backend | Execute installed named handlers with runtime permission checks; this implementation is still missing |

The host is Node-only. It sends operation names and JSON arguments, without
transporting binding source. The built-in `local-rest-api` and `threehats`
providers map their actual read APIs separately. `rest-api` describes an explicit
custom named-operation contract; it is not an alias for either upstream server.
`external` admits a trusted locally installed provider factory, and `composite`
pairs native core access with a separately configured execution provider only
when their world identities agree. See the provider guide for all provider kinds
and their supported work.

## 3. Decisions superseding the earlier proposal

| Earlier proposal | Implemented replacement |
|---|---|
| Python worker and target-bound callback proxy | Node-only integration host and per-target runtime objects |
| Send reviewed JavaScript binding bodies to Foundry | Send named operations and JSON arguments; source transport settings are rejected |
| Copy a package into a directory to activate it | Explicit `{kind,id,path}` package allowlist, optionally narrowed by generation |
| One advertised MCP tool per integration operation | Bounded core/management tools, paginated `list_operations` and `read_operation` |
| Treat a generic REST executor as the local bridge or relay | Distinct provider contracts, actual route maps and visible capabilities |
| Dispatch adapter write workflows through the relay | Document writes use authenticated native `modifyDocument`; adapter write contracts remain reference/test assets |
| Treat fixed binding/probe scripts as a distributable runtime | Keep them as contract/build assets; they do not install named handlers in Foundry |

The bounded catalog preserves exact package IDs in operation keys. Exact
operation lookup returns the selected target's schemas, and calls validate that
target's context again. Core tool names retain the single-target behavior; the
multi-target configuration makes routing and result provenance explicit.

## 4. Independent packages and activation

Generation packages remain self-contained under these locations:

```text
systems/<system-id>/<generation>/
modules/<module-id>/<generation>/
```

The manifest's `foundryGeneration` must match its numeric directory. A target
selects its own generation; an unavailable variant cannot borrow the other
generation's implementation. Foundry and upstream minimum/verified/maximum
metadata further constrain that selection. Package version, Foundry generation
and inspected upstream version remain separate identities.

An external repository can distribute a complete package. The operator must
review it and configure its exact identity and local path before activation.
Development commands may discover package directories for validation; that does
not make every discovered package executable at runtime. A matching backend
must separately implement the operation and its probe.

The current package manifests contain these contracts:

| Package | Read contracts | Write contracts retained as reference/test assets |
|---|---:|---:|
| `systems/dnd5e/13/` | 1 | 0 |
| `systems/dnd5e/14/` | 10 | 15 |
| `systems/pf2e/13/` | 1 | 0 |
| `systems/pf2e/14/` | 10 | 12 |
| `modules/item-piles/13/` | 13 | 27 |
| `modules/item-piles/14/` | 13 | 27 |

These are manifest entries across variants, not a count of currently callable
MCP integration operations. Read operations remain unavailable when the selected
backend lacks their exact named handlers or readiness probes. The standard local
bridge and ThreeHats mappings do not provide those package handlers. No package
write dispatcher is exposed by the current compact interface.

Source provenance, declared version bounds and live results belong in the
[system catalog](../bridges/systems.md), [module catalog](../bridges/modules.md)
and package manifests. All six packages remain experimental, with
`verified: null` and empty live-tested matrices. The
[authoring guide](../guides/writing-integrations.md) describes the current package
contract and development commands.

## 5. Foundry-side implementation still required

An allowlist and a manifest do not install code inside Foundry. There is currently
no installable companion `module.json`/entrypoint that registers the package
operations, and no implemented bridge extension connecting them to the MCP.

Some package domain functions can be imported statically. The generated binding
files themselves contain top-level `return` statements and are not browser
modules. The legacy D&D5e/PF2e raw reads also need proper exported handlers and
explicit runtime permission checks. In particular, the PF2e generation-14
registry's `get_actor_data` entry is a placeholder; its existing generator uses
a separate script. Importing that registry mechanically would not implement the
legacy operation.

The remaining work needs an actual transport/extension contract covering:

- registration of installed operation names and their probes;
- authenticated selection of the connected Foundry client, world and execution
  user, including the permissions under which a handler runs;
- validated JSON arguments, structured success/error results and observed world
  identity;
- lifecycle, timeout and reconnect behavior that cannot substitute another world.

The current local bridge uses fixed routes. Adding an MCP-side route guess or
falling back to source evaluation would not supply the missing backend contract.
A custom named-operation backend is a separate, explicitly configured option;
it must not be presented as an implemented extension of the standard bridge.

## 6. Evidence and its limits

The [revision record](provider-revision-2026-11-29.md) contains the current
quality-gate, package-install and native test results. Native tests exercise
Foundry 13.351 and 14.371, including two simultaneous worlds, same-ID document
isolation, write/readback, restoration, stale snapshots and partially completed
creation. The worlds use a minimal synthetic system.

Those results establish generic native behavior. They do not exercise the
installed D&D5e, PF2e or Item Piles APIs, nor a deployed local bridge or ThreeHats
client. Package fixture tests, schema checks and generator drift checks remain
useful evidence at their own boundaries. Live matrices must be populated only
after the corresponding real combinations pass.

The earlier Python test counts and dependency-related blockers in the original
22 November discussion are historical. They are not the current test inventory
or the current reason integration calls remain unavailable.

## 7. Remaining design and review questions

The Node-only host, explicit activation, named reads and native write boundary
are implemented decisions. The useful remaining questions concern the missing
backend and supported combinations:

1. What registration and transport contract should expose installed named
   handlers through the local bridge?
2. Which exact game-system/module builds, execution-user permissions and failure
   scenarios must pass before a package receives live compatibility evidence?
3. If one Foundry generation needs incompatible upstream families, should the
   package use explicit internal profiles or separate selection metadata?
4. How should maintainers track fixes across independent generation packages?

The eventual contribution split should keep native correctness fixes, shared
provider/session infrastructure, optional integration hosting and individual
packages reviewable independently. Each contribution needs its relevant tests
and evidence; an integration contribution remains incomplete until its actual
Foundry-side implementation and live checks exist.
