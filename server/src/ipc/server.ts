import * as net from 'net';
import { getIpcPath, cleanupSocketFile, isWindows } from './paths.js';
import {
  IpcRequest,
  IpcCommand,
  createResponse,
  createErrorResponse,
} from './protocol.js';
import { logger } from '../utils/logger.js';

export interface IpcServerConfig {
  onCommand?: (command: IpcCommand, payload: unknown) => Promise<unknown>;
}

/**
 * IPC Server - Handles communication between daemon and CLI clients
 */
export class IpcServer {
  private server: net.Server | null = null;
  private clients: Set<net.Socket> = new Set();
  private config: IpcServerConfig;

  constructor(config: IpcServerConfig = {}) {
    this.config = config;
  }

  /**
   * Start listening on IPC socket/pipe
   */
  async listen(ipcPath?: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const path = ipcPath || getIpcPath();

      // Clean up existing socket file (Unix only)
      if (!isWindows()) {
        cleanupSocketFile();
      }

      this.server = net.createServer((socket) => {
        this.handleNewClient(socket);
      });

      this.server.on('error', (error) => {
        logger.error(`IPC server error: ${error.message}`);
        reject(error);
      });

      this.server.listen(path, () => {
        logger.info(`IPC server listening on ${path}`);
        resolve();
      });
    });
  }

  /**
   * Handle new client connection
   */
  private handleNewClient(socket: net.Socket): void {
    const clientId = Math.random().toString(36).substr(2, 9);
    let isLogged = false; // Don't log connection until we see a real command
    let connectionTime = Date.now();
    
    logger.info(`New IPC client connected [${clientId}]`);
    this.clients.add(socket);

    let messageBuffer = '';

    const logConnection = () => {
      if (!isLogged) {
        isLogged = true;
        console.log(`📡 CLI client connected [${clientId}]`);
      }
    };

    socket.on('data', (data) => {
      messageBuffer += data.toString('utf8');

      // Process complete messages (separated by newlines)
      const lines = messageBuffer.split('\n');
      messageBuffer = lines.pop() || ''; // Keep incomplete line

      for (const line of lines) {
        if (line.trim()) {
          try {
            const message = JSON.parse(line) as IpcRequest;
            // Log connection when we see the first real command
            logConnection();
            this.handleRequest(socket, message);
          } catch (error) {
            logger.error(`Failed to parse IPC message: ${(error as Error).message}`);
          }
        }
      }
    });

    socket.on('error', (error) => {
      logger.warningRateLimited(
        'ipc-client-error',
        `IPC client error [${clientId}]: ${error.message}`
      );
      if (isLogged) {
        console.error(`📡 CLI client error [${clientId}]: ${error.message}`);
      }
    });

    socket.on('close', () => {
      const lifespan = Date.now() - connectionTime;
      // Only log disconnect if we logged the connection
      if (isLogged) {
        logger.info(`IPC client disconnected [${clientId}]`);
        console.log(`📡 CLI client disconnected [${clientId}]`);
      } else {
        // Test client that didn't send commands - don't log
        logger.info(`IPC test client closed [${clientId}] (lifespan: ${lifespan}ms)`);
      }
      this.clients.delete(socket);
    });
  }

  /**
   * Handle incoming request from client
   */
  private async handleRequest(socket: net.Socket, request: IpcRequest): Promise<void> {
    try {
      const result = await this.executeCommand(request.command, request.payload);
      const response = createResponse(request.id, result);
      response.command = request.command;
      this.sendResponse(socket, response);
    } catch (error) {
      const errorCode = (error as any).code || 'INTERNAL_ERROR';
      const errorMsg = error instanceof Error ? error.message : String(error);
      const errorResponse = createErrorResponse(request.id, errorCode, errorMsg);
      errorResponse.command = request.command;
      this.sendResponse(socket, errorResponse);
    }
  }

  /**
   * Execute command from client
   */
  private async executeCommand(
    command: IpcCommand,
    payload: unknown
  ): Promise<unknown> {
    if (this.config.onCommand) {
      return this.config.onCommand(command, payload);
    }

    // Default command handlers
    switch (command) {
      case 'ping':
        return { message: 'pong', timestamp: Date.now() };

      case 'status':
        return {
          daemon_running: true,
          godot_connected: false,
          ipc_connected: true,
          clients_connected: this.clients.size,
        };

      default:
        throw new Error(`Unknown command: ${command}`);
    }
  }

  /**
   * Send response to client
   */
  private sendResponse(socket: net.Socket, response: unknown): void {
    const message = JSON.stringify(response) + '\n';
    socket.write(message, (error) => {
      if (error) {
        logger.error(`Failed to send response: ${error.message}`);
      }
    });
  }

  /**
   * Get number of connected clients
   */
  getClientCount(): number {
    return this.clients.size;
  }

  /**
   * Broadcast message to all clients
   */
  broadcast(message: unknown): void {
    const data = JSON.stringify(message) + '\n';
    for (const client of this.clients) {
      client.write(data);
    }
  }

  /**
   * Gracefully close all connections
   */
  async close(): Promise<void> {
    return new Promise((resolve) => {
      // Close all client connections
      for (const client of this.clients) {
        client.destroy();
      }
      this.clients.clear();

      // Close server
      if (this.server) {
        this.server.close(() => {
          logger.info('IPC server closed');
          cleanupSocketFile();
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
}
