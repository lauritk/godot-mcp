import { IpcServer } from '../ipc/index.js';
import { getIpcPath } from '../ipc/paths.js';
import {
  createMcpServer,
  initializeGodotConnection,
} from '../core/mcp-server.js';
import { getGodotConnection } from '../connection/websocket.js';
import { registry } from '../core/registry.js';
import { logger } from '../utils/logger.js';
import { writePidFile, removePidFile } from './lifecycle.js';
import type { IpcCommand } from '../ipc/protocol.js';

/**
 * MCP Daemon Process
 * 
 * Manages:
 * - IPC server (listens for CLI commands)
 * - MCP server (handles tool/resource execution)
 * - Godot WebSocket connection
 * - Process lifecycle
 */
export class McpDaemon {
  private ipcServer: IpcServer | null = null;
  private mcpServer: any | null = null;
  private isRunning = false;

  async start(): Promise<void> {
    try {
      console.log('🚀 Starting MCP daemon...');
      logger.info('🚀 Starting MCP daemon...');

      // 1. Initialize Godot WebSocket connection
      console.log('Initializing Godot WebSocket connection...');
      logger.info('Initializing Godot WebSocket connection...');
      await initializeGodotConnection();

      // 2. Create MCP server (shared implementation)
      console.log('Creating MCP server...');
      logger.info('Creating MCP server...');
      this.mcpServer = createMcpServer();

      // 3. Create and start IPC server
      console.log('Starting IPC server...');
      logger.info('Starting IPC server...');
      this.ipcServer = new IpcServer({
        onCommand: (command, payload) =>
          this.handleIpcCommand(command, payload),
      });

      await this.ipcServer.listen();

      // 4. Setup signal handlers for graceful shutdown
      this.setupSignalHandlers();

      // 5. Write PID file
      writePidFile(process.pid);

      this.isRunning = true;
      
      // Print detailed connection info
      const ipcPath = getIpcPath();
      console.log(`✅ MCP daemon started (PID: ${process.pid})`);
      console.log(`📡 IPC listening on: ${ipcPath}`);
      const conn = getGodotConnection();
      if (conn?.isConnected) {
        const diag = conn.getDiagnostics();
        console.log(`🎮 Godot connected at: ws://${diag.url}`);
      }
      
      logger.info(`✅ MCP daemon started (PID: ${process.pid})`);
      logger.info(`📡 IPC listening on: ${ipcPath}`);
    } catch (error) {
      const msg = `Failed to start daemon: ${(error as Error).message}`;
      console.error(msg);
      logger.error(msg);
      this.cleanup();
      process.exit(1);
    }
  }

  /**
   * Handle IPC commands from CLI
   */
  private async handleIpcCommand(
    command: IpcCommand,
    payload: unknown
  ): Promise<unknown> {
    switch (command) {
      case 'ping':
        return { message: 'pong', daemon_pid: process.pid };

      case 'status':
        return this.getStatus();

      case 'send_tool': {
        const { name, arguments: args } = payload as {
          name: string;
          arguments?: Record<string, unknown>;
        };
        return this.executeTool(name, args);
      }

      case 'read_resource': {
        const { uri } = payload as { uri: string };
        return this.readResource(uri);
      }

      case 'list_tools':
        return this.listTools();

      case 'list_resources':
        return this.listResources();

      case 'disconnect_godot':
        return this.disconnectGodot();

      case 'disconnect_ipc':
        return this.disconnectIpc();

      case 'get_connection_status':
        return this.getConnectionStatus();

      default:
        throw new Error(`Unknown command: ${command}`);
    }
  }

  /**
   * Execute tool via MCP registry
   */
  private async executeTool(
    name: string,
    args?: Record<string, unknown>
  ): Promise<unknown> {
    try {
      const godot = getGodotConnection();
      const result = await registry.executeTool(name, args ?? {}, { godot });
      return { success: true, result };
    } catch (error) {
      throw new Error(
        `Tool execution failed: ${(error as Error).message}`
      );
    }
  }

