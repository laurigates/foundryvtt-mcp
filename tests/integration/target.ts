/**
 * Which FoundryVTT the `live` integration project runs against (#331).
 *
 * Global setup (main process) and the specs (workers) both resolve the target
 * here, so they cannot disagree. `FOUNDRY_URL` is ignored on purpose: mise, just
 * and bun load it from .env files, where it may name a real server, and
 * mutations.integration.test.ts writes to the world it connects to.
 */

export const DEFAULT_TEST_URL = 'http://localhost:30001';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function isLocalHttpUrl(value: string): boolean {
  try {
    const { protocol, hostname } = new URL(value);
    return (protocol === 'http:' || protocol === 'https:') && LOCAL_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

/** `FOUNDRY_TEST_URL`, or the test container; throws unless it is on this machine. */
export function resolveTestUrl(env: Record<string, string | undefined>): string {
  const url = env.FOUNDRY_TEST_URL || DEFAULT_TEST_URL;
  if (!isLocalHttpUrl(url)) {
    throw new Error(
      `FOUNDRY_TEST_URL must be an http(s) URL on localhost, 127.0.0.1 or [::1], got "${url}": the integration specs write to the world they connect to`,
    );
  }
  return url;
}
