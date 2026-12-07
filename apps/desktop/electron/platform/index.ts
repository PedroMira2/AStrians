import type { PlatformAdapter } from '@nexus/contracts';
import { LinuxPlatformAdapter } from './linux.js';
import { WindowsPlatformAdapter } from './windows.js';

export function createPlatformAdapter(): PlatformAdapter {
  if (process.platform === 'win32') {
    return new WindowsPlatformAdapter();
  }
  return new LinuxPlatformAdapter();
}
