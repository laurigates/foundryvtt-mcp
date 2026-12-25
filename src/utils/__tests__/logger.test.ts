import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockConfig = vi.hoisted(() => ({
  logLevel: 'info' as 'debug' | 'info' | 'warn' | 'error',
}));
vi.mock('../../config/index.js', () => ({ config: mockConfig }));

async function getLogger(level: typeof mockConfig.logLevel = 'info') {
  mockConfig.logLevel = level;
  return (await import('../logger.js')).logger;
}

function spyOnConsole() {
  return {
    debug: vi.spyOn(console, 'debug').mockImplementation(() => {}),
    info: vi.spyOn(console, 'info').mockImplementation(() => {}),
    warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
    error: vi.spyOn(console, 'error').mockImplementation(() => {}),
  };
}

describe('Logger', () => {
  let consoleSpy: ReturnType<typeof spyOnConsole>;

  beforeEach(() => {
    vi.resetModules();
    consoleSpy = spyOnConsole();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('log level filtering', () => {
    it('logs debug diagnostics to stderr when the level is debug', async () => {
      const logger = await getLogger('debug');
      logger.debug('test message');
      expect(consoleSpy.error).toHaveBeenCalledWith(expect.stringContaining('DEBUG: test message'));
      expect(consoleSpy.debug).not.toHaveBeenCalled();
    });

    it('does not log debug messages when the level is info', async () => {
      const logger = await getLogger('info');
      logger.debug('test message');
      expect(consoleSpy.error).not.toHaveBeenCalled();
      expect(consoleSpy.debug).not.toHaveBeenCalled();
    });

    it('logs info diagnostics to stderr when the level is info', async () => {
      const logger = await getLogger('info');
      logger.info('test message');
      expect(consoleSpy.error).toHaveBeenCalledWith(expect.stringContaining('INFO: test message'));
      expect(consoleSpy.info).not.toHaveBeenCalled();
    });

    it('logs warnings when the level is warn', async () => {
      const logger = await getLogger('warn');
      logger.warn('test message');
      expect(consoleSpy.warn).toHaveBeenCalledOnce();
    });

    it.each(['debug', 'info', 'warn', 'error'] as const)(
      'logs errors when the level is %s',
      async (level) => {
        const logger = await getLogger(level);
        logger.error('test message');
        expect(consoleSpy.error).toHaveBeenCalledOnce();
      },
    );
  });

  describe('message formatting', () => {
    it('formats messages with timestamp and level', async () => {
      const logger = await getLogger('debug');
      logger.info('test message');

      const call = consoleSpy.error.mock.calls[0]?.[0];
      expect(call).toMatch(/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] INFO: test message$/);
    });

    it('includes metadata in formatted messages', async () => {
      const logger = await getLogger('debug');
      const metadata = { key: 'value', number: 42 };
      logger.info('test message', metadata);

      const call = consoleSpy.error.mock.calls[0]?.[0];
      expect(call).toContain('test message');
      expect(call).toContain(JSON.stringify(metadata));
    });

    it('formats error messages and stacks', async () => {
      const logger = await getLogger('debug');
      const error = new Error('test error');
      logger.error('test message', error);

      const call = consoleSpy.error.mock.calls[0]?.[0];
      expect(call).toContain('test message');
      expect(call).toContain('"message":"test error"');
      expect(call).toContain('"stack"');
    });
  });

  it('filters debug diagnostics with the default info configuration', async () => {
    const logger = await getLogger();
    logger.debug('debug message');
    logger.info('info message');

    expect(consoleSpy.debug).not.toHaveBeenCalled();
    expect(consoleSpy.info).not.toHaveBeenCalled();
    expect(consoleSpy.error).toHaveBeenCalledOnce();
    expect(consoleSpy.error).toHaveBeenCalledWith(expect.stringContaining('INFO: info message'));
  });
});
