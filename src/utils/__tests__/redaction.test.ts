import { describe, expect, it } from 'vitest';
import { redactConfiguredSecrets } from '../redaction.js';

describe('provider diagnostic credentials', () => {
  it('redacts the native bridge key and nested external-provider credentials', () => {
    const configuration = {
      core: { restApiKey: 'fixture-bridge-key' },
      execution: {
        options: { headers: { authorization: 'Bearer fixture-token' }, password: 'fixture-pass' },
      },
    };
    expect(
      redactConfiguredSecrets(
        'Failed fixture-bridge-key / Bearer fixture-token / fixture-pass on target campaign',
        configuration,
      ),
    ).toBe('Failed [redacted] / [redacted] / [redacted] on target campaign');
  });

  it('redacts encoded URL credentials and sensitive query values without hiding the endpoint', () => {
    const configuration = {
      restUrl: 'https://user:fixture%2Fpass@bridge.test/api?token=fixture-token',
    };
    expect(
      redactConfiguredSecrets(
        'fixture/pass fixture%2Fpass fixture-token bridge.test',
        configuration,
      ),
    ).toBe('[redacted] [redacted] [redacted] bridge.test');
  });

  it('handles cyclic trusted plugin options and overlapping secrets', () => {
    const configuration: Record<string, unknown> = {
      apiKey: 'fixture-secret',
      restApiKey: 'fixture-secret-long',
    };
    configuration.loop = configuration;
    expect(redactConfiguredSecrets('fixture-secret-long fixture-secret', configuration)).toBe(
      '[redacted] [redacted]',
    );
  });
});
