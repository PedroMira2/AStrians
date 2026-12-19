import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { CleanTarget, PlatformAdapter } from '@nexus/contracts';

const execFileAsync = promisify(execFile);

export class WindowsPlatformAdapter implements PlatformAdapter {
  public readonly platform = 'win32' as const;

  public getBrowserCacheTargets(): Array<{ id: string; name: string; path: string; category: CleanTarget['category'] }> {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return [
      { id: 'chrome_cache', name: 'Cache do Google Chrome', path: path.join(localApp, 'Google', 'Chrome', 'User Data', 'Default', 'Cache', 'Cache_Data'), category: 'Navegadores' },
      { id: 'edge_cache', name: 'Cache do Microsoft Edge', path: path.join(localApp, 'Microsoft', 'Edge', 'User Data', 'Default', 'Cache', 'Cache_Data'), category: 'Navegadores' },
      { id: 'brave_cache', name: 'Cache do Brave Browser', path: path.join(localApp, 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'Cache', 'Cache_Data'), category: 'Navegadores' },
      { id: 'firefox_cache', name: 'Cache do Mozilla Firefox', path: path.join(localApp, 'Mozilla', 'Firefox', 'Profiles'), category: 'Navegadores' },
    ];
  }

  public getSystemJunkTargets(): Array<{ id: string; name: string; path: string; category: CleanTarget['category'] }> {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const winDir = process.env.SystemRoot || 'C:\\Windows';
    return [
      { id: 'temp_user', name: 'Temporários do Utilizador', path: os.tmpdir(), category: 'Sistema' },
      { id: 'temp_win', name: 'Temporários do Windows', path: path.join(winDir, 'Temp'), category: 'Sistema' },
      { id: 'minidump', name: 'Relatórios Minidump', path: path.join(winDir, 'Minidump'), category: 'Logs' },
      { id: 'thumbs', name: 'Cache de Miniaturas Explorer', path: path.join(localApp, 'Microsoft', 'Windows', 'Explorer'), category: 'Cache' },
    ];
  }

  public async getDefaultGateway(): Promise<string> {
    try {
      const { stdout } = await execFileAsync('ipconfig', [], { timeout: 4000, windowsHide: true });
      const match = stdout.match(/(?:Default Gateway|Gateway Padr[aã]o)[ .:]+([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+)/i);
      if (match?.[1]) return match[1];
    } catch {
      // ignore
    }
    return '192.168.1.1';
  }

  public async getActiveProcesses(): Promise<Array<{ pid: number; name: string; memoryDesc: string }>> {
    try {
      const { stdout } = await execFileAsync('tasklist', ['/FO', 'CSV', '/NH'], {
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      });
      const list: Array<{ pid: number; name: string; memoryDesc: string }> = [];
      for (const line of stdout.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const parts = line.split('","').map((p) => p.replace(/"/g, ''));
        const name = parts[0] ?? '';
        const pid = Number(parts[1] ?? 0);
        const memoryDesc = parts[4] ?? '';
        if (name && Number.isFinite(pid)) {
          list.push({ pid, name, memoryDesc });
        }
      }
      return list;
    } catch {
      return [];
    }
  }

  public async getAutostartEntries(): Promise<Array<{ name: string; command: string; location: string; removable: boolean }>> {
    const script = [
      "$results = @()",
      "$keys = @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run')",
      "foreach ($k in $keys) { if (Test-Path $k) { $p = Get-ItemProperty $k; foreach ($prop in $p.PSObject.Properties) { if ($prop.Name -notmatch '^PS' -and $prop.Name -ne '') { $results += [PSCustomObject]@{ Name=$prop.Name; Command=\"$($prop.Value)\"; Location=$k; Removable=($k -like 'HKCU:*') } } } } }",
      "$results | ConvertTo-Json -Compress",
    ].join('; ');

    try {
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', script], {
        windowsHide: true,
        maxBuffer: 5 * 1024 * 1024,
      });
      const parsed = JSON.parse(stdout || '[]') as unknown;
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      return arr
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          name: String(item.Name ?? ''),
          command: String(item.Command ?? ''),
          location: String(item.Location ?? ''),
          removable: Boolean(item.Removable),
        }));
    } catch {
      return [];
    }
  }

  public async removeAutostartEntry(name: string, location: string): Promise<{ success: boolean; error?: string }> {
    const allowedPrefixes = [
      'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
      'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
    ];
    if (!allowedPrefixes.includes(location)) {
      return { success: false, error: 'Chave de registo fora da lista permitida.' };
    }
    if (!/^[a-zA-Z0-9 _.-]{1,128}$/.test(name)) {
      return { success: false, error: 'Nome de entrada inválido.' };
    }
    try {
      const safeLoc = location.replace(/'/g, "''");
      const safeName = name.replace(/'/g, "''");
      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-Command', `Remove-ItemProperty -LiteralPath '${safeLoc}' -Name '${safeName}' -Force -ErrorAction Stop`],
        { windowsHide: true }
      );
      return { success: true };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  public async emptyTrash(): Promise<{ success: boolean; error?: string }> {
    try {
      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-Command', 'Clear-RecycleBin -Force -ErrorAction SilentlyContinue'],
        { windowsHide: true }
      );
      return { success: true };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  public async killProcessTree(pid: number): Promise<void> {
    try {
      await execFileAsync('taskkill', ['/pid', String(pid), '/f', '/t'], { windowsHide: true });
    } catch {
      // already exited
    }
  }

  public getBinaryAssetConfig(tool: 'cloudflared' | 'pocketbase'): {
    url: string;
    binaryName: string;
    archiveType: 'none' | 'zip';
  } {
    if (tool === 'cloudflared') {
      return {
        url: 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe',
        binaryName: 'cloudflared.exe',
        archiveType: 'none',
      };
    }
    return {
      url: 'https://github.com/pocketbase/pocketbase/releases/download/v0.25.9/pocketbase_0.25.9_windows_amd64.zip',
      binaryName: 'pocketbase.exe',
      archiveType: 'zip',
    };
  }
}
