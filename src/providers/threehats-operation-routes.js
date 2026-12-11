/** Public ThreeHats relay read routes, inspected at relay commit 65ce83d6. */
export const THREEHATS_OPERATION_NAMES = Object.freeze([
  'world.info',
  'entity.get',
  'entities.search',
]);

function fields(args, names) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('Operation arguments must be an object');
  }
  for (const name of Object.keys(args)) {
    if (!names.includes(name)) {
      throw new Error(`Unexpected operation argument: ${name}`);
    }
  }
}

export function threeHatsOperationRequest(operation, args) {
  if (operation === 'world.info') {
    fields(args, []);
    return { method: 'GET', url: '/world-info', params: {} };
  }
  if (operation === 'entity.get') {
    fields(args, ['uuid']);
    if (typeof args.uuid !== 'string' || !/^[A-Za-z][A-Za-z0-9._-]{1,511}$/.test(args.uuid)) {
      throw new Error('uuid must be a Foundry document UUID');
    }
    return { method: 'GET', url: '/get', params: { uuid: args.uuid } };
  }
  if (operation === 'entities.search') {
    fields(args, ['query', 'filter', 'limit', 'excludeCompendiums', 'minified']);
    for (const key of ['query', 'filter']) {
      if (args[key] !== undefined && (typeof args[key] !== 'string' || args[key].length > 1000)) {
        throw new Error(`${key} must be a string of at most 1000 characters`);
      }
    }
    if (
      args.limit !== undefined &&
      (!Number.isSafeInteger(args.limit) || args.limit < 1 || args.limit > 500)
    ) {
      throw new Error('limit must be an integer from 1 to 500');
    }
    for (const key of ['excludeCompendiums', 'minified']) {
      if (args[key] !== undefined && typeof args[key] !== 'boolean') {
        throw new Error(`${key} must be a boolean`);
      }
    }
    return { method: 'GET', url: '/search', params: { ...args } };
  }
  throw new Error(`Unsupported ThreeHats read operation: ${operation}`);
}
