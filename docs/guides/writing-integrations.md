# Writing system and module integrations

An integration is a reviewed local contract package selected explicitly by each
target's `integrationPackages` allowlist. Put system packages in
`systems/<upstream-id>/<foundry-generation>/` and module packages in
`modules/<upstream-id>/<foundry-generation>/`. Keep the exact upstream ID,
including hyphens. Display titles do not participate in identity or routing.

The Node host validates contracts and dispatches named operations. It does not
send binding source to a provider or evaluate it in a Foundry session. There is
no Python worker or subprocess adapter runtime. Public MCP discovery exposes
`list_operations` and `read_operation`, with availability and schemas resolved
for the requested target. Mutating adapter operations are unavailable through
that interface; supported core document writes use native Socket.IO.

## Package structure

Each numeric directory is a complete independent package, for example
`modules/example-module/13/`, `modules/example-module/14/`, or
`systems/example-system/14/`. A future `15/` package follows the same convention,
but requires its own implementation and checks before it becomes usable.

Every generation package includes `manifest.json`, `README.md`, and the fixed
JavaScript bindings and probes it declares. Colocated `tests/` directories hold
package contract tests. The shared loader is identical for both families.
Bindings are local implementation references and fixture-test resources; their
presence does not register a named operation in an external backend.

Keep runtime files and helpers within the generation directory. Bindings and
probes cannot escape it through `..` or symlinks. Do not import source from a
sibling generation: copying `14/` must not require `13/`. An optional README at
the upstream-ID root can index available generations; it is not an adapter.

The D&D 5e, PF2e and Item Piles packages describe reads and mutations with
package-local helpers, generated bindings, contract tests and pinned source
references. Their raw-read schemas remain unchanged. These are experimental
contracts; local fixtures do not establish live compatibility or an implemented
provider route.

## Install a third-party adapter

An external repository can distribute this layout or one complete generation
as a release artifact. Installation is local:

1. Obtain and review the source or release. Install the upstream system/module
   normally in Foundry as well; the MCP package does not install it.
2. Copy the complete generation directory into the server package root, keeping
   the exact ID: `modules/<id>/14/` or `systems/<id>/14/`. An external absolute
   location is also supported. Do not merge different variants into one directory.
3. Run `npm run check:integrations` and `npm run test:bindings` for packages in
   the checkout. A package can provide its own generator/tests; runtime loading
   does not require a generator.
4. Add the exact identity and location to the intended target:

   ```json
   {
     "integrationPackages": [
       { "kind": "module", "id": "example-module", "path": "modules/example-module/14" }
     ]
   }
   ```

   Relative paths resolve against the installed server package root, not the
   working directory. An absolute path can identify a reviewed external package.
   An ID directory such as `modules/example-module` authorizes its generation
   variants; an exact numeric directory authorizes only that variant. For an
   exact package directory with a nonnumeric name, also specify
   `foundryGeneration`. Manifest identity and generation must agree with the
   allowlist. An omitted or empty list authorizes no runtime packages.
5. Configure a provider that independently implements every required named read
   and readiness probe. The built-in local bridge and ThreeHats providers support
   their documented APIs; they do not implement the bundled system/module names.
   Installing contract files does not extend an upstream API.
6. Refresh/reconnect the target or restart the server. Inspect `list_systems`,
   `list_modules`, `get_target_status` and `list_operations` for selected
   generations, observed versions, unavailable operations and load failures.

There is no central hardcoded list of supported IDs. Runtime loading reads only
configured identities and locations. Build and package-check commands use a
separate offline discovery helper. `integrationsEnabled` remains a master switch,
but `true` does not authorize unlisted directories. Manifest validity, generation,
installed package, version ranges, provider support and readiness must all agree.

Treat package sources, generators and tests as trusted local code. The server
never clones repositories, installs dependencies or accepts arbitrary code in an
MCP call. Keep external packages in a maintained checkout/image: edits inside a
transient `npx` cache or installed dependency may disappear on upgrade. Loading
and generation selection need no network access.

### Create a new package

```bash
npm run create:integration -- --kind module --id example-module --foundry 14
```

Use `--kind system` for a system package. The scaffold deliberately stays
unavailable until its binding/probe contract and provider implementation exist
and the target allowlists it. Fill in schemas, permissions, compatibility ranges,
source references and README, then add contract tests. Existing packages are not
overwritten. The scaffold creates local files; it activates nothing in Foundry.

### Migrating a flat package

A legacy `modules/<id>/manifest.json` or `systems/<id>/manifest.json` without
`foundryGeneration` retains the flat-layout migration path when explicitly
allowlisted. It must use the current `compatibility.foundry` and
`compatibility.upstream` objects: `foundryVersions` and `integrationVersions`
arrays are no longer valid. Flat and numeric variants of the same ID cannot
coexist; ambiguity is an error.

