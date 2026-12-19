import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import type { PlatformAdapter } from '@nexus/contracts';
import { NexusDatabase } from '@nexus/database';
import {
  AnalyticsAndWaf,
  BackupManager,
  MultiHostEngine,
  analyzeProjectFolder,
  readEnvPairs,
  writeEnvPairs,
} from '@nexus/host-engines';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-host-test-'));
  tempDirs.push(dir);
  return dir;
}

const dummyAdapter: PlatformAdapter = {
  platform: 'linux',
  getBrowserCacheTargets: () => [],
  getSystemJunkTargets: () => [],
  getDefaultGateway: async () => '127.0.0.1',
  getActiveProcesses: async () => [],
  getAutostartEntries: async () => [],
  removeAutostartEntry: async () => ({ success: true }),
  emptyTrash: async () => ({ success: true }),
  killProcessTree: async (pid: number) => {
  try {
    process.kill(pid);
  } catch {
    // El proceso ya terminó
  }
},
  getBinaryAssetConfig: () => ({ url: '', binaryName: '', archiveType: 'none' }),
};


afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
  }
});

describe('@nexus/host-engines', () => {
  it('analyzes static, vite-react, and fullstack project structures', () => {
    const dir = makeTempDir();
    const staticDir = path.join(dir, 'static');
    fs.mkdirSync(staticDir);
    fs.writeFileSync(path.join(staticDir, 'index.html'), '<h1>Static</h1>');
    expect(analyzeProjectFolder(staticDir).type).toBe('static');

    const fullstackDir = path.join(dir, 'fullstack');
    fs.mkdirSync(fullstackDir);
    fs.writeFileSync(
      path.join(fullstackDir, 'package.json'),
      JSON.stringify({
        name: 'demo-full',
        scripts: { build: 'vite build' },
        dependencies: { vite: '^6.0.0', express: '^4.21.0' },
      })
    );
    fs.writeFileSync(path.join(fullstackDir, 'server.js'), 'console.log("hi");');
    const fullInfo = analyzeProjectFolder(fullstackDir);
    expect(fullInfo.type).toBe('fullstack');
    expect(fullInfo.hasBackend).toBe(true);
    expect(fullInfo.buildRequired).toBe(true);
  });

  it('reads and writes sanitized .env pairs', () => {
    const dir = makeTempDir();
    writeEnvPairs(dir, [
      { key: 'PORT', value: '4000\nINJECTED=1' },
      { key: 'INVALID KEY!', value: 'ignored' },
      { key: 'API_MODE', value: 'local' },
    ]);
    const pairs = readEnvPairs(dir);
    expect(pairs).toEqual([
      { key: 'PORT', value: '4000INJECTED=1' },
      { key: 'API_MODE', value: 'local' },
    ]);
  });

  it('enforces WAF headers, rate limiting (429), and collects metrics', async () => {
    const waf = new AnalyticsAndWaf();
    const app = express();
    app.use(waf.middleware());
    app.get('/ping', (_req, res) => res.json({ ok: true }));

    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const first = await fetch(`http://127.0.0.1:${port}/ping`);
      expect(first.status).toBe(200);
      expect(first.headers.get('x-content-type-options')).toBe('nosniff');
      expect(first.headers.get('x-frame-options')).toBe('SAMEORIGIN');

      // Exceder o limite de 120 req/min
      let got429 = false;
      for (let i = 0; i < 125; i++) {
        const r = await fetch(`http://127.0.0.1:${port}/ping`);
        if (r.status === 429) {
          got429 = true;
          break;
        }
      }
      expect(got429).toBe(true);
      expect(waf.getMetrics().totalRequests).toBeGreaterThan(100);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it('starts, serves static content over HTTP, and stops a hosted project', async () => {
    const dir = makeTempDir();
    const siteDir = path.join(dir, 'site');
    fs.mkdirSync(siteDir);
    fs.writeFileSync(path.join(siteDir, 'index.html'), '<html><body>Nexus Host OK</body></html>');

    const db = new NexusDatabase(path.join(dir, 'db'));
    const engine = new MultiHostEngine(db, dummyAdapter, () => {});
    try {
      const project = engine.addProject(siteDir);
      const startRes = await engine.startProject(project.id);
      expect(startRes.success).toBe(true);
      expect(startRes.url).toBeDefined();

      const resp = await fetch(startRes.url!);
      expect(resp.status).toBe(200);
      expect(await resp.text()).toContain('Nexus Host OK');

      await engine.stopProject(project.id);
      expect(engine.listProjects()[0]?.status).toBe('idle');
    } finally {
      await engine.stopAll();
      db.close();
    }
  });

  it('injects .env variables into spawned backend while keeping allocated PORT', async () => {
    const dir = makeTempDir();
    const apiDir = path.join(dir, 'api-site');
    fs.mkdirSync(apiDir);
    fs.writeFileSync(
      path.join(apiDir, 'package.json'),
      JSON.stringify({ name: 'api-site', dependencies: { express: '^4.21.0' } })
    );
    fs.writeFileSync(
      path.join(apiDir, 'server.js'),
      [
        "const http = require('node:http');",
        "const srv = http.createServer((_req, res) => {",
        "  res.writeHead(200, { 'Content-Type': 'application/json' });",
        "  res.end(JSON.stringify({ custom: process.env.NEXUS_CUSTOM_VAR || '', port: process.env.PORT || '' }));",
        '});',
        "srv.listen(Number(process.env.PORT), '127.0.0.1');",
      ].join('\n')
    );
    writeEnvPairs(apiDir, [
      { key: 'NEXUS_CUSTOM_VAR', value: 'hello-from-env' },
      { key: 'PORT', value: '9999' },
    ]);

    const db = new NexusDatabase(path.join(dir, 'db'));
    const engine = new MultiHostEngine(db, dummyAdapter, () => {});
    try {
      const project = engine.addProject(apiDir);
      const startRes = await engine.startProject(project.id);
      expect(startRes.success).toBe(true);

      let body: { custom: string; port: string } | null = null;
      for (let attempt = 0; attempt < 20; attempt++) {
        try {
          const r = await fetch(`${startRes.url}/api/info`);
          if (r.ok) {
            body = (await r.json()) as { custom: string; port: string };
            break;
          }
        } catch {
          // Backend child may still be starting
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(body).toEqual({
        custom: 'hello-from-env',
        port: String(project.backendPort),
      });
    } finally {
      await engine.stopAll();
      db.close();
    }
  });

  it('creates and deletes tar.gz backups excluding node_modules', async () => {
    const dir = makeTempDir();
    const projDir = path.join(dir, 'proj');
    fs.mkdirSync(path.join(projDir, 'node_modules', 'pkg'), { recursive: true });
    fs.writeFileSync(path.join(projDir, 'index.js'), 'console.log(1);');
    fs.writeFileSync(path.join(projDir, 'node_modules', 'pkg', 'big.js'), 'x'.repeat(10000));
    if (process.platform !== 'win32') {
      fs.linkSync(path.join(projDir, 'index.js'), path.join(projDir, 'index-hardlink.js'));
      fs.symlinkSync('index.js', path.join(projDir, 'index-symlink.js'));
    }

    const db = new NexusDatabase(path.join(dir, 'db'));
    const bm = new BackupManager(path.join(dir, 'userdata'), db);
    try {
      const entry = await bm.createBackup(projDir, 'proj');
      expect(fs.existsSync(entry.filePath)).toBe(true);
      expect(bm.listBackups()).toHaveLength(1);
      const verified = await bm.verifyBackup(entry.id);
      expect(verified.success).toBe(true);
      expect(verified.entryCount).toBeGreaterThan(0);
      const restoreParent = path.join(dir, 'restored-projects');
      fs.mkdirSync(restoreParent);
      const restored = await bm.restoreBackup(entry.id, restoreParent);
      expect(fs.readFileSync(path.join(restored.restorePath, 'index.js'), 'utf8')).toBe('console.log(1);');
      expect(fs.existsSync(path.join(restored.restorePath, 'node_modules'))).toBe(false);
      if (process.platform !== 'win32') {
        expect(fs.readFileSync(path.join(restored.restorePath, 'index-hardlink.js'), 'utf8')).toBe('console.log(1);');
        expect(fs.readFileSync(path.join(restored.restorePath, 'index-symlink.js'), 'utf8')).toBe('console.log(1);');
      }
      bm.deleteBackup(entry.id);
      expect(bm.listBackups()).toHaveLength(0);
    } finally {
      db.close();
    }
  });

  it.skipIf(process.platform === 'win32')('rejects backup links that escape the project before restore', async () => {
    const dir = makeTempDir();
    const projectDir = path.join(dir, 'linked-project');
    fs.mkdirSync(projectDir);
    fs.symlinkSync('../../outside-project', path.join(projectDir, 'escape'));

    const db = new NexusDatabase(path.join(dir, 'db'));
    const bm = new BackupManager(path.join(dir, 'userdata'), db);
    try {
      const entry = await bm.createBackup(projectDir, 'linked-project');
      await expect(bm.verifyBackup(entry.id)).rejects.toThrow(/sai da pasta do projeto/);
    } finally {
      db.close();
    }
  });
});
