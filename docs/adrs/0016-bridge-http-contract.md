# ADR-016 — The bridge HTTP contract as the REST source

**Status** Proposed\
**Date** 2026-12-30\
**Amends** [ADR-015 §2](0015-extension-boundaries.md#decision)\
**Related** [ADR-011](0011-dual-mode-transport.md) and [the design discussion](https://github.com/laurigates/foundryvtt-mcp/pull/304#issuecomment-8072639488)

## Context

An independent server can supply a few prepared reads to an existing Socket.IO
session. The client already knows how to call the bridge and how to handle
a missing route. Loading third-party code into the MCP process would expose
Foundry credentials and create a second public API to maintain.

## Decision

A server implementing the bridge HTTP contract may serve as the REST source.
[foundryvtt-local-rest-api](https://github.com/laurigates/foundryvtt-local-rest-api)
remains the reference implementation and the only one tested by this project.
A backend can use any language. It must check `x-api-key` on protected routes
and return the bridge's [response envelope](https://github.com/laurigates/foundryvtt-local-rest-api/blob/main/docs/adrs/0003-response-contract.md)
with `success` and `data`. Bridge 3.0 request signing belongs to the hop from
the bridge to its Foundry module.

In dual mode, the authenticated `GET /api/world` must return a non-empty
`data.id` equal to the Socket.IO snapshot's `world.id`. The current client
checks the envelope only. It must withhold REST data until the IDs match,
including after reconnect, and keep native reads available on failure.
A backend may implement just this route and the operations it serves.

| HTTP request | Capability in [the source table](../../src/foundry/capabilities.ts) |
| --- | --- |
| `GET /api/world` | `world-info` in REST-only mode and the authenticated connection probe |
| `GET /api/status` | `connection-health` after a timeout, reachability only, no API key |
| `GET /api/actors`, `GET /api/actors/:id` | `actor-derived` in dual mode, `actors` in REST-only mode |
| `GET /api/items` | `items` in REST-only mode |
| `GET /api/scenes/current`, `GET /api/scenes/:id` | `scenes` in REST-only mode |
| `GET /api/compendium/search` | `compendium` |
| `GET /api/diagnostics/logs`, `GET /api/diagnostics/search`, `GET /api/diagnostics/errors` | `logs` |
| `GET /api/diagnostics/health` | `system-health` |
| `POST /api/dice/roll` | `dice` |

## Consequences

Each target uses the existing dual mode. The capability table and existing
tool and resource gates still determine what the MCP offers. An absent route
uses the existing fallback or reports unavailability. REST is limited to
reads and dice. No JavaScript source crosses the transport. Writes require
opt-in, Foundry permissions and authenticated Socket.IO `modifyDocument`.