For a versioned package, move the complete directory under its actual generation,
add matching `foundryGeneration`, fix local paths and test it. Public operation
identifiers remain stable; the target chooses the implementation. Do not borrow
another generation when its own package is missing.

## Manifest contract

[`src/integrations/manifest.ts`](../../src/integrations/manifest.ts) is the source
of truth. Version 1 requires:

| Field | Meaning |
|---|---|
| `schemaVersion`, `protocolVersion` | Both currently `1` |
| `kind` | `system` or `module` |
| `id` | Exact upstream and configured package identity |
| `foundryGeneration` | Integer 13 or later, matching a numeric directory; omitted only by legacy flat packages |
| `adapterVersion`, `updatedAt` | This adapter's version and update date |
| `status` | `experimental` or `supported` |
| `upstream` | Repository, inspected source reference, upstream date and separate live-verification date; unknowns are `null` |
| `compatibility` | Foundry/upstream ranges, optional system IDs and actual live-tested combinations |
| `operations` | One or more operation definitions |

An operation defines `id`, `description`, `inputSchema`, `outputSchema`,
`binding`, `probe` and `readOnly`. Inputs/outputs are validated against JSON
Schema. Its identifier in `list_operations` and `read_operation` is:

```text
system_{id}_{operation}
module_{id}_{operation}
```

For example, `module_item-piles_get_items` preserves `item-piles`. The loader
rejects invalid names and collisions among variants eligible for the same
generation. Separate generations can implement the same identifier. Identity
fields are stored separately; the host does not recover them by splitting names.
These identifiers do not create additional entries in MCP `tools/list`.

Query `list_operations` with `target_id`; use its `operation` filter to retrieve
one selected operation's input/output schemas. Invoke an available read with:

```json
{
  "name": "read_operation",
  "arguments": {
    "target_id": "campaign",
    "operation": "module_item-piles_get_items",
    "arguments": { "actor_uuid": "Actor.REPLACE_ACTOR_ID" }
  }
}
```

Different targets may provide different schemas for the same identifier. The
chosen target owns validation, so one target does not suppress another's schema.

### Output schemas and reference scope

An operation's `outputSchema` describes its own value. The index describes a
wrapper containing `target_id`, `world_id`, `session_generation` and `result`;
`read_operation` returns the value in `result`. The operation schema is embedded
as a separate JSON Schema resource. Root-local references such as `#/$defs/Value`
and recursive `#` still address the result, not the wrapper.

Absolute/relative `$id` values and nested resource scopes are preserved.
Anonymous, empty-ID and fragment-only roots receive a synthetic absolute base
on a reserved `.invalid` host using the operation name and canonical schema.
These are identifiers, not network addresses. No result values or `$ref` strings
are rewritten. Each schema gets its own Ajv resource scope, so duplicate IDs in
other targets/packages do not overwrite it.

Keep schemas self-contained and compatible with the strict repository validator.
The loader provides no network schema resolver. Test invalid input/output, local
references, recursion, nested IDs and the wrapped schema through the MCP client.

### Compatibility ranges and verification

`foundryGeneration` first selects the package: `14.370` selects `14/`. This is
separate from the session generation counter used to fence stale work. Unknown
Foundry versions and missing variants withhold that package without affecting
other targets or generic core access.

Both compatibility ranges then constrain execution:

```json
{
  "compatibility": {
    "foundry": { "minimum": "14", "verified": null, "maximum": "14" },
    "upstream": { "minimum": "3.3.4", "verified": null, "maximum": "3.3.4" },
    "tested": []
  }
}
```

`minimum` and `maximum` are inclusive. A bare-integer maximum such as `"14"`
covers that generation's builds; a dotted maximum such as `"3.3.4"` is an exact
upper bound. Values are numeric dotted versions with optional prerelease/build
suffixes, not expressions such as `^3.3.4`. Unknown versions fail a bounded range.
An absent bound leaves that side open. A scaffold can be unbounded, but that does
not claim compatibility or replace deliberate production bounds.

`verified` records evidence; it is not an execution pin. Leave it absent or
`null` until a real live test establishes that version, then add the actual
`compatibility.tested` combination. A verified value outside its range or without
a matching recorded test version is invalid. Upstream's own Foundry `verified`
declaration belongs in the source record; copying it here would fabricate
adapter verification.

The generation-14 system packages and both Item Piles variants constrain upstream
execution to their inspected source version. Generation-13 system raw reads use
the inspected baseline as a minimum and leave the upper bound open for that
narrower source-data contract. These declared ranges are not live support
claims. All shipped `verified` values remain `null` and `tested` remains empty
until real checks are recorded. Optional `compatibility.systems` restricts module
system IDs without requiring a corresponding local system adapter.

