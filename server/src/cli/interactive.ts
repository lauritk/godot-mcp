import * as readline from 'readline';
import * as net from 'net';
import * as path from 'path';
import * as fileURLToPath from 'url';
import { spawn, ChildProcess } from 'child_process';
import { IpcClient } from '../ipc/index.js';
import { getIpcPath } from '../ipc/paths.js';
import { CliCommandHandler } from './commands.js';
import { isDaemonRunning, getDaemonPid } from '../daemon/lifecycle.js';
import { logger } from '../utils/logger.js';

/**
 * Interactive CLI Mode
 * Provides a REPL-like interface for interacting with the daemon
 * Auto-starts daemon if not running
 */
export class InteractiveCli {
  private client: IpcClient | null = null;
  private handler: CliCommandHandler | null = null;
  private rl: readline.Interface;
  private daemonProcess: ChildProcess | null = null;
  private autoStartedDaemon = false;
  private sessionStartTime: Date;
  private commandCount = 0;
  private directMode = false;

  constructor(directMode = false) {
    this.directMode = directMode;
    this.sessionStartTime = new Date();
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
  }

  /**
   * Start interactive session
   */
  async start(): Promise<void> {
    try {
      console.log('');
      console.log('╔════════════════════════════════════════════╗');
      console.log('║   🎮 Godot MCP - Interactive CLI         ║');
      console.log('╚════════════════════════════════════════════╝');
      console.log('');

      // Check if daemon is running (unless in direct mode)
      if (!this.directMode) {
        const daemonRunning = isDaemonRunning();
        if (!daemonRunning) {
          console.log('📡 No daemon detected. Starting one...');
          await this.startDaemon();
        }
      }

      // Connect to daemon or direct mode
      await this.connect();

      console.log('✅ Connected! Type "help" for commands.');
      console.log('');
      
      // Keep stdin open and ensure readline doesn't pause
      process.stdin.resume();
      process.stdin.setEncoding('utf8');
      
      // Handle user input
      this.rl.on('line', (line) => {
        this.handleInput(line);
      });

      this.rl.on('close', () => {
        this.cleanup();
        process.exit(0);
      });

      // Handle signals
      process.on('SIGINT', () => {
        console.log('');
        this.cleanup();
        process.exit(0);
      });
      
      // Prevent process from exiting if stdin/stdout are TTY
      // This is important when running under nodemon
      if (process.stdin.isTTY) {
        process.stdin.ref();
      }
      if (process.stdout.isTTY) {
        process.stdout.ref();
      }
      
      // Finally show prompt - this must be after all event listeners are set up
      this.printPrompt();
      
      // Keep the function alive - don't return until process exits
      // This prevents the async start() function from completing
      await new Promise(() => {
        // Never resolves - event handlers will call process.exit() when needed
      });
    } catch (error) {
      console.error(`❌ Failed to start: ${(error as Error).message}`);
      this.cleanup();
      process.exit(1);
    }
  }

  /**
   * Connect to daemon via IPC
   */
  private async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.client = new IpcClient();
      const ipcPath = getIpcPath();

