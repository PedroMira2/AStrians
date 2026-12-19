import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { PlatformAdapter } from '@nexus/contracts';

const execFileAsync = promisify(execFile);

export type ExternalBinaryTool = 'cloudflared' | 'pocketbase';

export async function resolveBinaryPath(tool: ExternalBinaryTool, userDataDir: string): Promise<string | null> {
  const exeName = process.platform === 'win32' ? `${tool}.exe` : tool;
  if (userDataDir) {
    const localCandidate = path.join(path.resolve(userDataDir), 'bin', exeName);
    if (fs.existsSync(localCandidate)) {
      try {
        if (fs.lstatSync(localCandidate).isFile()) return localCandidate;
      } catch {
        // ignore stat failure
      }
    }
  }

  const locator = process.platform === 'win32' ? 'where.exe' : 'which';
  try {
    const { stdout } = await execFileAsync(locator, [tool], { timeout: 3000, windowsHide: true });
    const first = stdout.trim().split(/\r?\n/)[0]?.trim();
    if (first && fs.existsSync(first)) return first;
  } catch {
    // not in PATH
  }
  return null;
}

function findFileRecursive(dir: string, targetFileName: string): string | null {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name.toLowerCase() === targetFileName.toLowerCase()) {
      return full;
    }
    if (entry.isDirectory()) {
      const nested = findFileRecursive(full, targetFileName);
      if (nested) return nested;
    }
  }
  return null;
}

function escapePowerShellSingleQuoted(value: string): string {
  return value.replace(/'/g, "''");
}

async function extractZipFile(zipPath: string, destDir: string): Promise<void> {
  if (process.platform === 'win32') {
    const safeZip = escapePowerShellSingleQuoted(zipPath);
    const safeDest = escapePowerShellSingleQuoted(destDir);
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${safeZip}' -DestinationPath '${safeDest}' -Force`],
      { timeout: 60_000, windowsHide: true }
    );
    return;
  }

  try {
    await execFileAsync('unzip', ['-o', zipPath, '-d', destDir], { timeout: 60_000 });
    return;
  } catch {
    // Fallback para python3 -m zipfile caso unzip não esteja instalado
    await execFileAsync('python3', ['-m', 'zipfile', '-e', zipPath, destDir], { timeout: 60_000 });
  }
}

export async function installBinary(
  tool: ExternalBinaryTool,
  adapter: PlatformAdapter,
  userDataDir: string,
  fetchFn: typeof fetch = fetch
): Promise<{ ok: boolean; binaryPath?: string; version?: string; error?: string }> {
  try {
    const cfg = adapter.getBinaryAssetConfig(tool);
    if (!cfg.url.startsWith('https://') && !cfg.url.startsWith('http://127.0.0.1')) {
      return { ok: false, error: `URL de download inválida ou insegura para ${tool}.` };
    }

    const binDir = path.join(path.resolve(userDataDir), 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const targetPath = path.join(binDir, cfg.binaryName);

    const resp = await fetchFn(cfg.url, { signal: AbortSignal.timeout(90_000) });
    if (!resp.ok) {
      return { ok: false, error: `Falha no download de ${tool}: HTTP ${resp.status}` };
    }

    const bytes = Buffer.from(await resp.arrayBuffer());
    if (bytes.length === 0) {
      return { ok: false, error: `Ficheiro descarregado para ${tool} está vazio.` };
    }

    if (cfg.archiveType === 'zip') {
      const tmpDir = fs.mkdtempSync(path.join(binDir, `.extract-${tool}-`));
      const zipPath = path.join(tmpDir, `${tool}.zip`);
      try {
        fs.writeFileSync(zipPath, bytes);
        await extractZipFile(zipPath, tmpDir);
        const extracted = findFileRecursive(tmpDir, cfg.binaryName);
        if (!extracted) {
          return { ok: false, error: `Binário '${cfg.binaryName}' não encontrado dentro do ZIP.` };
        }
        fs.copyFileSync(extracted, targetPath);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    } else {
      fs.writeFileSync(targetPath, bytes);
    }

    if (process.platform !== 'win32') {
      fs.chmodSync(targetPath, 0o755);
    }

    let version: string | undefined;
    try {
      const { stdout, stderr } = await execFileAsync(targetPath, ['--version'], {
        timeout: 4000,
        windowsHide: true,
      });
      version = (stdout || stderr).trim().split(/\r?\n/)[0]?.slice(0, 64);
    } catch {
      // Binary may not support --version if minimal fake stub
    }

    return { ok: true, binaryPath: targetPath, version };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export class ExternalBinaryManager {
  public resolveBinaryPath(tool: ExternalBinaryTool, userDataDir: string): Promise<string | null> {
    return resolveBinaryPath(tool, userDataDir);
  }

  public installBinary(
    tool: ExternalBinaryTool,
    adapter: PlatformAdapter,
    userDataDir: string,
    fetchFn: typeof fetch = fetch
  ): Promise<{ ok: boolean; binaryPath?: string; version?: string; error?: string }> {
    return installBinary(tool, adapter, userDataDir, fetchFn);
  }
}
