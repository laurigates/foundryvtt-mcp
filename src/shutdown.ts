/**
 * @fileoverview Shutdown trigger shared by signals and the stdin close
 */

/**
 * Wraps `shutdown` so that only the first trigger runs it. A signal can follow
 * the stdin close (a client escalates when the server is slow to exit), and
 * stdin emits both `end` and `close` (#317).
 *
 * @param shutdown - runs the shutdown and exits; receives the first reason
 * @returns a handler that ignores every call after the first
 */
export function onFirstTrigger(
  shutdown: (reason: string) => Promise<void>,
): (reason: string) => Promise<void> {
  let triggered = false;
  return async (reason) => {
    if (triggered) {
      return;
    }
    triggered = true;
    await shutdown(reason);
  };
}
