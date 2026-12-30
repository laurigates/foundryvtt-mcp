import { describe, expect, it } from 'vitest';
import { DEFAULT_TEST_URL, resolveTestUrl } from '../../tests/integration/target.js';

describe('integration test target (#331)', () => {
  it('defaults to the test container', () => {
    expect(resolveTestUrl({})).toBe(DEFAULT_TEST_URL);
    expect(resolveTestUrl({ FOUNDRY_TEST_URL: '' })).toBe(DEFAULT_TEST_URL);
  });

  it('ignores FOUNDRY_URL, which an .env file may point at a real server', () => {
    expect(resolveTestUrl({ FOUNDRY_URL: 'https://foundry.example.com' })).toBe(DEFAULT_TEST_URL);
  });

  it.each(['http://localhost:30000', 'http://127.0.0.1:30000', 'http://[::1]:30000'])(
    'accepts the local override %s',
    (url) => {
      expect(resolveTestUrl({ FOUNDRY_TEST_URL: url })).toBe(url);
    },
  );

  it.each(['https://foundry.example.com', 'http://localhost.example.com', 'localhost:30000', 'x'])(
    'refuses %s, because the specs write to the world',
    (url) => {
      expect(() => resolveTestUrl({ FOUNDRY_TEST_URL: url })).toThrow(/FOUNDRY_TEST_URL/);
    },
  );
});
