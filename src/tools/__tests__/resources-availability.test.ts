import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { describe, expect, it } from 'vitest';
import type { TransportMode } from '../../foundry/transport.js';
import { assertResourceAvailable, getAllResources, getAvailableResources } from '../resources.js';

const uris = (mode: TransportMode): string[] =>
  getAvailableResources(mode).map((resource) => resource.uri);

describe('MCP resource availability by transport (#333)', () => {
  it('offers every resource in dual mode, so none is left unclassified', () => {
    expect(uris('dual')).toEqual(getAllResources().map((resource) => resource.uri));
  });

  it('leaves the snapshot-only resources out of REST-only mode', () => {
    expect(uris('rest')).toEqual([
      'foundry://actors',
      'foundry://items',
      'foundry://scenes/current',
      'foundry://world/settings',
      'foundry://system/diagnostics',
    ]);
  });

  it('leaves only system diagnostics out of Socket.IO mode', () => {
    const hidden = uris('dual').filter((uri) => !uris('socket').includes(uri));
    expect(hidden).toEqual(['foundry://system/diagnostics']);
  });

  it.each(['foundry://scenes', 'foundry://journals', 'foundry://users', 'foundry://combat'])(
    'rejects a REST-only read of %s with the reason instead of empty data',
    (uri) => {
      expect(() => assertResourceAvailable(uri, 'rest')).toThrow(
        expect.objectContaining({
          code: ErrorCode.InvalidRequest,
          message: expect.stringContaining('requires the Socket.IO transport'),
        }),
      );
      expect(() => assertResourceAvailable(uri, 'socket')).not.toThrow();
    },
  );

  it('names the bridge settings for diagnostics in Socket.IO mode', () => {
    expect(() => assertResourceAvailable('foundry://system/diagnostics', 'socket')).toThrow(
      /FOUNDRY_API_KEY with FOUNDRY_REST_URL/,
    );
  });

  it('rejects an unknown URI as an invalid parameter', () => {
    expect(() => assertResourceAvailable('foundry://nope', 'dual')).toThrow(
      expect.objectContaining({ code: ErrorCode.InvalidParams }),
    );
  });
});
