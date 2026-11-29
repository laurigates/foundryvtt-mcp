# Providers and target configuration

One Node MCP process can connect to several independently configured Foundry
worlds. Each **target** owns its provider, credentials, cache, operation queue,
identity, integration state and write setting. It does not launch Foundry worlds.

## Run the overhaul branch

These features are on `feat/multiworld-provider-overhaul`, not a new npm release:

```bash
git clone --branch feat/multiworld-provider-overhaul https://github.com/p4535992/foundryvtt-mcp.git
cd foundryvtt-mcp
bun install --frozen-lockfile
bun run build
```

Point your MCP client at `node` and the checkout's absolute `dist/index.js` path.
Copy [the example](../../examples/targets.example.json) to a local configuration,
replace its placeholders, and set `FOUNDRY_TARGETS_FILE` to its absolute path.

## Choose a provider explicitly

Provider names describe different contracts. They are not interchangeable aliases
for a generic REST server. The built-in choices and the extension point are:

| `provider.kind` | Connection and supported work | Document writes | Runtime operations |
|---|---|---|---|
| `socketio` | Native Foundry authentication, world snapshot, document broadcasts and core tools | Authenticated `modifyDocument`, when the target opts in | No named runtime executor |
| `legacy-rest` | Compatibility with the old `/api/*` configuration and handlers | Unavailable | No package executor |
| `local-rest-api` | The maintainer's local bridge: fixed `/api/*` routes, `{success,data}` responses | Unavailable | Only the bridge's implemented read names and dice without chat |
| `threehats` | ThreeHats relay: an explicit `clientId`, `/world-info`, `/clients`, `/get`, `/search` | Unavailable | Only the implemented ThreeHats read names |
| `rest-api` | A custom server explicitly implementing `foundry-mcp-named-v1` | Unavailable | Explicitly configured named reads and probes |
| `external` | A trusted provider module installed at an explicit local file path | Unavailable through this extension point | The module's declared named reads |
| `composite` | Native `core` plus an explicitly chosen `execution` provider for the same world | Through the native core only | Through the configured execution provider |

`list_targets` and `get_target_status` expose `provider` for compatibility and
`providerDetails` for display. The latter includes a stable ID and readable label;
a composite reports both `core` and `execution`. Capability lists, tool-specific
support and operation diagnostics explain what the selected connection can do.
Credentials and provider module paths are not part of this display object.

The server does not substitute a different provider when a connection fails.
Each tool call checks the selected target's current capabilities. Enabling
`writeEnabled` on an HTTP-only target cannot create a write capability.

## Single-target compatibility

Existing environment configuration still describes one target named `default`:

```dotenv
FOUNDRY_URL=http://localhost:30000
FOUNDRY_USERNAME=Assistant
FOUNDRY_PASSWORD=your-world-user-password
FOUNDRY_WRITE_ENABLED=false
```

With no API key this selects `socketio`. With `FOUNDRY_API_KEY`,
`FOUNDRY_REST_URL` and native credentials, the historical bridge augments that
Socket.IO target. A key without the complete combination retains `legacy-rest`.
An explicit `FOUNDRY_PROVIDER=socketio` is not changed by a key alone.

Choose the local bridge directly with `FOUNDRY_PROVIDER=local-rest-api`,
`FOUNDRY_REST_URL` and `FOUNDRY_API_KEY`. Choose ThreeHats with:

```dotenv
FOUNDRY_PROVIDER=threehats
FOUNDRY_REST_RELAY_URL=https://relay.example.invalid
FOUNDRY_REST_API_KEY=your-relay-key
FOUNDRY_REST_CLIENT_ID=your-paired-client-id
FOUNDRY_EXPECTED_WORLD_ID=your-world-id
FOUNDRY_WRITE_ENABLED=false
```

The two API keys are separate. Legacy `FOUNDRY_PROVIDER=composite` combines
Socket.IO with ThreeHats. Use a target file to choose another execution provider
or to load an external provider. `USE_REST_MODULE` remains a no-op.

## Target files and identity

Set exactly one of `FOUNDRY_TARGETS_FILE` or `FOUNDRY_TARGETS_JSON`. The format is
`{"version":1,"targets":[...]}`; a bare target array is also accepted. Explicit
targets do not inherit global credentials or `FOUNDRY_WRITE_ENABLED`, and do not
require a global `FOUNDRY_URL`.

