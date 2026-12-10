import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NexusDatabase } from '@nexus/database';

const safeStorageControl = vi.hoisted(() => ({ available: true }));

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '0.1.0',
    getPath: (name: string) => (name === 'exe' ? process.execPath : os.tmpdir()),
  },
  safeStorage: {
    isEncryptionAvailable: () => safeStorageControl.available,
    encryptString: (s: string) => Buffer.from(`ENC:${s}`, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8').replace(/^ENC:/, ''),
  },
}));

import { CoreEventBus } from '../electron/kernel/eventBus.js';
import { ModuleRegistry } from '../electron/kernel/moduleRegistry.js';
import { SecretsVault } from '../electron/kernel/secretsVault.js';
import { TaskManager } from '../electron/kernel/taskManager.js';
import { LinuxPlatformAdapter } from '../electron/platform/linux.js';
import { WindowsPlatformAdapter } from '../electron/platform/windows.js';
import { checkAppUpdates, downloadAndApplyUpdate, isNewerVersion } from '../electron/updater.js';
import { copyInstallTree, detectOsLabel, inspectInstallerSystem } from '../electron/installerIpc.js';
import { resolveEffectiveProjectsRoot } from '../electron/workspaceRoot.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-kernel-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  safeStorageControl.available = true;
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('apps/desktop kernel & platform adapters', () => {
  it('CoreEventBus emits and unsubscribes cleanly', () => {
    const bus = new CoreEventBus();
    const received: string[] = [];
    const unsub = bus.on('notification:toast', (p) => received.push(p.title));
    bus.emit('notification:toast', { title: 'A', body: '', severity: 'info' });
    unsub();
    bus.emit('notification:toast', { title: 'B', body: '', severity: 'info' });
    expect(received).toEqual(['A']);
  });

  it('TaskManager persists task lifecycle and handles failures', async () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(dir);
    const bus = new CoreEventBus();
    const tasks = new TaskManager(db, bus);
    const states: string[] = [];
    bus.on('task:updated', (t) => states.push(`${t.status}:${t.progress}`));

    try {
      const val = await tasks.runTask('system-guard', 'Tarefa Teste', async (report) => {
        report(50, 'Meio');
        return 42;
      });
      expect(val).toBe(42);
      expect(states).toEqual(['running:0', 'running:50', 'completed:100']);

      await expect(
        tasks.runTask('system-guard', 'Tarefa Erro', async () => {
          throw new Error('Falha simulada');
        })
      ).rejects.toThrow('Falha simulada');

      const recent = tasks.listTasks();
      expect(recent.some((t) => t.status === 'failed')).toBe(true);
    } finally {
      db.close();
    }
  });

  it('TaskManager marks canceled tasks as status canceled instead of failed', async () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(dir);
    const bus = new CoreEventBus();
    const tasks = new TaskManager(db, bus);
    const emitted: string[] = [];
    bus.on('task:updated', (t) => emitted.push(`${t.title}:${t.status}`));

    try {
      const cancelErr = Object.assign(new Error('Captura cancelada pelo utilizador.'), {
        name: 'MediaCaptureCanceledError',
        code: 'MEDIA_CAPTURE_CANCELED',
      });
      await expect(
        tasks.runTask('media-capture', 'Cancel Test 1', async () => {
          throw cancelErr;
        })
      ).rejects.toThrow('Captura cancelada pelo utilizador.');

      const abortErr = Object.assign(new Error('Aborted'), { name: 'AbortError' });
      await expect(
        tasks.runTask('media-capture', 'Cancel Test 2', async () => {
          throw abortErr;
        })
      ).rejects.toThrow('Aborted');

      expect(emitted).toContain('Cancel Test 1:canceled');
      expect(emitted).toContain('Cancel Test 2:canceled');
      expect(emitted).not.toContain('Cancel Test 1:failed');
      const recent = tasks.listTasks();
      expect(recent.filter((t) => t.status === 'canceled')).toHaveLength(2);
    } finally {
      db.close();
    }
  });

  it('ModuleRegistry enforces optional module activation and capability permissions', () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(dir);
    const registry = new ModuleRegistry(db);
    try {
      expect(() => registry.assertPermission('system-guard', 'fs:shred')).not.toThrow();
      expect(() => registry.assertPermission('system-guard', 'os:elevated')).toThrow(/não tem permissão/);
      expect(() => registry.assertPermission('voice-studio', 'sidecar:spawn')).toThrow(/desativado/);

      // Desativar módulo opcional bloqueia execução até ser reativado
      db.saveSettings({ enabledModules: { 'voice-studio': false } });
      expect(() => registry.assertPermission('voice-studio', 'sidecar:spawn')).toThrow(/desativado/);

      db.saveSettings({ enabledModules: { 'voice-studio': true } });
      expect(() => registry.assertPermission('voice-studio', 'sidecar:spawn')).not.toThrow();
    } finally {
      db.close();
    }
  });

  it('SecretsVault encrypts and persists secrets without plaintext storage', () => {
    const dir = makeTempDir();
    const vault = new SecretsVault(dir);
    vault.setSecret('GEMINI_API_KEY', 'sk-test-secret-123');
    expect(vault.getSecret('GEMINI_API_KEY')).toBe('sk-test-secret-123');

    const rawFile = fs.readFileSync(path.join(dir, 'secrets.vault.json'), 'utf8');
    expect(rawFile).not.toContain('sk-test-secret-123');

    const reloaded = new SecretsVault(dir);
    expect(reloaded.getSecret('GEMINI_API_KEY')).toBe('sk-test-secret-123');

    const qKey = reloaded.getOrCreateQuarantineKey();
    expect(qKey).toHaveLength(32);
  });

  it('SecretsVault refuses plaintext fallback and preserves the quarantine key separately', () => {
    const dir = makeTempDir();
    safeStorageControl.available = false;
    const vault = new SecretsVault(dir);

    expect(() => vault.setSecret('GEMINI_API_KEY', 'sk-test-secret-123')).toThrow(/armazenamento seguro/i);
    expect(vault.getSecret('GEMINI_API_KEY')).toBeNull();

    const firstKey = vault.getOrCreateQuarantineKey();
    const reloaded = new SecretsVault(dir);
    expect(reloaded.getOrCreateQuarantineKey()).toEqual(firstKey);
    expect(reloaded.listConfiguredKeys()).toEqual([]);
    expect(fs.existsSync(path.join(dir, 'secrets.vault.json'))).toBe(false);
  });

  it('SecretsVault migrates legacy base64 secrets when OS encryption is available', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'secrets.vault.json'),
      JSON.stringify({
        encrypted: false,
        secrets: { GEMINI_API_KEY: Buffer.from('legacy-secret').toString('base64') },
      }),
      'utf8'
    );

    const vault = new SecretsVault(dir);
    const persisted = JSON.parse(fs.readFileSync(path.join(dir, 'secrets.vault.json'), 'utf8')) as {
      encrypted: boolean;
    };
    expect(vault.getSecret('GEMINI_API_KEY')).toBe('legacy-secret');
    expect(persisted.encrypted).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'secrets.vault.json'), 'utf8')).not.toContain('legacy-secret');
  });

  it('SecretsVault preserves a legacy quarantine key without loading plaintext API secrets', () => {
    const dir = makeTempDir();
    const legacyQuarantineKey = 'ab'.repeat(32);
    fs.writeFileSync(
      path.join(dir, 'secrets.vault.json'),
      JSON.stringify({
        encrypted: false,
        secrets: {
          GEMINI_API_KEY: Buffer.from('legacy-api-secret').toString('base64'),
          __quarantine_aes_key: Buffer.from(legacyQuarantineKey).toString('base64'),
        },
      }),
      'utf8'
    );
    safeStorageControl.available = false;

    const vault = new SecretsVault(dir);
    expect(vault.getSecret('GEMINI_API_KEY')).toBeNull();
    expect(vault.getOrCreateQuarantineKey().toString('hex')).toBe(legacyQuarantineKey);
    expect(vault.listConfiguredKeys()).toEqual([]);
  });

  it('LinuxPlatformAdapter & WindowsPlatformAdapter produce valid OS-specific targets and block unsafe removals', async () => {
    const linux = new LinuxPlatformAdapter();
    expect(linux.getBrowserCacheTargets().length).toBeGreaterThan(0);
    expect(linux.getBinaryAssetConfig('cloudflared').url).toContain('cloudflared-linux');
    expect((await linux.removeAutostartEntry('bad', '/etc/passwd')).success).toBe(false);

    const win = new WindowsPlatformAdapter();
    expect(win.getBrowserCacheTargets().length).toBeGreaterThan(0);
    expect(win.getBinaryAssetConfig('cloudflared').binaryName).toBe('cloudflared.exe');
    expect((await win.removeAutostartEntry('evil;calc', 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run')).success).toBe(false);
    expect((await win.removeAutostartEntry('Legit', 'HKLM:\\Invalid')).success).toBe(false);
  });

  it('checkAppUpdates compara versões SemVer contra manifesto HTTP JSON offline', async () => {
    expect(isNewerVersion('0.2.0', '0.1.0')).toBe(true);
    expect(isNewerVersion('0.1.0-beta.5', '0.1.0-beta.4')).toBe(true);
    expect(isNewerVersion('0.1.0-mvp.1', '0.1.0-mvp')).toBe(true);
    expect(isNewerVersion('0.1.0', '0.1.0-mvp.10')).toBe(true);
    expect(isNewerVersion('0.1.0-beta.1', '0.1.0-mvp')).toBe(false);
    expect(isNewerVersion('0.1.0', '0.1.0')).toBe(false);
    expect(isNewerVersion('0.0.9', '0.1.0')).toBe(false);
    expect(isNewerVersion('not-a-version', '0.1.0')).toBe(false);

    const payloadBytes = Buffer.from('ASTRIANS-NEXUS-UPDATE-MOCK-BINARY', 'utf8');
    const cryptoMod = await import('node:crypto');
    const payloadSha = cryptoMod.createHash('sha256').update(payloadBytes).digest('hex');

    let mockTag = '0.2.0-beta.10';
    let addrPort = 0;
    const srv = http.createServer((req, res) => {
      if (req.url === '/download.exe' || req.url === '/download.AppImage') {
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(payloadBytes.length),
        });
        res.end(payloadBytes);
        return;
      }
      if (req.url === '/manifest.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            version: '0.1.0-mvp.2',
            tag_name: 'v0.1.0-beta',
            html_url: 'https://releases.local/nexus/v0.1.0-beta',
            assets: [
              {
                name:
                  process.platform === 'win32'
                    ? 'AStrians-Nexus-Setup-0.1.0-mvp.2.exe'
                    : 'AStrians-Nexus-0.1.0-mvp.2-x86_64.AppImage',
                size: payloadBytes.length,
                sha256: payloadSha,
                browser_download_url: `http://127.0.0.1:${addrPort}${process.platform === 'win32' ? '/download.exe' : '/download.AppImage'}`,
              },
            ],
          })
        );
        return;
      }
      if (req.url === '/release/latest') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            tag_name: 'v0.1.0-beta',
            html_url: 'https://releases.local/nexus/v0.1.0-beta',
            assets: [
              {
                name: 'update-manifest.json',
                browser_download_url: `http://127.0.0.1:${addrPort}/manifest.json`,
              },
            ],
          })
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          tag_name: mockTag,
          html_url: 'https://releases.local/nexus/v0.2.0',
          assets: [
            {
              name: process.platform === 'win32' ? 'AStrians-Nexus-Setup-0.2.0.exe' : 'AStrians-Nexus-0.2.0-x86_64.AppImage',
              platform: process.platform === 'win32' ? 'win32' : 'linux',
              size: payloadBytes.length,
              sha256: payloadSha,
              browser_download_url: `http://127.0.0.1:${addrPort}${process.platform === 'win32' ? '/download.exe' : '/download.AppImage'}`,
            },
          ],
        })
      );
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    addrPort = (srv.address() as { port: number }).port;
    const feedUrl = `http://127.0.0.1:${addrPort}/latest.json`;

    try {
      const avail = await checkAppUpdates({ feedUrl, currentVersion: '0.1.0', allowDevCheck: true });
      expect(avail.status).toBe('update-available');
      expect(avail.updateAvailable).toBe(true);
      expect(avail.latestVersion).toBe('0.2.0-beta.10');
      expect(avail.downloadUrl).toContain(`127.0.0.1:${addrPort}`);

      const releaseCheck = await checkAppUpdates({
        feedUrl: `http://127.0.0.1:${addrPort}/release/latest`,
        currentVersion: '0.1.0-mvp.1',
        allowDevCheck: true,
      });
      expect(releaseCheck.latestVersion).toBe('0.1.0-mvp.2');
      expect(releaseCheck.sha256).toBe(payloadSha);

      const releaseDownload = await downloadAndApplyUpdate({
        feedUrl: `http://127.0.0.1:${addrPort}/release/latest`,
        currentVersion: '0.1.0-mvp.1',
        allowDevCheck: true,
        downloadDir: makeTempDir(),
        applyUpdate: false,
      });
      expect(releaseDownload.ok).toBe(true);

      const dlDir = makeTempDir();
      const progEvents: number[] = [];
      const downloaded = await downloadAndApplyUpdate({
        feedUrl,
        currentVersion: '0.1.0',
        allowDevCheck: true,
        downloadDir: dlDir,
        applyUpdate: false,
        onProgress: (pct) => progEvents.push(pct),
      });
      expect(downloaded.ok).toBe(true);
      expect(fs.existsSync(downloaded.filePath)).toBe(true);
      expect(progEvents.at(-1)).toBe(100);

      mockTag = 'v0.1.0';
      const upToDate = await checkAppUpdates({ feedUrl, currentVersion: '0.1.0', allowDevCheck: true });
      expect(upToDate.status).toBe('up-to-date');
      expect(upToDate.updateAvailable).toBe(false);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it('resolveEffectiveProjectsRoot deteta subpasta ARQUIVO quando legados estão arquivados', () => {
    const root = makeTempDir();
    const archived = path.join(root, 'ARQUIVO');
    fs.mkdirSync(path.join(archived, 'reaproject'), { recursive: true });
    expect(resolveEffectiveProjectsRoot(root)).toBe(archived);
    fs.mkdirSync(path.join(root, 'clonador_voz'), { recursive: true });
    expect(resolveEffectiveProjectsRoot(root)).toBe(root);
  });

  it('installerIpc identifica SO e copia árvore removendo installer.mode e renomeando executável', () => {
    expect(detectOsLabel('win32', '10.0.22631').osLabel).toBe('Windows 11');
    expect(detectOsLabel('win32', '10.0.19045').osLabel).toBe('Windows 10');

    const src = makeTempDir();
    const dest = path.join(makeTempDir(), 'AStrians Nexus');
    fs.mkdirSync(path.join(src, 'resources'), { recursive: true });
    fs.writeFileSync(path.join(src, 'Instalar AStrians Nexus.exe'), 'MZ-MOCK', 'utf8');
    fs.writeFileSync(path.join(src, 'resources', 'app.asar'), 'ASAR', 'utf8');
    fs.writeFileSync(path.join(src, 'resources', 'installer.mode'), '1', 'utf8');

    const info = inspectInstallerSystem(src);
    expect(info.sourceDir).toBe(src);
    expect(info.arch).toBe(process.arch);

    const progressEvents: number[] = [];
    const copied = copyInstallTree(src, dest, (pct) => progressEvents.push(pct));
    expect(copied.copiedFiles).toBe(2);
    expect(fs.existsSync(path.join(dest, 'AStrians Nexus.exe'))).toBe(true);
    expect(fs.existsSync(path.join(dest, 'Instalar AStrians Nexus.exe'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'resources', 'installer.mode'))).toBe(false);
    expect(progressEvents.at(-1)).toBe(80);
  });
});
