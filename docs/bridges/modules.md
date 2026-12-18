# Module bridge catalog

This catalog lists the module integrations shipped with the MCP server. Follow
each package README for installation, dependencies, operations, examples and
limitations. Provider selection and target configuration are documented in the
[provider guide](../guides/providers-and-targets.md).

## Foundry version policy

The supported integration scope starts at **Foundry VTT 13, inclusive**. Foundry
12 and earlier are outside this scope. A minimum of 13 does not establish support
for every subsequent generation: the upstream contract, package restrictions and
operation probes can narrow the usable versions further.

The table distinguishes that scope from **actually verified live combinations**.
An experimental adapter with passing local tests or runtime probes has not thereby
been verified in a real Foundry world. Foundry and upstream execution ranges use
inclusive `minimum`/`maximum` bounds and nullable `verified` evidence. All shipped
range verification remains `null`, with `tested: []`; upstream's own Foundry
verification is a separate declaration.

Each row is an independent package in `modules/<id>/<generation>/`. The loader
reads only the target's configured `integrationPackages` identity/location
allowlist, then selects its exact generation and checks installed versions,
provider support and readiness. A missing `15/` package does not fall back to
`14/` or `13/`. A flat third-party package must also be allowlisted and use the
current range fields; the old version arrays are not accepted. Copying files or
setting `integrationsEnabled: true` alone does not activate a package.

## Included modules

| Module / generation package | Module version used (upstream) | Adapter version / updated | Pinned upstream source | Declared execution range / reference checks | Status / verified live combinations |
|---|---|---|---|---|---|
| [Item Piles / 13](../../modules/item-piles/13/README.md) (`item-piles`) | **[3.3.4](https://github.com/fantasycalendar/FoundryVTT-ItemPiles/releases/tag/3.3.4)** (release) | `0.2.1` / `2026-11-22` | Commit [85ab9714](https://github.com/fantasycalendar/FoundryVTT-ItemPiles/commit/85ab971406623fb1c5d01eb1f093fe4855ede6e4) | **Foundry 13**; Item Piles minimum/maximum **3.3.4** for every operation; new reference probes check APIs/dependencies | Experimental / **none** |
| [Item Piles / 14](../../modules/item-piles/14/README.md) (`item-piles`) | **[3.3.4](https://github.com/fantasycalendar/FoundryVTT-ItemPiles/releases/tag/3.3.4)** (release) | `0.2.1` / `2026-11-22` | Commit [85ab9714](https://github.com/fantasycalendar/FoundryVTT-ItemPiles/commit/85ab971406623fb1c5d01eb1f093fe4855ede6e4) | **Foundry 14**; Item Piles minimum/maximum **3.3.4** for every operation; new reference probes check APIs/dependencies | Experimental / **none** |

The original Item Piles `get_items` binding and internal capability probe remain
unchanged, but the host now applies the exact **3.3.4** package range to it as
well. It cannot bypass that range or cross generation boundaries.

Each variant contains **40 operation contracts: 13 reads and 27 writes**. Reads
are indexed by `list_operations` and invoked through `read_operation` only when
the backend implements the exact versioned name and `#probe`. Standard local
bridge and ThreeHats providers do not implement the bundled Item Piles names;
allowlisting this package does not add those routes upstream. A separately
configured backend implementation is required.

The 27 mutation contracts and their workflows remain fixture/reference material.
They are unavailable through the current read-only MCP adapter interface, even
with target writes enabled. Supported generic core writes use native Socket.IO
and do not substitute for Item Piles transactions. Consult each README for
contract behavior, input/output schemas and limitations.

The upstream source reference was inspected on **2026-11-22**. The configuration
and range migration preserves that dated source baseline; it does not claim a
new upstream release check or any live verification.

## Reading and maintaining the catalog

The **module version used (upstream)** is the external module release or tag
inspected for this integration; it is not our adapter version. If upstream has
neither releases nor tags, that column contains the full commit hash instead.
The **adapter version** identifies our integration package, and the **pinned
upstream source** identifies the exact inspected code. These values are separate
from the version observed in a connected world and from live compatibility tests.

Use the latest official release compatible with the row's Foundry generation as
the synchronization reference. If the project has no releases, use the latest
compatible official tag; if there are neither releases nor tags, use a compatible
default-branch commit and display its full hash as the upstream
version. Always record the resolved commit, source-check date and any pending
alignment in the package README. A newer reference becomes the adapter's baseline
only after its contract has been inspected and the integration aligned.

Follow the complete [upstream source reference policy](../guides/writing-integrations.md#upstream-source-references).
Keep this catalog and the individual README consistent when changing a package's
adapter version, source baseline or Foundry restrictions. Record performed live
tests separately in `compatibility.tested`, matching range `verified` values and
`upstream.verifiedAt`. Updating
`14/` does not change the baseline of `13/`, even when both originally used the
same upstream release.

See also the [system bridge catalog](systems.md) and the
[module package structure](../../modules/README.md).
