#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { installAddon } from './installer/install.js';
import { getServerVersion } from './version.js';
import { startInteractiveCli } from './cli/interactive.js';
import { startDaemon } from './daemon/index.js';
import { isDaemonRunning, getDaemonStatus, killDaemonByPid, getDaemonPid } from './daemon/lifecycle.js';
import { IpcClient } from './ipc/index.js';
import { getIpcPath } from './ipc/paths.js';

const { values, positionals } = parseArgs({
  options: {
    'install-addon': { type: 'boolean', short: 'i' },
    'interactive': { type: 'boolean' },
    'daemon': { type: 'boolean', short: 'd' },
    'direct': { type: 'boolean', short: 'D' },
    'version': { type: 'boolean', short: 'v' },
    'help': { type: 'boolean', short: 'h' },
  },
  allowPositionals: true,
});

if (values.help) {
  console.log(`godot-mcp - MCP server for Godot Engine

Usage:
  godot-mcp                              Start the MCP server (direct mode)
  godot-mcp --interactive                Start interactive CLI (with daemon)
  godot-mcp --interactive --direct       Start interactive CLI (direct mode)
  godot-mcp --daemon, -d                 Start daemon process
  godot-mcp daemon <command>             Control daemon (start|stop|restart|status)
  godot-mcp --install-addon <path>, -i   Install addon to a Godot project
  godot-mcp --version                    Show version
  godot-mcp --help                       Show this help

Options:
  --interactive              Start interactive CLI mode
  -D, --direct               Force direct mode (bypass daemon)
  -d, --daemon               Start daemon process
  -i, --install-addon        Install the Godot addon
  -v, --version              Show version number
  -h, --help                 Show help

Examples:
  godot-mcp                      # Start MCP server directly
  godot-mcp --interactive        # Start interactive mode (uses daemon)
  godot-mcp --interactive --direct  # Start interactive mode (direct only)
  godot-mcp --daemon             # Start background daemon
  godot-mcp -d                   # Same as above (shorthand)
  godot-mcp daemon status        # Check daemon status
  godot-mcp daemon stop          # Stop daemon
`);
  process.exit(0);
}

if (values.version) {
  console.log(getServerVersion());
  process.exit(0);
}

if (values['install-addon']) {
  const projectPath = positionals[0];
  if (!projectPath) {
    console.error('Error: Project path required');
    console.error('Usage: godot-mcp --install-addon <path-to-godot-project>');
    process.exit(1);
  }

  const result = await installAddon(projectPath);
  if (result.success) {
    console.log(result.message);
    console.log('\nNext steps:');
    console.log('  1. Open the Godot project');
    console.log('  2. Go to Project > Project Settings > Plugins');
    console.log('  3. Enable "Godot MCP"');
    console.log('  4. Restart your AI assistant to reconnect');
    process.exit(0);
  } else {
    console.error('Error:', result.message);
    process.exit(1);
  }
}

// Handle daemon control commands
const command = positionals[0];
if (command === 'daemon') {
  const subcommand = positionals[1] || 'status';

  switch (subcommand) {
    case 'start': {
      if (isDaemonRunning()) {
        console.log('✅ Daemon is already running');
        process.exit(0);
      }
      console.log('🚀 Starting daemon...');
      await startDaemon();
      break;
    }

    case 'stop': {
      const status = getDaemonStatus();
      if (!status.running) {
        console.log('ℹ️  Daemon is not running');
        process.exit(0);
      }
      console.log(`🛑 Stopping daemon (PID: ${status.pid})...`);
      if (status.pid) {
        killDaemonByPid(status.pid);
        console.log('✅ Daemon stopped');
      }
      process.exit(0);
    }

    case 'restart': {
      const status = getDaemonStatus();
      if (status.running && status.pid) {
        console.log(`🔄 Restarting daemon (PID: ${status.pid})...`);
        killDaemonByPid(status.pid);
        setTimeout(async () => {
          await startDaemon();
        }, 1000);
      } else {
        console.log('🚀 Starting daemon...');
        await startDaemon();
      }
      break;
    }

    case 'status': {
      const status = getDaemonStatus();
      if (status.running) {
        console.log('✅ Daemon is running');
        console.log(`   PID: ${status.pid}`);
        if (status.uptime_seconds) {
          console.log(`   Uptime: ${status.uptime_seconds}s`);
        }
      } else {
        console.log('❌ Daemon is not running');
      }
      process.exit(0);
    }

    default:
      console.error(`Unknown daemon command: ${subcommand}`);
      process.exit(1);
  }
}

// Handle interactive mode
if (values.interactive) {
  const directMode = values.direct === true;
  await startInteractiveCli(directMode);
  process.exit(0);
}

// Handle daemon flag
if (values.daemon) {
  await startDaemon();
  process.exit(0);
}

// Default mode: Start MCP server
// This can be either direct mode or daemon mode depending on --direct flag
// and whether daemon is already running

// If --direct flag is set, always use direct mode
if (values.direct) {
  const { main } = await import('./index.js');
  main().catch((error) => {
    console.error('[godot-mcp] Fatal error:', error);
    process.exit(1);
  });
  process.exit(0);
}

// Otherwise start MCP server in direct mode
// (In the future, we could implement auto-daemon mode here)
// Dynamic import avoids loading MCP SDK for CLI commands (fixes npx stdin issue)
const { main } = await import('./index.js');
main().catch((error) => {
  console.error('[godot-mcp] Fatal error:', error);
  process.exit(1);
});
