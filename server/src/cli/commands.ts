import { IpcClient } from '../ipc/index.js';
import type { IpcCommand, SendToolPayload, ReadResourcePayload } from '../ipc/protocol.js';

/**
 * CLI Command Handlers
 * These commands communicate with the daemon via IPC
 */

export class CliCommandHandler {
  private client: IpcClient;

  constructor(client: IpcClient) {
    this.client = client;
  }

  /**
   * Send a tool command to daemon
   */
  async sendTool(name: string, args?: Record<string, unknown>): Promise<unknown> {
    const payload: SendToolPayload = { name, arguments: args };
    return this.client.sendCommand('send_tool', payload);
  }

  /**
   * Read a resource from daemon
   */
  async readResource(uri: string): Promise<unknown> {
    const payload: ReadResourcePayload = { uri };
    return this.client.sendCommand('read_resource', payload);
  }

  /**
   * List all available tools
   */
  async listTools(): Promise<unknown> {
    return this.client.sendCommand('list_tools');
  }

  /**
   * List all available resources
   */
  async listResources(): Promise<unknown> {
    return this.client.sendCommand('list_resources');
  }

  /**
   * Get daemon status
   */
  async getStatus(): Promise<unknown> {
    return this.client.sendCommand('status');
  }

  /**
   * Get connection status
   */
  async getConnectionStatus(): Promise<unknown> {
    return this.client.sendCommand('get_connection_status');
  }

  /**
   * Ping daemon
   */
  async ping(): Promise<unknown> {
    return this.client.sendCommand('ping');
  }

  /**
   * Disconnect from Godot
   */
  async disconnectGodot(): Promise<unknown> {
    return this.client.sendCommand('disconnect_godot');
  }

  /**
   * Disconnect IPC
   */
  async disconnectIpc(): Promise<unknown> {
    return this.client.sendCommand('disconnect_ipc');
  }

  /**
   * Format result for display
   */
  static formatResult(result: unknown): string {
    if (typeof result === 'string') {
      return result;
    }
    return JSON.stringify(result, null, 2);
  }
}
