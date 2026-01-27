/**
 * IPC Message Protocol
 * Request/Response format for daemon-client communication
 */

export type IpcMessageType =
  | 'request'
  | 'response'
  | 'error'
  | 'notification';

export interface IpcMessage {
  id: string;
  type: IpcMessageType;
  command: string;
  payload?: unknown;
  error?: {
    code: string;
    message: string;
  };
}

export type IpcCommand =
  | 'ping'
  | 'status'
  | 'send_tool'
  | 'read_resource'
  | 'disconnect_godot'
  | 'disconnect_ipc'
  | 'get_connection_status'
  | 'list_tools'
  | 'list_resources';

/**
 * IPC Request - Client to Daemon
 */
export interface IpcRequest extends IpcMessage {
  type: 'request';
  command: IpcCommand;
}

/**
 * IPC Response - Daemon to Client
 */
export interface IpcResponse extends IpcMessage {
  type: 'response';
}

/**
 * IPC Error Response
 */
export interface IpcErrorResponse extends IpcMessage {
  type: 'error';
  error: {
    code: string;
    message: string;
  };
}

/**
 * Tool execution request payload
 */
export interface SendToolPayload {
  name: string;
  arguments?: Record<string, unknown>;
}

/**
 * Resource read request payload
 */
export interface ReadResourcePayload {
  uri: string;
}

/**
 * Connection status response
 */
export interface ConnectionStatus {
  daemon_running: boolean;
  godot_connected: boolean;
  ipc_connected: boolean;
  clients_connected: number;
}

/**
 * Generate unique message ID
 */
export function generateMessageId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Create request message
 */
export function createRequest(
  command: IpcCommand,
  payload?: unknown
): IpcRequest {
  return {
    id: generateMessageId(),
    type: 'request',
    command,
    payload,
  };
}

/**
 * Create response message
 */
export function createResponse(
  id: string,
  payload?: unknown
): IpcResponse {
  return {
    id,
    type: 'response',
    command: '', // Will be filled by handler
    payload,
  };
}

/**
 * Create error response
 */
export function createErrorResponse(
  id: string,
  code: string,
  message: string
): IpcErrorResponse {
  return {
    id,
    type: 'error',
    command: '',
    error: { code, message },
  };
}
