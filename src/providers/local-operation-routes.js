/**
 * The real local bridge has one HTTP route per operation (ADR-0006).
 * This table is deliberately closed: adding a name requires a bridge handler,
 * validator and route. It is not a generic remote dispatcher.
 */
const searches = {
  'actors.search': { path: '/api/actors', fields: ['query', 'type', 'limit'] },
  'items.search': { path: '/api/items', fields: ['query', 'type', 'rarity', 'limit'] },
  'scenes.search': { path: '/api/scenes', fields: ['query', 'limit'] },
  'compendium.search': {
    path: '/api/compendium/search',
    fields: [
      'query',
      'packType',
      'itemType',
      'spellLevel',
      'source',
      'compendiumId',
      'limit',
      'offset',
    ],
  },
};
const documents = {
  'actors.get': '/api/actors/',
  'items.get': '/api/items/',
  'scenes.get': '/api/scenes/',
};
const emptyReads = {
  'world.info': '/api/world',
  'scenes.current': '/api/scenes/current',
  'diagnostics.health': '/api/diagnostics/health',
};

export const LOCAL_OPERATION_NAMES = Object.freeze([
  ...Object.keys(searches),
  ...Object.keys(documents),
  ...Object.keys(emptyReads),
  'dice.roll',
]);

function fields(args, allowed) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('Operation arguments must be an object');
  }
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) {
      throw new Error(`Unexpected operation argument: ${key}`);
    }
  }
  // Core handlers may include absent optional values. Validate the original
  // keys first, so an unknown key is never accepted merely because it is undefined.
  return Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined));
}

function text(value, field, maximum = 100) {
  if (typeof value !== 'string' || value.length > maximum) {
    throw new Error(`${field} must be a string of at most ${maximum} characters`);
  }
}

/** Returns only a fixed route and validated data. No caller-selected URL or source. */
export function localOperationRequest(operation, args) {
  if (Object.hasOwn(emptyReads, operation)) {
    fields(args, []);
    return { method: 'GET', url: emptyReads[operation] };
  }
  if (Object.hasOwn(documents, operation)) {
    args = fields(args, ['id']);
    // URL normalization treats these as navigation; encodeURIComponent preserves them.
    if (
      typeof args.id !== 'string' ||
      !/^[A-Za-z0-9._-]{1,50}$/.test(args.id) ||
      args.id === '.' ||
      args.id === '..'
    ) {
      throw new Error('id must be a nonempty document identifier');
    }
    return { method: 'GET', url: documents[operation] + encodeURIComponent(args.id) };
  }
  if (Object.hasOwn(searches, operation)) {
    const { path, fields: allowed } = searches[operation];
    args = fields(args, allowed);
    for (const [field, value] of Object.entries(args)) {
      if (['limit', 'offset', 'spellLevel'].includes(field)) {
        const [minimum, maximum] =
          field === 'limit' ? [1, 100] : field === 'offset' ? [0, 100000] : [0, 9];
        if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
          throw new Error(`${field} must be an integer from ${minimum} to ${maximum}`);
        }
      } else {
        text(value, field, ['query', 'source'].includes(field) ? 100 : 50);
      }
    }
    return { method: 'GET', url: path, params: { ...args } };
  }
  if (operation === 'dice.roll') {
    args = fields(args, ['formula', 'reason', 'advantage', 'disadvantage', 'sendToChat']);
    text(args.formula, 'formula', 50);
    if (!args.formula.trim() || !/^[0-9d\s+\-()]+$/.test(args.formula)) {
      throw new Error('Invalid dice formula');
    }
    if (args.reason !== undefined) {
      text(args.reason, 'reason', 200);
    }
    for (const flag of ['advantage', 'disadvantage', 'sendToChat']) {
      if (args[flag] !== undefined && typeof args[flag] !== 'boolean') {
        throw new Error(`${flag} must be a boolean`);
      }
    }
    if (args.sendToChat === true) {
      throw new Error('This read operation cannot post a chat message');
    }
    return { method: 'POST', url: '/api/dice/roll', data: { ...args, sendToChat: false } };
  }
  throw new Error(`Unsupported local bridge operation: ${operation}`);
}