The integration maintenance scope begins at Foundry 13. A versioned package
also enforces its own exact generation. Probes may narrow ranges further using
actual build/API requirements; they cannot widen a rejected manifest range.
Foundry generation, inspected upstream version and adapter version remain three
separate identities. Updating one variant does not advance another's source pin.

## Runtime names and probes

The provider receives an operation name, validated JSON arguments and
`{ readOnly: true }`. A versioned name is, for example,
`module.example-module.14.get_items`; its probe is
`module.example-module.14.get_items#probe`. A system uses the `system.` prefix.
Both names must be supported before the manager probes or advertises the read.
The MCP host never submits script source or an arbitrary method path.

Generated bindings describe the Foundry-side contract: resolve UUIDs in the
selected world, call the upstream API and return JSON data. A backend or trusted
local provider plugin independently implements the name and preserves that
contract. The `rest-api` provider denotes the explicit custom
`foundry-mcp-named-v1` contract; it is not a claim that the local bridge or
ThreeHats exposes a generic dispatcher. See [Providers and targets](providers-and-targets.md)
for the supported built-ins and external provider registration.

A probe returns `{ "ready": true }` or `{ "ready": false, "reason": "..." }`.
Check the actual world, system/module and operation API. An active module flag
alone is insufficient. Probes run on activation and before each call; loss of
readiness removes the operation from availability. Return document summaries or
plain data, not live Foundry Document instances.

Each call keeps its original target/session context. Transport sends recheck it,
and delayed continuations cannot dispatch after the context closes. Ordinary
work stays serialized while a tracked provider request settles. If a write was
already dispatched and execution was not conclusively rejected, its failure is
`outcome_unknown`; never retry or substitute a different mutation automatically.

The package sources retain mutating contract examples and runtime ownership/GM
checks, but the public adapter interface does not dispatch them. Target
`writeEnabled: true` only permits supported core Socket.IO writes; it does not
turn `read_operation` into a mutation endpoint. A roll that creates chat, consumes
resources or triggers mutating hooks must remain classified as a write.

## Shared helpers and generated contracts

Large packages keep authored source under their own `src/` directory and generate
standalone bindings/probes. Item Piles uses registry entries containing
`id`, `description`, `readOnly`, schemas, `requiredMethods` and `handler`.
Handlers receive `(args, runtime)` and must be self-contained when serialized;
use that runtime parameter instead of hidden imported dependencies.

The generator embeds the runtime factory and selected handler. A probe only
constructs the runtime and checks readiness; it never runs the handler. Checked-in
manifest/binding/probe output is deterministic. `--check` compares fresh in-memory
output without writing; `--write` regenerates it and detects obsolete files.

```bash
npm run generate:integrations
npm run check:integrations
npm run test:bindings
```

These offline commands discover generation packages without hardcoded IDs. An
optional package-local `build.mjs` supports `--write` and `--check`; hand-authored
packages need no generator. Existing system/Item Piles aliases select their
packages across generations. This offline discovery never changes a target's
runtime allowlist.

The manifest/protocol version remains `1`; this branch's range migration changes
the compatibility fields, including flat packages. `target_id` belongs to the
outer MCP call. Inner fields such as `source_uuid` and `target_uuid` refer to
world documents. Preserve public input/output contracts when extending a package.

Probes are currently sequential. Every supported operation incurs its own
readiness roundtrip; generated source helpers do not imply runtime batching.

## Systems, modules and core data

The system matching the world and Foundry generation is selected independently
of active modules. Every target owns an allowlist and integration manager. A
missing or incompatible optional adapter leaves generic core access and
independent module contracts usable.

Malformed authorized packages are recorded as local integration errors. Public
name collisions withhold every eligible conflicting package, never choose a
winner by load order. Unselected broken variants remain diagnostic. Runtime
`loadIntegrations(packageRoot)` with no package list loads nothing. Development
and smoke checks explicitly call `discoverIntegrations(packageRoot)` to inspect
all local packages with strict validation.

The optional `actor-projection.json` belongs in the selected generation package.
Projection lookup validates identity and generation independently of whether
executable adapter operations are authorized or match the installed upstream
version. Generic document reads and historical HP/AC display mapping stay usable
when an optional adapter is unavailable. Missing/unknown projections retain raw
system data and generic HP fallback; they do not borrow another generation's
fields or validation bounds.

Follow [core, system and module call selection](core-system-module-calls.md).
Current runtime instances allow installed wrappers to participate; do not bypass
them through a captured base prototype. No global module/system/core priority or
automatic mutation fallback is implemented.

## Upstream source references

