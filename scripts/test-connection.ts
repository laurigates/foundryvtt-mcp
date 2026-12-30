#!/usr/bin/env node

/**
 * Test script to verify FoundryVTT connection and basic functionality
 * Run with: npm run test-connection
 */

// Must precede every other import: see src/load-env.ts (#206).
import '../src/load-env.js';
import { pathToFileURL } from 'node:url';
import axios from 'axios';
import { config } from '../src/config/index.js';
import { type ConnectionReport, FoundryClient } from '../src/foundry/client.js';
import type { TransportMode } from '../src/foundry/transport.js';

const TRANSPORT_LABELS: Record<TransportMode, string> = {
  socket: '🔌 Socket.IO',
  dual: '🔌 Socket.IO + 🌐 REST bridge (dual)',
  rest: '🌐 REST only (deprecated)',
};

/** The bridge line: configured or not, and the outcome of the last request to it. */
function describeBridge(rest: ConnectionReport['rest']): string {
  if (!rest.configured) {
    return 'not configured';
  }
  const where = rest.baseUrl ? ` (${rest.baseUrl})` : '';
  return rest.state === 'ok'
    ? `✅ Working${where}`
    : `❌ ${rest.state ?? 'not checked'}${where}${rest.lastError ? `: ${rest.lastError}` : ''}`;
}

/**
 * True when a REST-mode request failed because the target's REST module does
 * not serve the route at all (the bridge's catch-all 404), as opposed to a
 * transport or server error. See issue #194.
 */
function isRestRouteMissing(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 404;
}

function printRestRouteMissing(what: string, route: string): void {
  console.log(`ℹ️  ${what} not exposed by this REST module (404 on ${route}).`);
  console.log("   The target instance's REST module does not serve this endpoint —");
  console.log('   expected with older/other REST module builds; not a client defect.');
  console.log('   Actor/scene reads are canonical over Socket.IO: unset FOUNDRY_API_KEY.\n');
}

