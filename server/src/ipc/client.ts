import * as net from 'net';
import { getIpcPath } from './paths.js';
import {
  IpcRequest,
  IpcResponse,
  IpcErrorResponse,
  IpcCommand,
  createRequest,
  generateMessageId,
} from './protocol.js';
import { logger } from '../utils/logger.js';

export class IpcClient {
  private socket: net.Socket | null = null;
  private pendingRequests: Map<string, {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    timeout: NodeJS.Timeout;
  }> = new Map();
  private messageBuffer = '';
  private connected = false;
  private requestTimeoutMs = 30000; // 30 seconds
  private quiet = false; // Suppress console output for test connections

  constructor(quiet = false) {
    this.quiet = quiet;
  }

  /**
   * Connect to IPC daemon
   */
  async connect(ipcPath?: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const path = ipcPath || getIpcPath();

      this.socket = net.createConnection(path);

      this.socket.on('connect', () => {
        this.connected = true;
        logger.info('IPC client connected to daemon');
        if (!this.quiet) {
          console.log('(IPC client: connected)');
        }
        resolve();
      });

      this.socket.on('data', (data) => {
        this.handleData(data);
      });

      this.socket.on('error', (error) => {
        this.connected = false;
        if (!this.socket?.connecting) {
          logger.error(`IPC client error: ${error.message}`);
          if (!this.quiet) {
            console.error(`(IPC client error: ${error.message})`);
          }
        }
        reject(error);
      });

      this.socket.on('close', () => {
        this.connected = false;
        if (!this.quiet) {
          console.log('(IPC client: socket closed)');
        }
      });

      // Timeout for connection
      setTimeout(() => {
        if (!this.connected) {
          reject(new Error(`Failed to connect to IPC daemon at ${path}`));
        }
      }, 5000);
    });
  }

  /**
   * Send command to daemon
   */
  async sendCommand(
    command: IpcCommand,
    payload?: unknown
  ): Promise<unknown> {
    if (!this.socket || !this.connected) {
      throw new Error('Not connected to daemon. Is it running?');
    }

    const request = createRequest(command, payload);
    return this.sendRequest(request);
  }

  /**
   * Send request and wait for response
   */
  private sendRequest(request: IpcRequest): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.socket) {
        reject(new Error('Socket not available'));
        return;
      }

      // Setup timeout
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(request.id);
        reject(new Error(`Request ${request.id} timed out`));
      }, this.requestTimeoutMs);

      // Store pending request
      this.pendingRequests.set(request.id, {
        resolve,
        reject,
        timeout,
      });

      // Send request
      const message = JSON.stringify(request) + '\n';
      this.socket.write(message, (error) => {
        if (error) {
          this.pendingRequests.delete(request.id);
          clearTimeout(timeout);
          reject(error);
        }
      });
    });
  }

  /**
   * Handle incoming data from socket
   */
  private handleData(data: Buffer): void {
    this.messageBuffer += data.toString('utf8');

    // Process complete messages (separated by newlines)
    const lines = this.messageBuffer.split('\n');
    this.messageBuffer = lines.pop() || ''; // Keep incomplete line

    for (const line of lines) {
      if (line.trim()) {
        try {
          const message = JSON.parse(line) as IpcResponse | IpcErrorResponse;
          this.handleMessage(message);
        } catch (error) {
          logger.error(`Failed to parse IPC message: ${(error as Error).message}`);
        }
      }
    }
  }

  /**
   * Handle received message
   */
  private handleMessage(message: IpcResponse | IpcErrorResponse): void {
    const pending = this.pendingRequests.get(message.id);
    if (!pending) {
      logger.warningRateLimited(
        'ipc-unknown-msg',
        `Received response for unknown request ${message.id}`
      );
      return;
    }

    this.pendingRequests.delete(message.id);
    clearTimeout(pending.timeout);

    if (message.type === 'error') {
      const error = new Error(
        `[${(message as IpcErrorResponse).error.code}] ${(message as IpcErrorResponse).error.message}`
      );
      pending.reject(error);
    } else {
      pending.resolve((message as IpcResponse).payload);
    }
  }

  /**
   * Check if connected
   */
  isConnected(): boolean {
    return this.connected;
  }

  /**
   * Disconnect from daemon
   */
  async disconnect(): Promise<void> {
    return new Promise((resolve) => {
      if (this.socket) {
        this.socket.destroy();
      }
      this.connected = false;
      resolve();
    });
  }
}
