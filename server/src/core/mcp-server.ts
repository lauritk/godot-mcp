import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

import { registry } from './registry.js';
import { registerAllTools } from '../tools/index.js';
import { registerAllResources } from '../resources/index.js';
import { GodotCommandError } from '../utils/errors.js';
import { setMcpServer, logger } from '../utils/logger.js';
import { getServerVersion } from '../version.js';
import { getGodotConnection } from '../connection/websocket.js';

/**
 * Initialize Godot WebSocket connection
 * Should be called before starting the server
 */
export async function initializeGodotConnection(): Promise<void> {
  const { initializeConnection } = await import('../connection/websocket.js');
  await initializeConnection();
}

/**
 * Create and configure the MCP server with all handlers
 * This is the single source of truth for MCP server setup
 */
export function createMcpServer(): Server {
  // Register all tools and resources
  registerAllTools();
  registerAllResources();

  const server = new Server(
    {
      name: 'godot-mcp',
      version: getServerVersion(),
    },
    {
      capabilities: {
        tools: {},
        resources: {},
        logging: {},
      },
    }
  );

  setMcpServer(server);

  // Setup all request handlers
  setupMcpHandlers(server);

  return server;
}

/**
 * Setup MCP request handlers on the server
 */
export function setupMcpHandlers(server: Server): void {
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools: registry.getToolList() };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const godot = getGodotConnection();

    try {
      const result = await registry.executeTool(name, args ?? {}, { godot });
      if (typeof result === 'string') {
        return {
          content: [{ type: 'text', text: result }],
        };
      }
      return {
        content: [result],
      };
    } catch (error) {
      let message: string;
      if (error instanceof GodotCommandError) {
        message = `[${error.code}] ${error.message}`;
      } else if (error instanceof Error) {
        message = error.message;
      } else {
        message = String(error);
      }
      return {
        content: [{ type: 'text', text: `Error: ${message}` }],
        isError: true,
      };
    }
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    return { resources: registry.getResourceList() };
  });

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const { uri } = request.params;
    const godot = getGodotConnection();
    const resource = registry.getResourceByUri(uri);

    try {
      const content = await registry.readResource(uri, { godot });
      return {
        contents: [{ uri, mimeType: resource?.mimeType ?? 'application/json', text: content }],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to read resource: ${message}`);
    }
  });
}

/**
 * Start MCP server with stdio transport
 */
export async function startMcpServerWithStdio(server: Server): Promise<void> {
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
  const transport = new StdioServerTransport();
  await server.connect(transport);
  logger.info('MCP server started with stdio transport');
}
