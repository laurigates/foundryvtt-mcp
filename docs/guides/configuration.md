# Configuration Guide

## Environment Variables

Copy `.env.example` and set the required values:

```bash
cp .env.example .env
```

### Required / conditional authentication

| Variable | Required when | Description |
|----------|---------------|-------------|
| `FOUNDRY_URL` | Always | Active Foundry world URL (e.g. `https://foundry.example.com` or `http://localhost:30000`). |
| `FOUNDRY_USERNAME` | Socket.IO mode | Foundry user name. |
| `FOUNDRY_PASSWORD` | Socket.IO mode | Foundry user password. |
| `FOUNDRY_API_KEY` | Optional REST bridge | The key of the [REST bridge](#optional-rest-bridge-augment). With `FOUNDRY_REST_URL` and Socket.IO credentials it enables dual mode. |
| `FOUNDRY_REST_URL` | Optional REST bridge | The bridge server's URL (e.g. `http://localhost:3030`), an http/https URL. Without it, a set `FOUNDRY_API_KEY` selects the deprecated REST-only mode. |

### Optional

| Variable | Default | Description |
|----------|---------|-------------|
| `FOUNDRY_USER_ID` | — | 16-char user document `_id`; an **alternative to `FOUNDRY_USERNAME`** in Socket.IO mode (bypasses username resolution). |
| `FOUNDRY_SOCKET_PATH` | `/socket.io/` | Custom Socket.IO endpoint for reverse-proxy route prefixes. |
| `FOUNDRY_WRITE_ENABLED` | `false` | Allow the mutating MCP tools **only** with an active authenticated Socket.IO connection and Foundry GM/owner permissions. |
| `LOG_LEVEL` | `info` | Logging verbosity (`debug`, `info`, `warn`, `error`) |
| `NODE_ENV` | `development` | Environment mode |
| `FOUNDRY_TIMEOUT` | `10000` | Request timeout in ms (minimum 1) |
| `FOUNDRY_RETRY_ATTEMPTS` | `3` | Retries after a failed request (minimum 0) |
| `FOUNDRY_RETRY_DELAY` | `1000` | Delay between retries in ms (minimum 1) |
| `CACHE_ENABLED` | `true` | Enable response caching |
| `CACHE_TTL_SECONDS` | `300` | Cache duration in seconds (minimum 1) |
| `CACHE_MAX_SIZE` | `1000` | Maximum cache entries (minimum 1) |

## Server Settings

```env
# Logging
LOG_LEVEL=info  # debug, info, warn, error

# Performance
FOUNDRY_TIMEOUT=10000      # Request timeout (ms)
FOUNDRY_RETRY_ATTEMPTS=3   # Retry failed requests
```

## Security

- Limit FoundryVTT user permissions to the minimum required.
- Use HTTPS for remote Foundry instances; ensure the reverse proxy supports WebSocket upgrades.
- Keep Foundry passwords and optional REST keys in private environment/client settings, not in source control.
- Keep `FOUNDRY_WRITE_ENABLED=false` until you intend to use write tools, and monitor logs.

## FoundryVTT Authentication

By default the MCP server connects through authenticated Socket.IO using a standard Foundry account. No Foundry module is required for the supported world-snapshot reads or Socket.IO writes. The optional [REST bridge](#optional-rest-bridge-augment) adds what only code inside Foundry can see, alongside the Socket.IO session (dual mode). See the [capability matrix — connection modes](./capabilities.md#connection-modes) for the canonical, mode-specific tool support.

### Socket.IO setup

1. Ensure FoundryVTT is running with an active world (not on the setup screen)
2. Create or use an existing FoundryVTT user account with appropriate permissions
3. Add credentials to your `.env` file

### Authentication Flow

The server authenticates through a four-stage flow:

1. Requests `/join` to obtain a session cookie.
2. Resolves a user name to a document ID via Socket.IO `getJoinData` (unless `FOUNDRY_USER_ID` is supplied).
3. Submits credentials to `POST /join` to authenticate the session.
4. Opens an authenticated Socket.IO connection and requests the world snapshot using the `world` event.

This flow runs against the Foundry URL and does not require an open browser tab on the client PC.

### Required permissions

The Foundry user needs access to the documents the tools will read. Write operations also require appropriate GM/owner permissions and `FOUNDRY_WRITE_ENABLED=true`; an active Socket.IO session is mandatory. Pack search is not part of the default world snapshot and requires the optional REST bridge.

### Optional: REST bridge augment

The REST bridge is [laurigates/foundryvtt-local-rest-api](https://github.com/laurigates/foundryvtt-local-rest-api). In dual mode it adds prepared dnd5e values (AC, character max HP, save totals), Foundry's dice engine, compendium search, logs and system health to the Socket.IO session. The [capability matrix](./capabilities.md#tools-by-mode) lists what it changes per tool. Socket.IO stays primary: writes, combat, journals and live updates never go through the bridge, and a failed bridge call falls back to the Socket.IO answer.

It has two parts, because module code runs in the browser and cannot serve HTTP:

- a **Foundry module**, which runs in a browser client and reads the game data;
- a **bridge server** (Node.js, port `3030` by default), which serves the REST API, logs in to Foundry as its own world user, and relays each request to the module.

The bridge answers only while a **Gamemaster is logged in through a browser** with the module enabled. Without that client, the bridge answers HTTP 500 after its `REQUEST_TIMEOUT` (5 s by default), and dual mode serves the Socket.IO answers. The MCP then skips the bridge for that capability for 30 seconds, so only the first call in each window waits; `get_health_status` shows the bridge as "Reachable, answering with errors" and lists the pauses.

**Status:** the module is released (current release v2.1.2; compatibility minimum 13, verified 14.369, maximum 14). The two bridge defects that blocked dual mode, [laurigates/foundryvtt-local-rest-api#8](https://github.com/laurigates/foundryvtt-local-rest-api/issues/8) (actor reads and search filters, so no prepared AC, max HP or save totals) and [laurigates/foundryvtt-local-rest-api#6](https://github.com/laurigates/foundryvtt-local-rest-api/issues/6) (diagnostics routing and the missing compendium route), were fixed in its [PR #4](https://github.com/laurigates/foundryvtt-local-rest-api/pull/4) and shipped in v2.1.0. Dual mode was checked by hand on 2026-11-26 against a live dnd5e world: `get_health_status`, `get_actor_details` (prepared AC and save totals), `search_compendium`, `roll_dice` (Foundry's dice engine), `get_system_health` and `get_recent_logs` all answered through the bridge. If a route misbehaves, dual mode still falls back to the Socket.IO answer or an "unavailable" label.

Setup (the module's [usage guide](https://github.com/laurigates/foundryvtt-local-rest-api/blob/main/docs/usage.md#installation) has the full bridge-server configuration):

1. In Foundry, go to **Setup → Add-on Modules → Install Module** and paste the manifest URL `https://github.com/laurigates/foundryvtt-local-rest-api/releases/latest/download/module.json`. Enable the module in your world, turn on **Enable REST API** in its module settings and copy the generated API key.
2. Configure the bridge server from the `bridge-server/` directory of a checkout of that repository: the Foundry URL, the API key, and the world user it logs in as. Start it and check `http://localhost:3030/api/status`.
3. Keep a Gamemaster logged in through a browser.
4. Add to the MCP's `.env`, alongside the Socket.IO credentials:
   ```env
   FOUNDRY_API_KEY=your_api_key_here
   FOUNDRY_REST_URL=http://localhost:3030
   ```

`FOUNDRY_URL` keeps pointing at Foundry itself. `get_health_status` shows the mode (`Socket.IO + REST bridge (dual)`) and the bridge's state: reachable, unreachable (no answer), up but without an answer from Foundry (usually no Gamemaster logged in through a browser), answering with errors (5xx), last request rejected (4xx) or unusable response, with the last error and any running pauses.

**Deprecated REST-only mode.** `FOUNDRY_API_KEY` without Socket.IO credentials, or with credentials but no `FOUNDRY_REST_URL`, still selects the old REST-only mode, in which `FOUNDRY_URL` must point at the bridge. The second case is deliberate: the MCP does not guess that such a configuration meant dual mode. It has no writes, combat, journals, chat or live updates, and logs a warning at startup. Set `FOUNDRY_URL` to Foundry and `FOUNDRY_REST_URL` to the bridge to move to dual mode.

### HTTP contract for the optional REST source

A separate HTTP server can implement a subset of the bridge routes in any
language. Point `FOUNDRY_REST_URL` at its base URL and configure the same
`FOUNDRY_API_KEY` on both sides. Keep the native credentials and
`FOUNDRY_URL` configured. The reference bridge remains the only implementation
tested by this project.

Check the `x-api-key` header on protected requests. Return HTTP 401 or 403
for an invalid key, 400 for invalid input and 404 for an unsupported route.
Use the bridge's JSON response shapes, including the `success` and `data`
envelope. Request signing in bridge 3.0 covers its connection to the Foundry
module. The MCP client sends the API key.

Start with an authenticated `GET /api/world`. For a Socket.IO world whose
`world.id` is `north`, a minimal dual-mode response is

```json
{"success":true,"data":{"id":"north"}}
```

The client compares the exact ID before using the bridge. A missing or
different ID leaves Socket.IO available, makes dice fall back to the local
roller and keeps REST data out of results. Check the bridge error in
`get_health_status`. A later request can repeat the probe, subject to the
existing cooldowns. A replacement snapshot requires a new check. Keep the
backend bound to that world for the session, since individual route replies
do not carry a world ID.

For example, to serve only compendium searches, also implement
`GET /api/compendium/search` with the bridge query parameters, including
`limit` and `offset`. The client maps its opaque cursor to the offset.
See [the response mappers](../../src/foundry/rest-mappers.ts) for field
names and [the capability matrix](capabilities.md) for fallbacks. Actor
reads, diagnostics and dice can be implemented independently.
`GET /api/status` is an unkeyed reachability check after a timeout and
cannot establish identity. The HTTP contract permits reads and dice only.
Never send JavaScript source. Document writes use Socket.IO exclusively.
