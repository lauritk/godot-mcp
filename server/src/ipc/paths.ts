import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

/**
 * Get the platform-specific IPC socket/pipe path
 * Linux/macOS: Unix socket at /tmp or $XDG_RUNTIME_DIR
 * Windows: Named pipe at \\.\pipe\godot-mcp
 */
export function getIpcPath(): string {
  const platform = process.platform;

  if (platform === 'win32') {
    // Windows named pipe
    return '\\\\.\\pipe\\godot-mcp';
  }

  // Unix socket (Linux, macOS)
  const runtimeDir = process.env.XDG_RUNTIME_DIR;
  if (runtimeDir && fs.existsSync(runtimeDir)) {
    return path.join(runtimeDir, 'godot-mcp.sock');
  }

  // Fallback to /tmp
  return path.join(os.tmpdir(), 'godot-mcp.sock');
}

/**
 * Get PID file path for daemon
 */
export function getPidFilePath(): string {
  const platform = process.platform;

  if (platform === 'win32') {
    return path.join(process.env.TEMP || os.tmpdir(), 'godot-mcp.pid');
  }

  return path.join(os.tmpdir(), 'godot-mcp.pid');
}

/**
 * Check if running on Windows
 */
export function isWindows(): boolean {
  return process.platform === 'win32';
}

/**
 * Clean up IPC socket file (Unix only)
 */
export function cleanupSocketFile(): void {
  if (isWindows()) return; // Named pipes cleanup is automatic

  const socketPath = getIpcPath();
  try {
    if (fs.existsSync(socketPath)) {
      fs.unlinkSync(socketPath);
    }
  } catch (error) {
    // Ignore cleanup errors
  }
}