      this.client.connect(ipcPath).then(() => {
        this.handler = new CliCommandHandler(this.client!);
        resolve();
      }).catch((error) => {
        reject(new Error(`Failed to connect to daemon: ${error.message}`));
      });
    });
  }

  /**
   * Start daemon process
   */
  private async startDaemon(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        // Get the directory of this script
        const __filename = fileURLToPath.fileURLToPath(import.meta.url);
        const __dirname = path.dirname(__filename);
        
        // Detect if running from src/ (dev) or dist/ (prod)
        const isProduction = __dirname.includes('/dist/');
        const daemonPath = isProduction
          ? path.join(__dirname, '../daemon/daemon.js')  // Production: use .js
          : path.join(__dirname, '../daemon/daemon.ts'); // Dev: use .ts
        
        console.log('Starting daemon...');

        // Use tsx for dev, node for production
        const command = isProduction ? 'node' : 'tsx';
        this.daemonProcess = spawn(command, [daemonPath], {
          stdio: 'inherit',
          detached: false,
        });

        this.autoStartedDaemon = true;

        // Try to connect to daemon (instead of checking PID)
        const attemptConnection = async (retries = 0): Promise<void> => {
          if (retries > 5) {
            reject(new Error('Daemon started but failed to connect after 5 attempts - check if Godot is running'));
            return;
          }

          try {
            const testClient = new IpcClient(true); // quiet mode - don't print logs
            await testClient.connect(getIpcPath());
            // Wait for test client to fully disconnect before resolving
            await testClient.disconnect();
            resolve();
          } catch (error) {
            if (retries < 5) {
              console.log(`Attempting to connect to daemon... (attempt ${retries + 1}/5)`);
              await new Promise(r => setTimeout(r, 1000));
              attemptConnection(retries + 1);
            } else {
              reject(error);
            }
          }
        };

        attemptConnection();
      } catch (error) {
        reject(new Error(`Failed to start daemon: ${(error as Error).message}`));
      }
    });
  }

  /**
   * Get session uptime formatted
   */
  private getSessionUptime(): string {
    const uptime = Math.floor((Date.now() - this.sessionStartTime.getTime()) / 1000);
    const minutes = Math.floor(uptime / 60);
    const seconds = uptime % 60;
    return `${minutes}m${seconds}s`;
  }

  /**
   * Print prompt
   */
  private printPrompt(): void {
    // Ensure stdin is resumed and referenced
    if (process.stdin.isPaused?.()) {
      process.stdin.resume();
    }
    if (process.stdin.isTTY) {
      process.stdin.ref();
    }
    process.stdout.write('godot> ');
  }

  /**
   * Handle user input
   */
  private handleInput(input: string): void {
    const trimmed = input.trim();

    if (!trimmed) {
      this.printPrompt();
      return;
    }

    this.commandCount++;

    // Parse command
    const parts = trimmed.split(/\s+/);
    const command = parts[0].toLowerCase();
    const args = parts.slice(1);

    this.executeCommand(command, args).finally(() => {
      this.printPrompt();
    });
  }

  /**
   * Execute command
   */
  private async executeCommand(command: string, args: string[]): Promise<void> {
    if (!this.handler) {
      console.error('❌ Not connected');
      return;
    }

    try {
      switch (command) {
        case 'help':
          this.showHelp();
          break;

        case 'status':
          await this.handleStatus();
          break;

        case 'connection':
        case 'conn':
          await this.handleConnection();
          break;

        case 'tools':
          await this.handleListTools();
          break;

        case 'resources':
          await this.handleListResources();
          break;

        case 'tool': {
          const toolName = args[0];
          if (!toolName) {
            console.log('Usage: tool <name> [args...]');
            break;
          }
          // Parse arguments if provided (JSON format)
          let toolArgs: Record<string, unknown> = {};
          if (args[1]) {
            try {
              toolArgs = JSON.parse(args.slice(1).join(' '));
            } catch (e) {
              console.log('⚠️  Could not parse arguments as JSON');
            }
          }
          await this.handleSendTool(toolName, toolArgs);
          break;
        }

        case 'resource':
        case 'res': {
          const uri = args[0];
          if (!uri) {
            console.log('Usage: resource <uri>');
            break;
          }
          await this.handleReadResource(uri);
          break;
        }

        case 'disconnect_godot':
        case 'disc_godot':
          await this.handleDisconnectGodot();
          break;

        case 'disconnect_ipc':
        case 'disc_ipc':
          await this.handleDisconnectIpc();
          break;

        case 'ping':
          await this.handlePing();
          break;

        case 'clear':
        case 'cls':
          console.clear();
          break;

        case 'quit':
        case 'exit':
          console.log(`👋 Goodbye! Session uptime: ${this.getSessionUptime()}`);
          this.cleanup();
          
          // If running under nodemon (dev mode), send SIGINT to parent to stop it too
          if (process.env.npm_lifecycle_event?.includes('dev:')) {
            try {
              if (process.ppid) {
                process.kill(process.ppid, 'SIGINT');
              }
            } catch (error) {
              // Parent might not be killable, that's ok
            }
          }
          
          process.exit(0);
          break;

        default:
          console.log(`Unknown command: ${command}`);
          console.log('Type "help" for available commands');
      }
    } catch (error) {
      console.error(`❌ Error: ${(error as Error).message}`);
    }
  }

  /**
   * Handle status command
   */
  private async handleStatus(): Promise<void> {
    try {
      const status = await this.handler!.getStatus();
      console.log('');
      console.log('📊 Daemon Status:');
      console.log(CliCommandHandler.formatResult(status));
      console.log('');
    } catch (error) {
      console.error(`Failed to get status: ${(error as Error).message}`);
    }
  }

  /**
   * Handle connection command
   */
  private async handleConnection(): Promise<void> {
    try {
      const status = await this.handler!.getConnectionStatus();
      console.log('');
      console.log('🔌 Connection Status:');
      console.log(CliCommandHandler.formatResult(status));
      console.log('');
    } catch (error) {
      console.error(`Failed to get connection status: ${(error as Error).message}`);
    }
  }

  /**
   * Handle list tools command
   */
  private async handleListTools(): Promise<void> {
    try {
      const tools = await this.handler!.listTools();
      console.log('');
      console.log('🛠️  Available Tools:');
      console.log(CliCommandHandler.formatResult(tools));
      console.log('');
    } catch (error) {
      console.error(`Failed to list tools: ${(error as Error).message}`);
    }
  }

  /**
   * Handle list resources command
   */
  private async handleListResources(): Promise<void> {
    try {
      const resources = await this.handler!.listResources();
      console.log('');
      console.log('📚 Available Resources:');
      console.log(CliCommandHandler.formatResult(resources));
      console.log('');
    } catch (error) {
      console.error(`Failed to list resources: ${(error as Error).message}`);
    }
  }

  /**
   * Handle send tool command
   */
  private async handleSendTool(name: string, args: Record<string, unknown>): Promise<void> {
    try {
      console.log(`🔧 Executing tool: ${name}`);
      const result = await this.handler!.sendTool(name, args);
      console.log('');
      console.log(CliCommandHandler.formatResult(result));
      console.log('');
    } catch (error) {
      console.error(`Tool execution failed: ${(error as Error).message}`);
    }
  }

  /**
   * Handle read resource command
   */
  private async handleReadResource(uri: string): Promise<void> {
    try {
      console.log(`📖 Reading resource: ${uri}`);
      const result = await this.handler!.readResource(uri);
      console.log('');
      console.log(CliCommandHandler.formatResult(result));
      console.log('');
    } catch (error) {
      console.error(`Resource read failed: ${(error as Error).message}`);
    }
  }

  /**
   * Handle disconnect godot command
   */
  private async handleDisconnectGodot(): Promise<void> {
    try {
      console.log('Disconnecting from Godot...');
      const result = await this.handler!.disconnectGodot();
      console.log(CliCommandHandler.formatResult(result));
    } catch (error) {
      console.error(`Disconnect failed: ${(error as Error).message}`);
    }
  }

  /**
   * Handle disconnect IPC command
   */
  private async handleDisconnectIpc(): Promise<void> {
    try {
      console.log('Disconnecting IPC...');
      const result = await this.handler!.disconnectIpc();
      console.log(CliCommandHandler.formatResult(result));
      console.log('You can safely disconnect now.');
    } catch (error) {
      console.error(`Disconnect failed: ${(error as Error).message}`);
    }
  }

  /**
   * Handle ping command
   */
  private async handlePing(): Promise<void> {
    try {
      const result = await this.handler!.ping();
      console.log(`✅ ${CliCommandHandler.formatResult(result)}`);
    } catch (error) {
      console.error(`Ping failed: ${(error as Error).message}`);
    }
  }

  /**
   * Show help
   */
  private showHelp(): void {
    console.log('');
    console.log('╔════════════════════════════════════════════════════════╗');
    console.log('║         Interactive CLI - Available Commands            ║');
    console.log('╚════════════════════════════════════════════════════════╝');
    console.log('');
    console.log('Connection:');
    console.log('  status                  Show daemon status');
    console.log('  connection, conn        Show Godot connection status');
    console.log('  ping                    Ping daemon');
    console.log('');
    console.log('Tools & Resources:');
    console.log('  tools                   List available tools');
    console.log('  resources               List available resources');
    console.log('  tool <name> [args]      Execute a tool (args as JSON)');
    console.log('  resource, res <uri>     Read a resource');
    console.log('');
    console.log('Control:');
    console.log('  disconnect_godot        Disconnect from Godot');
    console.log('  disconnect_ipc          Disconnect IPC session');
    console.log('  clear, cls              Clear screen');
    console.log('  help                    Show this help');
    console.log('  quit, exit              Exit interactive mode');
    console.log('');
    console.log(`Session Uptime: ${this.getSessionUptime()} | Commands: ${this.commandCount}`);
    console.log('');
  }

  /**
   * Cleanup resources
   */
  private cleanup(): void {
    try {
      if (this.client) {
        this.client.disconnect();
      }
    } catch (error) {
      // Ignore
    }

    // Kill auto-started daemon on exit to prevent ghost connections
    if (this.autoStartedDaemon && this.daemonProcess) {
      try {
        this.daemonProcess.kill('SIGTERM');
        console.log('🛑 Daemon stopped');
      } catch (error) {
        // Daemon might already be dead
      }
    }
  }
}

/**
 * Start interactive CLI mode
 */
export async function startInteractiveCli(directMode = false): Promise<void> {
  const cli = new InteractiveCli(directMode);
  await cli.start();
}
