# Configuration

Configure one native Foundry connection with environment variables, or select an
explicit provider for each world in a target file. The schema is in
`src/config/targets.ts`; the [provider guide](providers-and-targets.md) documents
identity, extension and lifecycle contracts in detail.

## Native single target

```dotenv
FOUNDRY_URL=http://localhost:30000
FOUNDRY_USERNAME=Assistant
FOUNDRY_PASSWORD=your-world-user-password
FOUNDRY_WRITE_ENABLED=false
```

Point the MCP client at `node /absolute/path/to/foundryvtt-mcp/dist/index.js` and
supply these settings through its environment or the project's local `.env`.
Keep credentials out of tracked configuration examples.

| Variable | Purpose |
|---|---|
| `FOUNDRY_URL` | Native Foundry URL; not required with explicit targets |
| `FOUNDRY_USERNAME` / `FOUNDRY_PASSWORD` | Native world-user credentials |
| `FOUNDRY_USER_ID` | Optional direct user ID |
| `FOUNDRY_SOCKET_PATH` | Socket.IO path, default `/socket.io/` |
| `FOUNDRY_TIMEOUT` | Request timeout in milliseconds, default 10000 |
| `FOUNDRY_RETRY_ATTEMPTS` / `FOUNDRY_RETRY_DELAY` | Native connection retry settings; not write replay |
| `FOUNDRY_PROVIDER` | `socketio`, `legacy-rest`, `local-rest-api`, `threehats`, `rest-api` or `composite` |
| `FOUNDRY_API_KEY` / `FOUNDRY_REST_URL` | Local bridge key and URL, separate from ThreeHats credentials |
| `FOUNDRY_REST_RELAY_URL` / `FOUNDRY_REST_API_KEY` / `FOUNDRY_REST_CLIENT_ID` | ThreeHats or explicitly declared custom named endpoint settings |
| `FOUNDRY_REST_CONTRACT` / `FOUNDRY_REST_RUNTIME_PATH` / `FOUNDRY_REST_OPERATIONS_JSON` | Required contract/path and optional exact read allowlist for custom `rest-api`; not ThreeHats settings |
| `FOUNDRY_EXPECTED_WORLD_ID` / `FOUNDRY_EXPECTED_ORIGIN` | Single-target identity checks; origin must be observable by the chosen upstream |
| `FOUNDRY_WRITE_ENABLED` | Single-target write opt-in, default false; only native writes are supported |
| `FOUNDRY_INTEGRATION_PACKAGES_JSON` | Explicit single-target package identity/location allowlist, default empty |
| `FOUNDRY_TARGET_ID` | Single-target routing ID, default `default` |
| `FOUNDRY_TARGETS_FILE` / `FOUNDRY_TARGETS_JSON` | Mutually exclusive explicit target configuration |
| `LOG_LEVEL` | Logging level, default `info` |

`runtimeMode`, `executeJsPath` and their old environment settings are rejected.
There is no JavaScript transport opt-in. `USE_REST_MODULE` is ignored.

## Multiple targets and visible provider selection

```json
{
  "version": 1,
  "targets": [
    {
      "id": "native-world",
      "label": "Native campaign",
      "expectedWorldId": "world-a",
      "writeEnabled": false,
      "provider": {
        "kind": "socketio",
        "baseUrl": "https://foundry-a.example.invalid",
        "usernameEnv": "WORLD_A_USER",
        "passwordEnv": "WORLD_A_PASSWORD"
      }
    },
    {
      "id": "relay-world",
      "label": "ThreeHats campaign",
      "expectedWorldId": "world-b",
      "provider": {
        "kind": "threehats",
        "relayUrl": "https://relay.example.invalid",
        "clientId": "replace-with-paired-client",
        "apiKeyEnv": "THREEHATS_KEY"
      }
    }
  ]
}
```

Replace every placeholder and `.invalid` address. Set `FOUNDRY_TARGETS_FILE` to
this file's absolute path. Every target in a multi-target file requires an
expected world ID. Calls must specify `target_id`, independent of which targets
are online. Explicit targets have their own credentials and write flags.

`list_targets` and `get_target_status` show `providerDetails` with a readable
provider label; composites show native core and execution backend separately.
Select `local-rest-api` for the maintainer's fixed read API, `threehats` for
ThreeHats, `rest-api` only for a server implementing the explicit custom named
contract, or `external` for an explicitly installed provider plugin. Capabilities
are checked again on every call.

## Optional REST bridge augment

The maintainer's [local REST bridge](https://github.com/laurigates/foundryvtt-local-rest-api)
consists of a Foundry module and a Node bridge server. Its read API needs a GM
browser client connected to the world. Follow that project's deployment guide
for installation and authentication.

To retain native core access and its established optional bridge augmentation:

```dotenv
FOUNDRY_URL=http://localhost:30000
FOUNDRY_USERNAME=Assistant
FOUNDRY_PASSWORD=your-world-user-password
FOUNDRY_REST_URL=http://127.0.0.1:3030
FOUNDRY_API_KEY=your-local-bridge-key
```

An explicit native target uses paired `restUrl` and `restApiKeyEnv`. The bridge
can augment prepared values, dice, compendium and diagnostics reads. The native
connection owns the cache and all document writes. A failed optional bridge read
can retain the existing native/local fallback; this does not switch providers
or replay writes.

For a standalone fixed-route bridge use `kind:"local-rest-api"`, `baseUrl` and
`apiKeyEnv`. For composite runtime reads use `kind:"composite"` with native
`core` and an explicit `execution` object. A composite requires both connections
to be ready and identify the same world; it does not provide degraded failover.

## Optional integration packages

Each target defaults to `integrationPackages:[]`. Add exact identities and local
locations to activate packages, for example:

```json
"integrationPackages": [
  { "kind": "system", "id": "dnd5e", "path": "systems/dnd5e" },
  { "kind": "module", "id": "item-piles", "path": "modules/item-piles" }
]
```

The backend must implement the package's exact named operations and probes.
Current standard local bridge and ThreeHats APIs do not implement these package
contracts. Use `list_operations` to inspect availability; `read_operation`
dispatches only supported, schema-validated named reads. Core mutation tools
remain explicit and use authenticated Socket.IO.

See [Writing integrations](writing-integrations.md) for generation variants,
compatibility evidence and package authoring, and [Providers and targets](providers-and-targets.md)
for external plugins, custom HTTP contracts, identity limitations and troubleshooting.
