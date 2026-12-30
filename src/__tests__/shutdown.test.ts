import { describe, expect, it, vi } from 'vitest';
import { onFirstTrigger } from '../shutdown.js';

describe('onFirstTrigger (#317)', () => {
  it('runs one shutdown when a second trigger arrives while the first is pending', async () => {
    let finish: () => void = () => {};
    const shutdown = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const trigger = onFirstTrigger(shutdown);

    const first = trigger('Stdin closed');
    await trigger('Received SIGTERM');
    expect(shutdown.mock.calls).toEqual([['Stdin closed']]);

    finish();
    await first;
    await trigger('Received SIGINT');
    expect(shutdown).toHaveBeenCalledTimes(1);
  });
});
