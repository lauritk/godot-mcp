import { createMcpServer, startMcpServerWithStdio, initializeGodotConnection } from './core/mcp-server.js';
import { logger } from './utils/logger.js';

/**
 * Main entry point for direct/standalone MCP server mode
 * Uses stdio transport for communication
 */
export async function main() {
  try {
    // Initialize Godot WebSocket connection
    await initializeGodotConnection();

    // Create MCP server with all handlers
    const server = createMcpServer();

    // Start server with stdio transport
    await startMcpServerWithStdio(server);

    logger.info('Server started in direct mode');
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    logger.error(`Failed to start server: ${errorMsg}`);
    process.exit(1);
  }
}
