import * as fs from 'fs';
import * as path from 'path';
import { getPidFilePath } from '../ipc/paths.js';
import { logger } from '../utils/logger.js';

/**
 * Daemon lifecycle management utilities
 */

/**
 * Write PID file for daemon
 */
export function writePidFile(pid: number): void {
  const pidPath = getPidFilePath();
  try {
    fs.writeFileSync(pidPath, pid.toString(), 'utf8');
    logger.info(`PID file written to ${pidPath}`);
  } catch (error) {
    logger.error(`Failed to write PID file: ${(error as Error).message}`);
  }
}

/**
 * Remove PID file
 */
export function removePidFile(): void {
  const pidPath = getPidFilePath();
  try {
    if (fs.existsSync(pidPath)) {
      fs.unlinkSync(pidPath);
    }
  } catch (error) {
    // Ignore cleanup errors
  }
}

/**
 * Read PID from file
 */
export function readPidFile(): number | null {
  const pidPath = getPidFilePath();
  try {
    if (fs.existsSync(pidPath)) {
      const pidStr = fs.readFileSync(pidPath, 'utf8').trim();
      const pid = parseInt(pidStr, 10);
      return isNaN(pid) ? null : pid;
    }
  } catch (error) {
    logger.error(`Failed to read PID file: ${(error as Error).message}`);
  }
  return null;
}

/**
 * Check if daemon process is running
 */
export function isDaemonRunning(): boolean {
  const pid = readPidFile();
  if (!pid) return false;

  try {
    // Signal 0 checks if process exists without sending signal
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Process doesn't exist
    removePidFile();
    return false;
  }
}

/**
 * Get daemon PID
 */
export function getDaemonPid(): number | null {
  const pid = readPidFile();
  return pid && isDaemonProcessAlive(pid) ? pid : null;
}

/**
 * Check if a specific PID is alive
 */
export function isDaemonProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return false;
  }
}

/**
 * Forcefully terminate daemon by PID
 */
export function killDaemonByPid(pid: number): void {
  try {
    process.kill(pid, 'SIGTERM');
    logger.info(`Sent SIGTERM to daemon process ${pid}`);

    // Wait a bit, then force kill if needed
    setTimeout(() => {
      if (isDaemonProcessAlive(pid)) {
        process.kill(pid, 'SIGKILL');
        logger.info(`Sent SIGKILL to daemon process ${pid}`);
      }
    }, 2000);
  } catch (error) {
    logger.error(`Failed to kill daemon: ${(error as Error).message}`);
  }
}

/**
 * Get daemon status
 */
export interface DaemonStatus {
  running: boolean;
  pid: number | null;
  uptime_seconds: number | null;
}

export function getDaemonStatus(): DaemonStatus {
  const pid = readPidFile();
  const running = isDaemonRunning();

  if (!running) {
    removePidFile();
    return { running: false, pid: null, uptime_seconds: null };
  }

  // Note: Real uptime calculation would require additional tracking
  // For now, we just return null
  return {
    running: true,
    pid: pid || null,
    uptime_seconds: null,
  };
}
