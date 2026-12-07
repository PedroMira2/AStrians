import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { CleanTarget, PlatformAdapter } from '@nexus/contracts';

const execFileAsync = promisify(execFile);

export class LinuxPlatformAdapter implements PlatformAdapter {
  public readonly platform = 'linux' as const;

  public getBrowserCacheTargets(): Array<{ id: string; name: string; path: string; category: CleanTarget['category'] }> {
    const home = os.homedir();
    const xdgCache = process.env.XDG_CACHE_HOME || path.join(home, '.cache');
    const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(home, '.config');

    return [
      { id: 'chrome_cache', name: 'Cache do Google Chrome', path: path.join(xdgCache, 'google-chrome', 'Default', 'Cache'), category: 'Navegadores' },
      { id: 'chromium_cache', name: 'Cache do Chromium', path: path.join(xdgCache, 'chromium', 'Default', 'Cache'), category: 'Navegadores' },
      { id: 'brave_cache', name: 'Cache do Brave', path: path.join(xdgCache, 'BraveSoftware', 'Brave-Browser', 'Default', 'Cache'), category: 'Navegadores' },
      { id: 'edge_cache', name: 'Cache do Microsoft Edge', path: path.join(xdgCache, 'microsoft-edge', 'Default', 'Cache'), category: 'Navegadores' },
      { id: 'firefox_cache', name: 'Cache do Mozilla Firefox', path: path.join(xdgCache, 'mozilla', 'firefox'), category: 'Navegadores' },
      { id: 'chrome_code_cache', name: 'Code Cache do Chrome', path: path.join(xdgConfig, 'google-chrome', 'Default', 'Code Cache'), category: 'Navegadores' },
    ];
  }

  public getSystemJunkTargets(): Array<{ id: string; name: string; path: string; category: CleanTarget['category'] }> {
    const home = os.homedir();
    const xdgCache = process.env.XDG_CACHE_HOME || path.join(home, '.cache');

    return [
      { id: 'tmp_dir', name: 'Ficheiros Temporários (/tmp)', path: os.tmpdir(), category: 'Sistema' },
      { id: 'thumbnails', name: 'Miniaturas do Gestor de Ficheiros', path: path.join(xdgCache, 'thumbnails'), category: 'Cache' },
      { id: 'trash_files', name: 'Lixo do Utilizador (FreeDesktop Trash)', path: path.join(home, '.local', 'share', 'Trash', 'files'), category: 'Sistema' },
    ];
  }

  public async getDefaultGateway(): Promise<string> {
    try {
      const routeTable = fs.readFileSync('/proc/net/route', 'utf8');
      for (const line of routeTable.split('\n').slice(1)) {
        const cols = line.trim().split(/\s+/);
        if (cols.length >= 3 && cols[1] === '00000000' && cols[2]) {
          const hex = cols[2];
          if (hex.length === 8) {
            const bytes = [
              parseInt(hex.slice(6, 8), 16),
              parseInt(hex.slice(4, 6), 16),
              parseInt(hex.slice(2, 4), 16),
              parseInt(hex.slice(0, 2), 16),
            ];
            return bytes.join('.');
          }
        }
      }
    } catch {
      // Fallback via ip route
    }

    try {
      const { stdout } = await execFileAsync('ip', ['route', 'show', 'default'], { timeout: 3000 });
      const match = stdout.match(/default via ([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+)/);
      if (match?.[1]) return match[1];
    } catch {
      // ignore
    }
    return '192.168.1.1';
  }

  public async getActiveProcesses(): Promise<Array<{ pid: number; name: string; memoryDesc: string }>> {
    try {
      const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,comm=,rss='], { maxBuffer: 5 * 1024 * 1024 });
      const processes: Array<{ pid: number; name: string; memoryDesc: string }> = [];
      for (const line of stdout.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const parts = trimmed.split(/\s+/);
        const pid = Number(parts[0]);
        const name = parts[1] ?? '';
        const rssKb = Number(parts[2] ?? 0);
        if (Number.isFinite(pid) && name) {
          processes.push({ pid, name, memoryDesc: `${Math.round(rssKb / 1024)} MB` });
        }
      }
      return processes;
    } catch {
      return [];
    }
  }

  public async getAutostartEntries(): Promise<Array<{ name: string; command: string; location: string; removable: boolean }>> {
    const autostartDir = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart');
    if (!fs.existsSync(autostartDir)) return [];
    const results: Array<{ name: string; command: string; location: string; removable: boolean }> = [];
    for (const file of fs.readdirSync(autostartDir)) {
      if (!file.endsWith('.desktop')) continue;
      const fullPath = path.join(autostartDir, file);
      try {
        const content = fs.readFileSync(fullPath, 'utf8');
        const nameMatch = content.match(/^Name=(.+)$/m);
        const execMatch = content.match(/^Exec=(.+)$/m);
        results.push({
          name: nameMatch?.[1]?.trim() || file,
          command: execMatch?.[1]?.trim() || '',
          location: fullPath,
          removable: true,
        });
      } catch {
        // ignore unreadable file
      }
    }
    return results;
  }

  public async removeAutostartEntry(_name: string, location: string): Promise<{ success: boolean; error?: string }> {
    const autostartDir = path.resolve(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart');
    const resolved = path.resolve(location);
    if (!resolved.startsWith(`${autostartDir}${path.sep}`) || !resolved.endsWith('.desktop')) {
      return { success: false, error: 'Caminho de arranque inválido.' };
    }
    try {
      if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
      return { success: true };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  public async emptyTrash(): Promise<{ success: boolean; error?: string }> {
    const trashBase = path.join(os.homedir(), '.local', 'share', 'Trash');
    try {
      for (const sub of ['files', 'info']) {
        const dir = path.join(trashBase, sub);
        if (!fs.existsSync(dir)) continue;
        for (const entry of fs.readdirSync(dir)) {
          fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
        }
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  public async killProcessTree(pid: number): Promise<void> {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // already exited
      }
    }
  }

  public getBinaryAssetConfig(tool: 'cloudflared' | 'pocketbase'): {
    url: string;
    binaryName: string;
    archiveType: 'none' | 'zip';
  } {
    const isArm64 = os.arch() === 'arm64';
    if (tool === 'cloudflared') {
      return {
        url: isArm64
          ? 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64'
          : 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64',
        binaryName: 'cloudflared',
        archiveType: 'none',
      };
    }
    return {
      url: isArm64
        ? 'https://github.com/pocketbase/pocketbase/releases/download/v0.25.9/pocketbase_0.25.9_linux_arm64.zip'
        : 'https://github.com/pocketbase/pocketbase/releases/download/v0.25.9/pocketbase_0.25.9_linux_amd64.zip',
      binaryName: 'pocketbase',
      archiveType: 'zip',
    };
  }
}
