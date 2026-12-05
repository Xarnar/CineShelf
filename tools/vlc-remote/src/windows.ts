import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  WindowsDisplayMode,
  WindowsPowerAction,
  WindowsPowerRequest,
} from '@cineshelf/shared';

const execFileAsync = promisify(execFile);

const DISPLAY_SWITCH_FLAGS: Record<WindowsDisplayMode, string> = {
  external: '/external',
  extend: '/extend',
  internal: '/internal',
  clone: '/clone',
};

export class WindowsControlError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'WindowsControlError';
    this.statusCode = statusCode;
  }
}

export function isValidDisplayMode(value: unknown): value is WindowsDisplayMode {
  return (
    value === 'external' ||
    value === 'extend' ||
    value === 'internal' ||
    value === 'clone'
  );
}

export function isValidPowerAction(value: unknown): value is WindowsPowerAction {
  return (
    value === 'suspend' ||
    value === 'shutdown' ||
    value === 'abort_shutdown'
  );
}

/**
 * Switches Windows display projection mode via `displayswitch.exe`.
 */
export async function switchWindowsDisplay(
  mode: WindowsDisplayMode
): Promise<{ mode: WindowsDisplayMode; flag: string }> {
  const flag = DISPLAY_SWITCH_FLAGS[mode];
  await execFileAsync('displayswitch.exe', [flag], {
    windowsHide: true,
    timeout: 5000,
  });

  return { mode, flag };
}

/**
 * Executes a Windows power management action when `ENABLE_POWER_CONTROLS=true`.
 */
export async function executeWindowsPowerAction(
  request: WindowsPowerRequest,
  powerControlsEnabled: boolean
): Promise<{ action: WindowsPowerAction; delaySeconds?: number }> {
  if (!powerControlsEnabled) {
    throw new WindowsControlError(
      'Los controles de energía están deshabilitados (ENABLE_POWER_CONTROLS=false).',
      403
    );
  }

  switch (request.action) {
    case 'suspend': {
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)",
        ],
        {
          windowsHide: true,
          timeout: 10000,
        }
      );
      return { action: 'suspend' };
    }

    case 'shutdown': {
      const rawDelay = request.delaySeconds ?? 5;
      const delaySeconds = Number.isFinite(rawDelay)
        ? Math.max(0, Math.min(3600, Math.floor(rawDelay)))
        : 5;

      await execFileAsync(
        'shutdown.exe',
        ['/s', '/t', String(delaySeconds)],
        {
          windowsHide: true,
          timeout: 5000,
        }
      );
      return { action: 'shutdown', delaySeconds };
    }

    case 'abort_shutdown': {
      await execFileAsync('shutdown.exe', ['/a'], {
        windowsHide: true,
        timeout: 5000,
      });
      return { action: 'abort_shutdown' };
    }
  }
}
