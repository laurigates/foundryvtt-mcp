import { describe, expect, it } from 'vitest';
import { createContractAjv } from '../../integrations/ajv.js';
import { integrationOutputSchema } from '../catalog.js';
import { getAllTools } from '../definitions.js';

function wrapped(value: unknown) {
  return { target_id: '0', world_id: 'world', session_generation: 1, result: value };
}

const localReference: Record<string, unknown> = {
  type: 'object',
  $defs: { Value: { type: 'integer' } },
  properties: { value: { $ref: '#/$defs/Value' } },
  required: ['value'],
  additionalProperties: false,
};

describe('integration output schema resources', () => {
  it('accepts every core input contract under the shared strict schema policy', () => {
    for (const tool of getAllTools()) {
      expect(() => createContractAjv().compile(tool.inputSchema), tool.name).not.toThrow();
    }
  });

  it.each([
    ['absent', undefined],
    ['empty', ''],
    ['empty fragment', '#'],
    ['named fragment', '#root'],
    ['relative', 'schemas/output.json'],
    ['absolute', 'https://example.invalid/integration/output.json'],
  ])('preserves root-local references with an %s ID', (_name, id) => {
    const original = id === undefined ? localReference : { ...localReference, $id: id };
    const before = JSON.stringify(original);
    const schema = integrationOutputSchema('module_schema_read', original);
    const validate = createContractAjv().compile(schema);
    expect(validate(wrapped({ value: 4 }))).toBe(true);
    expect(validate(wrapped({ value: 'wrong' }))).toBe(false);
    expect(JSON.stringify(original)).toBe(before);
  });

  it('keeps recursive root references inside result', () => {
    const recursive = {
      type: 'object',
      properties: {
        value: { type: 'integer' },
        next: { anyOf: [{ type: 'null' }, { $ref: '#' }] },
      },
      required: ['value', 'next'],
      additionalProperties: false,
    };
    const schema = integrationOutputSchema('module_schema_read', recursive);
    const validate = createContractAjv().compile(schema);
    expect(validate(wrapped({ value: 1, next: { value: 2, next: null } }))).toBe(true);
    expect(validate(wrapped({ value: 1, next: { value: 'wrong', next: null } }))).toBe(false);
  });

  it('preserves nested resource IDs and their own local-reference scope', () => {
    const nested = {
      $id: 'root/schema.json',
      type: 'object',
      definitions: {
        Child: {
          $id: 'parts/child.json',
          type: 'object',
          $defs: { Label: { type: 'string' } },
          properties: { label: { $ref: '#/$defs/Label' } },
          required: ['label'],
          additionalProperties: false,
        },
      },
      properties: { child: { $ref: 'parts/child.json' } },
      required: ['child'],
      additionalProperties: false,
    };
    const schema = integrationOutputSchema('module_schema_read', nested);
    const validate = createContractAjv().compile(schema);
    expect(validate(wrapped({ child: { label: 'valid' } }))).toBe(true);
    expect(validate(wrapped({ child: { label: 7 } }))).toBe(false);
  });

  it('uses the same resource identity for equivalent schemas across targets', () => {
    const reordered = {
      additionalProperties: false,
      required: ['value'],
      properties: { value: { $ref: '#/$defs/Value' } },
      $defs: { Value: { type: 'integer' } },
      type: 'object',
    };
    expect(integrationOutputSchema('module_schema_read', reordered)).toEqual(
      integrationOutputSchema('module_schema_read', localReference),
    );
  });
});
