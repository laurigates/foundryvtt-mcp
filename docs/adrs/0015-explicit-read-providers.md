# ADR-015: Explicit providers, named reads and native writes

**Status:** Implemented on `feat/multiworld-provider-overhaul`; live verification pending

**Date:** 2026-11-29

## Context

The original overhaul placed targets and integrations behind a provider boundary,
but conflated real ThreeHats endpoints with a proposed generic named dispatcher.
It also retained script transport and REST document mutation paths. This made a
provider name imply capabilities that the upstream API had not implemented and
allowed package count to expand the MCP tool catalog.

The current requirements retain multiple independent targets and generation
packages, keep the host Node-only, use named operations without source transport,
and keep document writes on authenticated Socket.IO. The architecture must stay
open to both existing REST services and future external providers.

## Decisions

### 1. Name each actual transport contract

`socketio`, `legacy-rest`, `local-rest-api` and `threehats` describe their actual
protocols. Local REST API uses fixed `/api/*` routes and `{success,data}`; ThreeHats
uses its paired-client read routes. Neither is assumed to provide a generic
operation dispatcher. Tool-specific support narrows broad capabilities.

A separate `rest-api` kind remains only for an explicitly implemented custom
`foundry-mcp-named-v1` server. It requires a path, an exact read operation allowlist
and response-bound world/origin identity. Missing identity invalidates the
connection, including during snapshot loading.

Target status exposes a readable `providerDetails` object. Composites expose
both `core` and `execution`, so users can see which provider handles each role.
There is no cross-provider fallback after failure.

### 2. Keep the provider extension point explicit

An `external` provider declares an ID and an absolute local JavaScript module
path. The module exports a versioned provider factory. The registry validates its
identity, rejects reused instances and rejects `core.write`. It accepts only
named read invocations. Modules are trusted local host code, not an untrusted
execution sandbox; remote module URLs and implicit directory scanning are absent.

A composite always owns a native Socket.IO core and an explicitly selected
execution provider. Both connections must be ready and identify the same world
and system. A monotonically observed pair of child generations invalidates
operations when either child changes, including a plugin generation reset.

### 3. Separate optional package contracts from native core access

Runtime integrations require exact `{kind,id,path,foundryGeneration?}` allowlist
entries. Installed files alone do not activate executable packages. Development
and packaging commands can still deliberately discover package directories.

Core projections and existing write-validation bounds remain independent of
optional executable package availability. Descriptor failures do not remove basic
stored values or disable native bounds. Path and identity violations still fail
rather than weakening containment checks.

Each package declares Foundry and upstream `minimum`, `verified` and `maximum`
values. Declared ranges and source inspection are distinct from live evidence.
A non-null verified version needs a matching tested record. Existing packages
remain `verified:null`, `tested:[]` until an actual live combination is exercised.

### 4. Dispatch names, never source

The host invokes named operations and probes with validated JSON arguments.
Binding files remain package reference and test assets. They are not sent to a
remote execution API. All script transport options are removed and rejected.

The local bridge and ThreeHats currently lack the shipped system/module handlers
and probes. The host reports these operations as unavailable; an allowlist does
not pretend to install backend functionality. Adding support requires an actual
Foundry-side named handler and corresponding provider mapping or custom contract.

### 5. Keep writes explicit and native

All current document writes use the authenticated Socket.IO `modifyDocument`
protocol, target write opt-in and Foundry permissions. REST/external execution
rejects mutations. There is no `core.modify_document` HTTP escape hatch.
Unknown outcomes after possible dispatch remain unknown even when a backend
throws a custom error or a non-Error value. They are never replayed automatically.

### 6. Bound MCP discovery

Core tools keep their names. Optional reads use a paginated `list_operations`
index and `read_operation`, preserving exact package IDs in operation keys.
Schemas are returned for an exact operation lookup and validated again at call
time. There is no generic mutation dispatcher and no individual-adapter tool
alias. Maximum discovery is 33 core + five management + two operation tools,
independent of installed package count.

Schema validators use independent resource registries so reused `$id` values do
not collide across packages, targets or refreshes. Public errors and diagnostic
metadata redact configured credentials without altering successful game data.

## Consequences and limits

Provider selection is configurable and inspectable. Existing native single-target
usage remains valid; multiple targets require configured world IDs and explicit
routing. New providers can be installed without changing the core factory switch,
but must conform to the contract and supply their own real backend implementation.

HTTP services without response-bound identity use before/after identity probes.
A world switch and return wholly between those probes remains undetectable. The
local bridge currently does not report a Foundry origin; configuration is never
substituted for an observation. Native core can verify origin in a composite.

This revision intentionally breaks branch-only script execution, relay writes,
automatic executable package discovery and individual adapter MCP tool calls.
The migration is documented in [Backward compatibility](../guides/backward-compatibility.md).
Fixture servers and package smoke tests do not establish real Foundry support;
verification evidence is recorded in the [revision record](../discussions/provider-revision-2026-11-29.md).

This ADR supersedes ADR-011's Python, implicit package discovery, script transport,
relay-write and dynamic per-operation tool decisions. Its target isolation and
session lifecycle principles remain in force.
