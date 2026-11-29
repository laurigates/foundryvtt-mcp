/**
 * Vitest global setup for integration tests.
 * Checks explicit world credentials and reachability of Foundry's join endpoint.
 * Authentication and a launched world's snapshot are verified by the tests.
 */

import type { FoundryClientConfig } from '../../src/providers/types.js';

export function liveConfiguration(env: NodeJS.ProcessEnv): FoundryClientConfig {
  const baseUrl = env.FOUNDRY_URL || 'http://localhost:30001';
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    // URL errors may retain the original input, including credentials.
    throw new Error('Live tests require a valid HTTP(S) FOUNDRY_URL');
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error(
      'Live tests require an HTTP(S) FOUNDRY_URL without credentials, query or fragment',
    );
  }
  if (!(env.FOUNDRY_USERNAME || env.FOUNDRY_USER_ID) || !env.FOUNDRY_PASSWORD) {
    throw new Error(
      'Live tests require explicit world-user FOUNDRY_USERNAME or FOUNDRY_USER_ID and FOUNDRY_PASSWORD; container download credentials do not configure a world user',
    );
  }
  const timeoutInput = env.FOUNDRY_TIMEOUT;
  const timeout = timeoutInput === undefined ? 15000 : Number(timeoutInput);
  if (
    (timeoutInput !== undefined && !/^\d+$/.test(timeoutInput)) ||
    !Number.isSafeInteger(timeout) ||
    timeout <= 0
  ) {
    throw new Error('Live tests require FOUNDRY_TIMEOUT to be a positive integer in milliseconds');
  }
  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    ...(env.FOUNDRY_USERNAME ? { username: env.FOUNDRY_USERNAME } : {}),
    ...(env.FOUNDRY_USER_ID ? { userId: env.FOUNDRY_USER_ID } : {}),
    password: env.FOUNDRY_PASSWORD,
    ...(env.FOUNDRY_SOCKET_PATH ? { socketPath: env.FOUNDRY_SOCKET_PATH } : {}),
    timeout,
  };
}

/** A session response from /join is reachability evidence, not world readiness. */
export function isJoinResponse(response: Response, joinUrl: string): boolean {
  const cookie = response.headers.get('set-cookie');
  if (!cookie || !/(?:^|[,;]\s*)session=[^;\s,]+/.test(cookie)) {
    return false;
  }
  if (response.status === 200) {
    return true;
  }
  if (response.status !== 302) {
    return false;
  }
  const location = response.headers.get('location');
  if (!location) {
    return false;
  }
  const redirect = new URL(location, joinUrl);
  const join = new URL(joinUrl);
  // The auth implementation accepts a cookie-setting redirect. Limit that
  // case to the same world join/game path; /setup and remote redirects fail.
  return (
    redirect.origin === join.origin &&
    [join.pathname, join.pathname.replace(/\/join$/, '/game')].includes(redirect.pathname)
  );
}

export async function waitForJoinEndpoint(
  baseUrl: string,
  options: { maxWaitMs?: number; pollIntervalMs?: number; requestTimeoutMs?: number } = {},
): Promise<void> {
  const deadline = Date.now() + (options.maxWaitMs ?? 120000);
  const joinUrl = `${baseUrl.replace(/\/+$/, '')}/join`;
  while (Date.now() < deadline) {
    const controller = new AbortController();
    const remaining = deadline - Date.now();
    const timer = setTimeout(
      () => controller.abort(),
      Math.min(options.requestTimeoutMs ?? 5000, remaining),
    );
    try {
      const response = await fetch(joinUrl, {
        redirect: 'manual',
        signal: controller.signal,
        headers: { Origin: new URL(baseUrl).origin },
      });
      const reachable = isJoinResponse(response, joinUrl);
      await response.body?.cancel();
      if (reachable) {
        return;
      }
    } catch {
      // Unreachable or incomplete startup; retry only within the fixed budget.
    } finally {
      clearTimeout(timer);
    }
    const pause = Math.min(options.pollIntervalMs ?? 2000, deadline - Date.now());
    if (pause > 0) {
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
  throw new Error(
    'Foundry did not expose a world join session within the wait budget; install a system, launch the test world and configure its user before running live tests',
  );
}

export async function setup(): Promise<void> {
  const configuration = liveConfiguration(process.env);
  console.log('Waiting for the configured Foundry world join endpoint...');
  await waitForJoinEndpoint(configuration.baseUrl);
  console.log(
    'Foundry join endpoint reachable; live tests will verify authentication and world data',
  );
}