async function testConnection() {
  if (!config.foundry) {
    console.error(
      'test-connection requires single-world settings. Read foundry://targets for named sessions.',
    );
    process.exitCode = 1;
    return;
  }
  console.log('🧪 FoundryVTT MCP Server - Connection Test\n');

  try {
    console.log('📋 Configuration:');
    console.log(`   URL: ${config.foundry.url}`);

    // Analyze URL type
    const url = new URL(config.foundry.url);
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    const isHTTPS = url.protocol === 'https:';
    const hasCustomPort = url.port && url.port !== '80' && url.port !== '443';

    if (isLocal) {
      console.log(`   Setup Type: 🏠 Local Development`);
    } else if (isHTTPS) {
      console.log(`   Setup Type: 🌐 Reverse Proxy / Remote (SSL)`);
    } else if (hasCustomPort) {
      console.log(`   Setup Type: 🖥️  Network/IP with custom port`);
    } else {
      console.log(`   Setup Type: 🖥️  Remote/Network`);
    }

    // Initialize client
    const client = new FoundryClient({
      baseUrl: config.foundry.url,
      // Omit unset values: exactOptionalPropertyTypes rejects explicit undefined.
      ...(config.foundry.apiKey ? { apiKey: config.foundry.apiKey } : {}),
      ...(config.foundry.restUrl ? { restUrl: config.foundry.restUrl } : {}),
      ...(config.foundry.username ? { username: config.foundry.username } : {}),
      ...(config.foundry.password ? { password: config.foundry.password } : {}),
      ...(config.foundry.userId ? { userId: config.foundry.userId } : {}),
      socketPath: config.foundry.socketPath,
      timeout: config.foundry.timeout,
    });

    // The client decides the mode from the whole configuration (transport.ts),
    // so ask it rather than infer the mode from FOUNDRY_API_KEY (#329).
    const mode = client.getTransportMode();
    console.log(`   Transport: ${TRANSPORT_LABELS[mode]}`);
    console.log(`   Username: ${config.foundry.username ? '✅ Configured' : '❌ Not set'}`);
    console.log(`   API Key: ${config.foundry.apiKey ? '✅ Configured' : '❌ Not set'}`);
    console.log(`   REST bridge URL: ${config.foundry.restUrl ?? '❌ Not set'}`);
    for (const warning of client.getTransportWarnings()) {
      console.log(`   ⚠️  ${warning}`);
    }
    console.log('');

    console.log('🔗 Testing connection...');
    const connected = await client.testConnection();

    if (connected) {
      console.log('✅ Connection successful!\n');
    } else {
      console.log('❌ Connection failed\n');
      process.exitCode = 1;
      return;
    }

    // Test dice rolling
    console.log('🎲 Testing dice rolling...');
    let diceOk = false;
    try {
      const roll = await client.rollDice('1d20+5', 'Connection test');
      console.log(`   Result: ${roll.total} (${roll.breakdown})`);
      console.log(`   Source: ${roll.source}`);
      // With a bridge, a local roll means /api/dice/roll failed (#254, #265).
      // Dual mode is built to fall back; in REST-only mode it is a failure.
      if (mode === 'rest' && roll.source !== 'server') {
        console.log('❌ Dice rolling fell back to the local roller: /api/dice/roll failed\n');
      } else if (mode === 'dual' && roll.source !== 'server') {
        diceOk = true;
        console.log('⚠️  Dice rolling works, but on the local roller: the bridge did not roll\n');
      } else {
        diceOk = true;
        console.log('✅ Dice rolling works!\n');
      }
    } catch (error) {
      console.log(`❌ Dice rolling failed: ${error instanceof Error ? error.message : error}\n`);
    }
    if (!diceOk) {
      // Callers such as the setup wizard see the outcome only in the exit code.
      process.exitCode = 1;
    }

    // Test actor search
    console.log('👥 Testing actor search...');
    try {
      const { actors, total } = await client.searchActors({ limit: 3 });
      console.log(`   Found ${total} actors (showing ${actors.length})`);
      if (actors.length > 0) {
        actors.forEach((actor) => {
          console.log(`   - ${actor.name} (${actor.type})`);
        });
        console.log('✅ Actor search works!\n');
      } else {
        console.log('ℹ️  No actors found (the world may have none)\n');
      }
    } catch (error) {
      if (mode === 'rest' && isRestRouteMissing(error)) {
        printRestRouteMissing('Actor search', 'GET /api/actors');
      } else {
        console.log(`⚠️  Actor search limited: ${error instanceof Error ? error.message : error}\n`);
      }
    }

    // Test scene info
    console.log('🗺️  Testing scene information...');
    try {
      const scene = await client.getCurrentScene();
      console.log(`   Current scene: ${scene.name}`);
      console.log(`   Dimensions: ${scene.width}x${scene.height}`);
      console.log('✅ Scene information works!\n');
    } catch (error) {
      if (mode === 'rest' && isRestRouteMissing(error)) {
        printRestRouteMissing('Scene info', 'GET /api/scenes/current');
      } else {
        console.log(`⚠️  Scene info limited: ${error instanceof Error ? error.message : error}\n`);
      }
    }

    // Read after the requests above, so the bridge line reflects them.
    const report = client.getConnectionReport();
    await client.disconnect();

    console.log('🎉 Connection test completed!');
    console.log('\n📝 Summary:');
    console.log('   - Basic connection: ✅');
    console.log(`   - Dice rolling: ${diceOk ? '✅' : '❌'}`);
    console.log(
      `   - Data access: ${mode === 'rest' ? '🌐 REST (coverage depends on the target module; Socket.IO is the full-data path)' : '✅ Full worldData'}`,
    );
    console.log(`   - Transport: ${TRANSPORT_LABELS[mode]}`);
    if (report.socket.used) {
      console.log(
        `   - Socket.IO: ${report.socket.connected ? '✅ Connected' : '❌ Disconnected'}`,
      );
    }
    console.log(`   - REST bridge: ${describeBridge(report.rest)}`);

    if (mode === 'socket') {
      console.log(
        '\n💡 Optional: the REST bridge adds prepared actor values, compendium search and diagnostics.',
      );
      console.log(
        '   1. Get the module and bridge server from https://github.com/laurigates/foundryvtt-local-rest-api',
      );
      console.log(
        '      (module manifest URL: .../releases/latest/download/module.json under that address)',
      );
      console.log('   2. Enable the module, turn on its REST API and copy the API key');
      console.log(
        '   3. Start the bridge server (port 3030) and keep a Gamemaster logged in through a browser',
      );
      console.log(
        '   4. Set FOUNDRY_API_KEY and FOUNDRY_REST_URL (e.g. http://localhost:3030) in .env, keeping',
      );
      console.log('      the Socket.IO credentials (dual mode)');
      console.log('   5. Restart the MCP server');
    }
  } catch (error) {
    console.error('❌ Test failed:', error);
    console.log('\n🔧 Troubleshooting:');

    try {
      const url = new URL(config.foundry.url);
      const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
      const isHTTPS = url.protocol === 'https:';

      if (isLocal) {
        console.log('   Local Development Issues:');
        console.log('   1. Ensure FoundryVTT is running on your local machine');
        console.log('   2. Check that the port (usually 30000) is correct');
        console.log('   3. Try accessing FoundryVTT directly: http://localhost:30000');
        console.log('   4. Verify no firewall blocking the connection');
      } else if (isHTTPS) {
        console.log('   Reverse Proxy / Remote Issues:');
        console.log('   1. Ensure FoundryVTT is accessible at the configured URL');
        console.log('   2. Check SSL certificate is valid and not expired');
        console.log('   3. Verify reverse proxy is forwarding to FoundryVTT correctly');
        console.log('   4. Test WebSocket upgrades are working (required for FoundryVTT)');
        console.log('   5. Try accessing FoundryVTT directly in your browser');
      } else {
        console.log('   Network/Remote Issues:');
        console.log('   1. Ensure FoundryVTT is running and accessible');
        console.log('   2. Check network connectivity to the target server');
        console.log('   3. Verify the port is open and not blocked by firewall');
        console.log('   4. Test direct browser access to the URL');
      }

      console.log('\n   General Steps:');
      console.log('   • Double-check FOUNDRY_URL in .env file');
      console.log('   • Review the setup guide: SETUP_GUIDE.md');
      console.log('   • Run with LOG_LEVEL=debug for detailed logs');
    } catch {
      console.log('   1. Ensure FoundryVTT is running');
      console.log('   2. Check FOUNDRY_URL in .env file');
      console.log('   3. Verify network connectivity');
      console.log('   4. Review the setup guide: SETUP_GUIDE.md');
    }

    process.exit(1);
  }
}

// Helper to check if script is run directly
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  testConnection().catch(console.error);
}

export { testConnection };