| Target field | Meaning |
|---|---|
| `id` | Unique, stable local routing ID, e.g. `campaign-a` |
| `label` | Optional display label |
| `provider` | One of the explicit contracts above |
| `expectedWorldId` | Required for **every target when several are configured**, and for every composite; one standalone target may pin its first observed world |
| `expectedOrigin` | Optional expected Foundry origin, when the upstream can report it |
| `writeEnabled` | Target-local document write opt-in, default `false` |
| `integrationsEnabled` | Enables the optional integration manager, default `true` |
| `integrationPackages` | Explicit package identity/location allowlist, default `[]` |

Use `usernameEnv`, `passwordEnv`, `apiKeyEnv` or `restApiKeyEnv` instead of literal
credentials. Each names an environment variable; a literal and an environment
reference for the same field are rejected. External `options` also resolve
explicit `tokenEnv` and `secretEnv` fields at their top level. Arbitrary strings
in the JSON are not interpolated.

World identity is independent of the local target ID. Reconnecting to a different
world does not silently change the binding. With several targets, `target_id` is
required even when only one is online. With one target, it may be omitted.

### Local REST API

```json
{
  "id": "local-reads",
  "expectedWorldId": "my-world",
  "provider": {
    "kind": "local-rest-api",
    "baseUrl": "http://127.0.0.1:3030",
    "apiKeyEnv": "LOCAL_BRIDGE_KEY"
  }
}
```

This provider maps fixed operations to the actual bridge routes: world, actor,
item, scene and compendium reads; health; and dice evaluation with
`sendToChat:false`. It validates each route's arguments, including the bridge's
100-result search limit. It does not expose log endpoints or a complete world
cache that this API does not supply.

The bridge requires its Foundry module, its Node bridge server and a connected
GM browser client. Its current world response does not report an observed Foundry
origin. Do not set `expectedOrigin` for a standalone bridge unless its deployed
API actually reports that value: the provider refuses to manufacture it from the
configuration or the bridge URL. In a composite, the native core verifies the
target-level origin while both components verify the configured world ID.

### ThreeHats

```json
{
  "id": "threehats-reads",
  "expectedWorldId": "my-world",
  "provider": {
    "kind": "threehats",
    "relayUrl": "https://relay.example.invalid",
    "apiKeyEnv": "THREEHATS_KEY",
    "clientId": "my-paired-client"
  }
}
```

The configured client must match exactly one `/clients` entry. Its world and
system are checked against `/world-info`; an available public URL supplies the
observed Foundry origin. Actor and item searches use `/search` and actor details
use `/get` with a document UUID. Search summaries do not invent prepared actor
values. The ThreeHats rarity filter, scene projection, compendium core tool,
diagnostics API and remote dice tool are not claimed by this implementation.

This provider never calls `/execute-js` or a supposed `/mcp/operation` endpoint.
The actual upstream contract is kept separate from custom named-operation servers.

### Composition and optional native augmentation

```json
{
  "id": "campaign",
  "expectedWorldId": "my-world",
  "expectedOrigin": "https://foundry.example.invalid",
  "writeEnabled": false,
  "provider": {
    "kind": "composite",
    "core": {
      "kind": "socketio",
      "baseUrl": "https://foundry.example.invalid",
      "usernameEnv": "FOUNDRY_USER",
      "passwordEnv": "FOUNDRY_PASSWORD"
    },
    "execution": {
      "kind": "local-rest-api",
      "baseUrl": "http://127.0.0.1:3030",
      "apiKeyEnv": "LOCAL_BRIDGE_KEY"
    }
  }
}
```

`execution.kind` can be `local-rest-api`, `threehats`, `rest-api` or `external`.
Core calls and writes remain on `core`; package reads use `execution` only if it
implements their exact operation and probe names. Both connections must be ready
and identify the same world and system. Known Foundry generations must agree.
A failed execution connection makes the composite unavailable; configure a
separate native target if independent core access is needed.

A Socket.IO provider can also opt into the older read augmentation using paired
`restUrl` and `restApiKeyEnv`, with native credentials retained. This augments
prepared values, dice, compendium and diagnostics reads inside the native
provider and has its existing read fallback/cooldown policy. It is distinct from
composite execution. Native writes always stay on Socket.IO.

### Explicit custom named-operation HTTP contract

`rest-api` is reserved for a separately implemented custom endpoint. Neither
ThreeHats nor the local bridge is assumed to implement it. Required fields are
`contract:"foundry-mcp-named-v1"`, `relayUrl`, `apiKeyEnv` (or `apiKey`),
`clientId` and `runtimePath`; `operations` is an exact allowlist of read names.
`core.snapshot` is implicit. Add a package operation **and** its `#probe` name
only when the server implements both.

The host posts `{clientId,operation,args,write:false}` to the configured path.
Every successful response must be:

```json
{
  "success": true,
  "result": {},
  "identity": {
    "worldId": "my-world",
    "origin": "https://foundry.example.invalid"
  }
}
```