  /**
   * Read resource via MCP registry
   */
  private async readResource(uri: string): Promise<unknown> {
    try {
      const godot = getGodotConnection();
      const content = await registry.readResource(uri, { godot });
      return { success: true, content };
    } catch (error) {
      throw new Error(
        `Resource read failed: ${(error as Error).message}`
      );
    }
  }

  /**
   * List available tools
   */
  private listTools(): unknown {
    return { tools: registry.getToolList() };
  }

  /**
   * List available resources
   */
  private listResources(): unknown {
    return { resources: registry.getResourceList() };
  }

  /**
   * Get daemon status
   */
  private async getStatus(): Promise<unknown> {
    const godot = getGodotConnection();
    return {
      daemon_running: true,
      daemon_pid: process.pid,
      godot_connected: godot.isConnected,
      ipc_clients: this.ipcServer?.getClientCount() ?? 0,
      uptime_ms: process.uptime() * 1000,
    };
  }

  /**
   * Get connection status
   */
  private async getConnectionStatus(): Promise<unknown> {
    const godot = getGodotConnection();
    return {
      godot_connected: godot.isConnected,
      godot_host: process.env.GODOT_HOST || 'localhost',
      godot_port: process.env.GODOT_PORT || '6550',
      ipc_clients: this.ipcServer?.getClientCount() ?? 0,
    };
  }

  /**
   * Disconnect from Godot
   */
  private async disconnectGodot(): Promise<unknown> {
    const godot = getGodotConnection();
    try {
      // Godot connection doesn't have a direct disconnect, but we can track it
      logger.info('Disconnect from Godot requested');
      // In future: Close WebSocket connection
      return { success: true, message: 'Disconnection initiated' };
    } catch (error) {
      throw new Error(
        `Failed to disconnect from Godot: ${(error as Error).message}`
      );
    }
  }

  /**
   * Disconnect IPC client
   */
  private async disconnectIpc(): Promise<unknown> {
    return {
      success: true,
      message: 'Client can disconnect safely',
    };
  }

  /**
   * Setup signal handlers for graceful shutdown
   */
  private setupSignalHandlers(): void {
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];

    for (const signal of signals) {
      process.on(signal, () => {
        logger.info(`Received ${signal}, shutting down gracefully...`);
        this.stop();
      });
    }
  }

  /**
   * Stop daemon gracefully
   */
  async stop(): Promise<void> {
    if (!this.isRunning) return;

    try {
      logger.info('Stopping MCP daemon...');

      // Close IPC server and all client connections
      if (this.ipcServer) {
        await this.ipcServer.close();
      }

      this.isRunning = false;
      logger.info('✅ MCP daemon stopped');

      // Cleanup
      this.cleanup();
      process.exit(0);
    } catch (error) {
      logger.error(`Error during shutdown: ${(error as Error).message}`);
      this.cleanup();
      process.exit(1);
    }
  }

  /**
   * Cleanup resources
   */
  private cleanup(): void {
    try {
      // Close IPC server
      if (this.ipcServer) {
        this.ipcServer.close();
      }
      
      // Close Godot WebSocket connection
      const godotConnection = getGodotConnection();
      if (godotConnection) {
        godotConnection.disconnect();
      }
      
      // Remove PID file
      removePidFile();
      
      console.log('🧹 Daemon cleanup complete');
    } catch (error) {
      // Ignore cleanup errors
    }
  }
}

/**
 * Create and start daemon
 */
export async function startDaemon(): Promise<void> {
  const daemon = new McpDaemon();
  await daemon.start();
  // Keep process running
  await new Promise(() => {});
}

// If this script is run directly, start the daemon
if (import.meta.url === `file://${process.argv[1]}`) {
  startDaemon().catch((error) => {
    console.error('Fatal error starting daemon:', error);
    process.exit(1);
  });
  // Don't block - the daemon runs in the background via IPC server
}
