#!/usr/bin/env node

/**
 * FoundryVTT Model Context Protocol Server
 *
 * This server provides integration between FoundryVTT and AI models through the Model Context Protocol (MCP).
 * It enables AI assistants to interact with FoundryVTT instances for RPG campaign management,
 * character handling, and game automation.
 *
 * @fileoverview Main entry point for the FoundryVTT MCP Server
 * @version 0.1.0
 * @author FoundryVTT MCP Team
 * @see {@link https://github.com/anthropics/mcp} Model Context Protocol
 * @see {@link https://foundryvtt.com/} FoundryVTT Virtual Tabletop
 */

// Must precede every other import: see src/load-env.ts (#206).
import './load-env.js';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  type CallToolResult,
  ErrorCode,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { config } from './config/index.js';
import { TargetSessions } from './sessions/targets.js';
import { onFirstTrigger } from './shutdown.js';
import { logger } from './utils/logger.js';

/**
 * Main FoundryVTT MCP Server class that handles all communication
 * between AI models and FoundryVTT instances.
 */
class FoundryMCPServer {
  private server: Server;
  private readonly sessions: TargetSessions;

  /**
   * Creates a new FoundryMCPServer instance.
   * Initializes the MCP server, FoundryVTT client, and sets up all handlers.
   */
  constructor() {
    this.server = new Server(
      {
        name: config.serverName,
        version: config.serverVersion,
      },
      {
        capabilities: {
          resources: {},
          tools: {},
        },
      },
    );

    this.sessions = new TargetSessions(config);
    this.setupHandlers();
  }

  /**
   * Sets up all MCP request handlers for tools, resources, and functionality.
   * @private
   */
  private setupHandlers(): void {
    // List available tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      return { tools: this.sessions.listTools() };
    });

    this.server.setRequestHandler(ListResourcesRequestSchema, async () => {
      return { resources: this.sessions.listResources() };
    });

    // Handle tool calls
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;
      logger.info('Executing tool', { name, args });

      try {
        return (await this.sessions.callTool(name, args ?? {})) as CallToolResult;
      } catch (error) {
        logger.error('Tool execution failed:', error);

        if (error instanceof McpError) {
          throw error;
        }

        throw new McpError(
          ErrorCode.InternalError,
          `Tool execution failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        );
      }
    });

    // Handle resource reads
    this.server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      const { uri } = request.params;
      logger.info('Reading resource', { uri });

      try {
        return await this.sessions.readResource(uri);
      } catch (error) {
        logger.error('Resource read failed:', error);

        if (error instanceof McpError) {
          throw error;
        }

        throw new McpError(
          ErrorCode.InternalError,
          `Resource read failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        );
      }
    });
  }

  /**
   * Connects to FoundryVTT and starts the MCP server.
   * @returns Promise that resolves when the server is running
   */
  async start(): Promise<void> {
    try {
      // Connect to FoundryVTT
      await this.sessions.connect();

      // Start the MCP server
      const transport = new StdioServerTransport();
      await this.server.connect(transport);
      logger.info('FoundryVTT MCP Server started successfully');
    } catch (error) {
      logger.error('Failed to start server:', error);
      throw error;
    }
  }

  /**
   * Gracefully shuts down the server and connections.
   * @returns Promise that resolves when shutdown is complete
   */
  async shutdown(): Promise<void> {
    try {
      await this.sessions.close();
      logger.info('FoundryVTT MCP Server shutdown completed');
    } catch (error) {
      logger.error('Error during shutdown:', error);
      throw error;
    }
  }
}

/**
 * Main entry point - creates and starts the server
 */
async function main(): Promise<void> {
  const server = new FoundryMCPServer();

  // Pre-connect banner — emitted on stderr so the stdio JSON-RPC channel on
  // stdout stays clean once StdioServerTransport.connect() takes it over.
  // The smoke test (scripts/smoke-test.js) keys on this string to verify the
  // binary loads without crashing at construction time, before any network
  // call to FoundryVTT.
  process.stderr.write('🎲 FoundryVTT MCP Server starting...\n');

  // Handle graceful shutdown
  const shutdownAndExit = onFirstTrigger(async (reason) => {
    logger.info(`${reason}, shutting down gracefully...`);
    try {
      await server.shutdown();
      process.exit(0);
    } catch {
      process.exit(1);
    }
  });

  process.on('SIGINT', () => shutdownAndExit('Received SIGINT'));
  process.on('SIGTERM', () => shutdownAndExit('Received SIGTERM'));

  // The MCP stdio transport ends a session by closing the server's stdin (#317).
  // StdioServerTransport does not watch for it, and an open Socket.IO connection
  // keeps the process alive. Stdin is only read once the transport is connected,
  // so a close during startup is acted on right after it.
  process.stdin.once('end', () => shutdownAndExit('Stdin closed'));
  process.stdin.once('close', () => shutdownAndExit('Stdin closed'));

  process.on('uncaughtException', (error) => {
    logger.error('Uncaught exception:', error);
    process.exit(1);
  });

  process.on('unhandledRejection', (reason, promise) => {
    logger.error('Unhandled rejection at:', { promise, reason });
    process.exit(1);
  });

  try {
    await server.start();
  } catch (error) {
    logger.error('Failed to start FoundryVTT MCP Server:', error);
    process.exit(1);
  }
}

// Run the server if this file is executed directly.
// Use realpath so the comparison works when npm/npx installs the bin as a
// symlink into node_modules/.bin (the literal `file://${argv[1]}` compare
// fails for symlinked invocations and on macOS where /tmp -> /private/tmp).
const isMainModule = (() => {
  const argv1 = process.argv[1];
  if (!argv1) {
    return false;
  }
  try {
    return realpathSync(argv1) === fileURLToPath(import.meta.url);
  } catch {
    return import.meta.url === `file://${argv1}`;
  }
})();

if (isMainModule) {
  main().catch((error) => {
    logger.error('Server startup failed:', error);
    process.exit(1);
  });
}
