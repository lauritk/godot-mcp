# godot-mcp

MCP server that connects Claude to your Godot editor. Less copy-paste, more creating.

## Why This Exists

Using AI assistants for game dev means a lot of back-and-forth: copying error messages, describing what's on screen, pasting debug output, manually applying suggested changes. It works, but it's tedious.

This MCP gives Claude direct access to your Godot editor. It can see your scene tree, capture screenshots, read errors, and make changes directly. You stay focused on the creative work while the mechanical relay disappears. Faster iterations, less busywork, more time building the game you actually want to make.

## Quick Start

### 1. Configure your AI assistant

**Claude Desktop** (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS):

```json
{
  "mcpServers": {
    "godot-mcp": {
      "command": "npx",
      "args": ["-y", "@satelliteoflove/godot-mcp"]
    }
  }
}
```

**Claude Code** (`.mcp.json` in your project):

```json
{
  "mcpServers": {
    "godot-mcp": {
      "command": "npx",
      "args": ["-y", "@satelliteoflove/godot-mcp"]
    }
  }
}
```

### 2. Install the Godot addon

```bash
npx @satelliteoflove/godot-mcp --install-addon /path/to/your/godot/project
```

Enable in Godot: **Project Settings > Plugins > Godot MCP**

### 3. Go

Open your Godot project, restart your AI assistant, and start building.

## What Claude Can Do

- **See** your editor, scenes, running game, errors, and performance
- **Inspect** nodes, resources, animations, tilemaps, 3D spatial data
- **Modify** scenes, nodes, scripts, animations, tilemaps directly
- **Test** by running the game and injecting input
- **Learn** by fetching Godot docs on demand

## Documentation

- [Claude Code Setup Guide](docs/claude-code-setup.md) - CLAUDE.md templates and workflows
- [Tools Reference](docs/tools/README.md) - All 11 tools with full API docs
- [Resources Reference](docs/resources.md) - MCP resources for reading project data
- [Contributing](CONTRIBUTING.md) - Dev setup, adding tools, release process
- [Changelog](server/CHANGELOG.md) - Release history

## Architecture

### Direct Mode (Default)
```
[Claude/MCP Client] <--stdio--> [MCP Server] <--WebSocket:6550--> [Godot Addon]
```

### Daemon + IPC Mode
```
┌────────────────────────────────────────────────────┐
│                    MCP Daemon                      │
│  ┌──────────────────────────────────────────────┐  │
│  │      IPC Server (Socket/Named Pipe)          │  │
│  │   Unix: /tmp/godot-mcp.sock                  │  │
│  │   Windows: \\.\pipe\godot-mcp                │  │
│  └────────────────┬─────────────────────────────┘  │
│                   │                                 │
│  ┌────────────────▼─────────────────────────────┐  │
│  │           MCP Server (stdio)                 │  │
│  │  - Tool Registry                             │  │
│  │  - Resource Registry                         │  │
│  └────────────────┬─────────────────────────────┘  │
│                   │                                 │
│  ┌────────────────▼─────────────────────────────┐  │
│  │      Godot WebSocket Connection              │  │
│  │  - Auto-reconnect                            │  │
│  │  - WSL detection                             │  │
│  └──────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────┘
                     ▲
          IPC Commands (request/response)
                     │
      ┌──────────────┼──────────────┬──────────────┐
      │              │              │              │
┌─────▼────┐  ┌─────▼──────┐  ┌───▼──────┐  ┌───▼────────┐
│ CLI      │  │ Interactive│  │ MCP      │  │ External   │
│ Commands │  │ CLI (-I)   │  │ Client   │  │ Tools      │
│          │  │            │  │ (stdio)  │  │            │
└──────────┘  └────────────┘  └──────────┘  └────────────┘
```

## Daemon & Interactive CLI

### Why Use Daemon Mode?

- **Persistence**: Daemon keeps running in background, ready for multiple CLI sessions
- **Resource efficiency**: Single Godot WebSocket connection shared across multiple clients
- **Interactive development**: Use interactive CLI to explore tools and test commands
- **Flexibility**: Run daemon in one terminal, use interactive CLI in another

### Daemon Control

```bash
# Start daemon
godot-mcp --daemon
# or
godot-mcp daemon start

# Check daemon status
godot-mcp daemon status

# Stop daemon
godot-mcp daemon stop

# Restart daemon
godot-mcp daemon restart
```

### Interactive CLI Mode

Interactive CLI provides a REPL-like interface to interact with the daemon:

```bash
# Start interactive mode (auto-starts daemon if needed)
godot-mcp --interactive
# or
godot-mcp -I

# Start interactive mode in direct mode (no daemon)
godot-mcp --interactive --direct
```

#### Interactive CLI Commands

Once in interactive mode, you can use:

```
Connection:
  status                  Show daemon status
  connection              Show Godot connection status
  ping                    Ping daemon

Tools & Resources:
  tools                   List available tools
  resources               List available resources
  tool <name> [args]      Execute a tool (args as JSON)
  resource <uri>          Read a resource

Control:
  disconnect_godot        Disconnect from Godot
  disconnect_ipc          Disconnect IPC session
  clear                   Clear screen
  help                    Show this help
  quit, exit              Exit interactive mode
```