A `core.snapshot` result must conform to `src/providers/snapshot.ts` and agree
with that identity. Missing or mismatched identity invalidates the connection.
Failures use `{success:false,error:...}`. No JavaScript source is transported,
redirects are disabled, and `core.modify_document` is rejected. Old `runtimeMode`
and `executeJsPath` settings are rejected instead of switching protocols.

The custom snapshot has no native broadcasts. Use `refresh_world_data` for
changes made by other clients. This custom protocol has fixture coverage; it is
not evidence that an upstream service already implements it.

### External provider modules

An external target declares a stable `id`, an absolute local `.js`, `.mjs` or
`.cjs` `modulePath`, and provider-specific `options`:

```json
{
  "id": "future-service",
  "expectedWorldId": "my-world",
  "provider": {
    "kind": "external",
    "id": "acme-read-api",
    "modulePath": "/opt/foundry-providers/acme.mjs",
    "options": { "apiKeyEnv": "ACME_KEY" }
  }
}
```

The module exports `providerPlugin` with `apiVersion:1`, the matching `id`, and
`createProvider(config)`. Its result implements `FoundryProvider`, has
`kind:"external"`, a capability `Set`, `supportsTool`, `supportsOperation` and
`getTransportMode`, and creates a fresh instance for each target. The registry
rejects conflicting plugin identities, reused instances, unnamed runtime access
and claimed `core.write`. Compose with Socket.IO for document writes.

These are trusted Node modules with the host process's privileges, not sandboxed
scripts. The host imports only explicitly configured local files; it does not
scan directories, download modules or accept remote import URLs. Embedders can
use `FoundryMCPServer.create()` or inject a loaded registry's provider factory.

## Package allowlists and compact operation discovery

Installed files alone do not activate executable integrations. For example:

```json
"integrationPackages": [
  { "kind": "system", "id": "dnd5e", "path": "systems/dnd5e" },
  { "kind": "module", "id": "item-piles", "path": "modules/item-piles" }
]
```

Paths are relative to the installed MCP package root or absolute local package
paths. Identity and location must agree; overlapping or duplicate locations are
rejected. The observed Foundry generation selects the exact variant. Compatibility
bounds, active system/module, named operation support, probes and schemas all
have to pass. See [Writing integrations](writing-integrations.md).

The standard local bridge and ThreeHats currently do **not** implement the
shipped `system.*`/`module.*` package operations and probes. Those operations stay
unavailable, with a reason in status. Enabling an allowlist does not install
handlers in Foundry or create an API the upstream has not implemented.

MCP discovery contains at most 33 core tools, five management tools,
`list_operations` and `read_operation`; package count does not expand `tools/list`.
Use `list_operations` with `target_id`, optional `kind`/`id`/`operation` filters,
and `offset`/`limit` (default 50, maximum 100). An exact operation filter includes
its schemas. Invoke a listed read using:

```json
{
  "name": "read_operation",
  "arguments": {
    "target_id": "campaign",
    "operation": "module_item-piles_get_items",
    "arguments": { "actor_uuid": "Actor.example" }
  }
}
```

This call succeeds only when the backend implements the required operation and
probe. Old individual adapter tool names are not callable aliases. There is no
generic mutation dispatcher. Existing core mutation tools remain explicit.

`list_targets`, `get_target_status`, `list_systems`, `list_modules` and
`reconnect_target` remain available while worlds are offline. Resources are
qualified, e.g. `foundry://targets/campaign/actors`; old aliases remain available
for one ready, capable target. Core content retains its shape and adds target
provenance in `_meta`.

## Lifecycle, freshness and limits

Each target serializes operations independently. Refresh, reconnect or close
invalidates older continuations and late responses. Queues wait for locally
tracked requests to settle before ordinary work proceeds; a local timeout cannot
undo work already accepted by a remote server.

HTTP providers without an identity envelope check identity before and after a
read. This detects observed world changes, but cannot detect a complete world
switch and return between the probes. Native Socket.IO follows document
broadcasts; fixed HTTP APIs do not pretend to have the same cache or freshness.

Writes require the target flag, native capability and Foundry permissions. A
lost or malformed acknowledgement after dispatch is `outcome_unknown`: inspect
the world before deciding whether to retry. There is no automatic write replay,
cross-target fallback or distributed transaction.

Fixture HTTP servers, unit tests and package smoke checks do not establish live
Foundry compatibility. `minimum`/`maximum` express declared bounds;
`verified:null` and `tested:[]` explicitly mean that no live combination is being
claimed. See the [current revision record](../discussions/provider-revision-2026-11-29.md).