The adapter version identifies our package. The upstream source baseline identifies
the external module or system code inspected and used to align that package.
Record both: an adapter update date alone cannot identify its upstream contract.

Apply reference selection to the actual upstream module/system ID **and the
Foundry generation of the directory**. A repository may
publish several products: inspect the release assets/manifest and choose the
latest compatible release for this package, not an unrelated repository-wide
latest release. The latest overall release may require a newer Foundry generation;
in that case the older directory stays on the latest compatible release, with
its own source-check date. Do not backport by changing only a version number.

Choose the synchronization reference in this order:

1. **Latest official published release compatible with this generation**, when
   the project has releases. Record its version/tag
   and a link to that specific release; label a prerelease explicitly if selected.
2. **Latest compatible official tag**, only when upstream has no releases. Record the tag and
   its source link, resolving annotated tags to the underlying commit.
3. **Current default-branch commit**, only when upstream has neither releases nor
   tags and that code is compatible with the selected generation. Use the
   **full commit hash as the upstream version**, with an immutable
   commit link. Do not invent a release number or use the branch name as a version.

For all three cases, record the full resolved commit SHA. A release/tag URL alone
does not pin the source if the reference later moves. Select a release rather than
newer untagged branch work while a release exists; when choosing among tags, check
the upstream version/date convention rather than relying on lexical tag ordering.
An unavailable repository or failed lookup does not prove that releases or tags
are absent: leave the reference unknown or record the check as incomplete.
If no eligible upstream reference supports the requested generation, record that
gap and leave the relevant rules operations unavailable. An older raw-data
compatibility operation may remain explicitly unpinned; do not present it as a
reviewed integration of an older system release.

"Latest" means latest when checked, so record that date. The reference selected
for synchronization becomes the **used source baseline** only after its relevant
code has been inspected and the adapter aligned with its contract. If the latest
reference is ahead of the inspected baseline, list both and mark synchronization
as pending. Do not advance the baseline merely because a newer release exists.

Each package README records these fields separately. Put the linked upstream
system/module release near the top of the README, visibly separate from the
adapter version. A generation-specific directory still needs its own upstream
reference even when its only operation preserves an older raw-read contract.
Inspect and document that narrower contract before recording its release pin.

| Field | Required documentation |
|---|---|
| Adapter version / update | `adapterVersion` and `updatedAt` from this package |
| Foundry generation | Directory name and matching `foundryGeneration` |
| Upstream repository | Official source repository |
| Upstream source version / kind | Used release version, tag name, or full commit hash; identify which kind it is |
| Upstream source commit | Full resolved SHA and immutable source link |
| Upstream release / commit date | Publication date for a release; commit date for a tag or commit baseline |
| Source inspected on | Date the relevant upstream code was examined |
| Latest reference checked on | Check date and latest reference found; identify any pending alignment |
| Foundry scope / runtime checks | Exact selected generation, narrower build/API requirements and actual operation gates |
| Live verification / tested combinations | Only performed live checks, separately from source inspection and fixtures |

Unknown source fields stay explicitly unrecorded. Missing provenance is not a
commit-only fallback. When a baseline is established, use the existing manifest
fields without changing the schema:

- `upstream.repository`: official repository URL.
- `upstream.reference`: `<release-or-tag>@<full-commit-SHA>` for a release/tag,
  or just `<full-commit-SHA>` when neither releases nor tags exist.
- `upstream.updatedAt`: the documented upstream release/commit date.
- `upstream.verifiedAt`: date of an actual live verification; keep `null` after
  source inspection alone. Record checked combinations in `compatibility.tested`.

Source-inspection and latest-reference-check dates belong in the README. A
documentation-only check does not require an adapter version bump. If metadata
is generated, update its authored source and regenerate the checked-in manifest.

Keep the [module bridge catalog](../bridges/modules.md) and
[system bridge catalog](../bridges/systems.md) aligned with package metadata and
README source records. The root README links to these catalogs and stays generic;
installation instructions, specific APIs and usage examples belong in individual
package READMEs.

## Documentation and tests

Each README follows the source-reference record above and documents exposed
operations and limitations. The installed upstream version is a session
observation, separate from the adapter version and the inspected source baseline.

Test input validation, DTO results, incorrect system/module context, API absence,
and binding execution behavior. Verify two targets cannot share mutable adapter
state and that a new upstream version cannot silently change an existing public
tool schema. Add explicit versioned operations if the public contract cannot
remain compatible.

Run:

```bash
npm test
npm run build
npm run smoke:integrations
npm run smoke:pack
```

The packed smoke loads the installed distribution's manifests and compiles their
contracts from a different working directory. It verifies the package boundary,
not a live Foundry API. Update `compatibility.tested` only after the corresponding
live test has actually been performed.