Example interactive session:

```bash
$ godot-mcp -I

🎮 Godot MCP - Interactive CLI
✅ Connected! Type "help" for commands.

godot> ping
✅ {"message":"pong","daemon_pid":12345}

godot> status
📊 Daemon Status:
{
  "daemon_running": true,
  "daemon_pid": 12345,
  "godot_connected": true,
  "ipc_clients": 1,
  "uptime_ms": 5234
}

godot> tools
🛠️  Available Tools:
{
  "tools": [...]
}

godot> tool editor get_state
🔧 Executing tool: editor with action: get_state
{
  "success": true,
  "result": {...}
}

godot> quit
👋 Goodbye! Session uptime: 2m35s
```

## Mode Selection

Choose the mode that best fits your workflow:

### Direct Mode (Default)
```bash
godot-mcp              # Starts MCP server directly
godot-mcp --direct     # Explicitly use direct mode
```
- **Best for**: Single-use invocations, CI/CD, simple automation
- **Characteristics**: Lightweight, no background process, stdio-based

### Daemon Mode
```bash
godot-mcp --daemon              # Start daemon
godot-mcp -I                    # Start interactive CLI (uses daemon)
```
- **Best for**: Development, interactive exploration, multiple tools
- **Characteristics**: Background process, persistent connection, IPC-based

### Interactive CLI
```bash
godot-mcp --interactive         # Interactive mode with daemon
godot-mcp -I --direct           # Interactive mode without daemon
```
- **Best for**: Learning tools, testing commands, development workflow
- **Characteristics**: REPL interface, command history, status display

## Cross-Platform Compatibility

The daemon and IPC layer work seamlessly across platforms:

| Platform | IPC Method | Socket Path |
|----------|-----------|-------------|
| Linux/macOS | Unix Socket | `/tmp/godot-mcp.sock` or `$XDG_RUNTIME_DIR/godot-mcp.sock` |
| Windows | Named Pipe | `\\.\pipe\godot-mcp` |

PID files stored at:
- Linux/macOS: `/tmp/godot-mcp.pid`
- Windows: `%TEMP%\godot-mcp.pid`

## Requirements

- Node.js 20+
- Godot 4.5+

## Troubleshooting

### Daemon won't start

**Problem**: `Failed to connect to daemon` or daemon startup fails

**Solutions**:
1. Check if port 6550 is available (Godot WebSocket)
2. Verify Godot is running with the addon enabled
3. Check logs: `godot-mcp daemon status`
4. Try restarting: `godot-mcp daemon restart`
5. Use direct mode as fallback: `godot-mcp --direct`

### IPC connection errors

**Problem**: `Failed to connect to IPC daemon` or socket errors

**Solutions**:
1. Verify daemon is running: `godot-mcp daemon status`
2. On Unix, check socket file exists: `ls -la /tmp/godot-mcp.sock`
3. On Windows, check pipe is accessible: `godot-mcp daemon status`
4. Clean up stale socket: `rm /tmp/godot-mcp.sock` (Unix) then restart daemon
5. Try direct mode: `godot-mcp --interactive --direct`

### Godot connection issues

**Problem**: `godot_connected: false` in status

**Solutions**:
1. Verify Godot addon is enabled: Project Settings > Plugins > Godot MCP
2. Check Godot is running and listening on port 6550
3. For WSL users: Check bind mode in Godot MCP panel (may need "WSL" mode)
4. Check network connectivity between server and Godot
5. Restart Godot and daemon

### Multiple daemon instances

**Problem**: `Address already in use` or multiple daemons running

**Solutions**:
1. Stop all daemons: `killall node` (careful - kills all Node processes)
2. Or specifically: `godot-mcp daemon stop` then verify: `godot-mcp daemon status`
3. Clean up PID file: `rm /tmp/godot-mcp.pid` (Unix) or `del %TEMP%\godot-mcp.pid` (Windows)
4. Try restarting: `godot-mcp daemon restart`

## Development

```bash
cd server
npm install && npm run build
npm test

# Development mode with watch
npm run dev                 # TypeScript watch mode
npm run daemon:dev          # Start daemon with watch
npm run interactive:dev     # Start interactive CLI with watch

# Production
npm run daemon              # Start daemon
npm run interactive         # Start interactive CLI
```

### npm Scripts Reference

| Script | Purpose |
|--------|---------|
| `npm run build` | Compile TypeScript to JavaScript |
| `npm run dev` | Watch TypeScript files and recompile |
| `npm run test` | Run tests once |
| `npm run test:watch` | Run tests in watch mode |
| `npm run daemon` | Start MCP daemon (production) |
| `npm run daemon:dev` | Start daemon with TypeScript watch |
| `npm run interactive` | Start interactive CLI (production) |
| `npm run interactive:dev` | Start interactive CLI with watch |
| `npm run cli` | Run CLI directly with compiled JS |

## License

MIT
