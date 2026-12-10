import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudSyncService, type EncryptedBundleEnvelope } from '@nexus/cloud-sync';
import { NexusDatabase } from '@nexus/database';

const tempDirs: string[] = [];
const originalFetch = globalThis.fetch;

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-sync-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('@nexus/cloud-sync', () => {
  it('exports AES-256-GCM encrypted bundle, rejects wrong passphrase, and restores to new DB', () => {
    const dir = makeTempDir();
    const db1 = new NexusDatabase(path.join(dir, 'db1'));
    const db2 = new NexusDatabase(path.join(dir, 'db2'));
    const bundlePath = path.join(dir, 'sync.nexus-bundle.json');

    try {
      db1.saveSettings({ theme: 'dark', antiSleep: true });
      db1.upsertHostedProject({
        id: 'proj_sync_1',
        name: 'Projeto Sync',
        projectPath: path.join(dir, 'proj'),
        type: 'static',
        typeName: 'Estático',
        port: 4200,
        backendPort: 5200,
        buildRequired: false,
        buildCommand: null,
        hasBackend: false,
        backendEntry: null,
        packageScripts: {},
        createdAt: new Date().toISOString(),
      });

      const sync1 = new CloudSyncService(db1);
      sync1.exportEncryptedBundle(bundlePath, 'chave-forte-123');
      const raw = fs.readFileSync(bundlePath, 'utf8');
      expect(raw).not.toContain('Projeto Sync');

      const sync2 = new CloudSyncService(db2);
      expect(() => sync2.importEncryptedBundle(bundlePath, 'pass-errada')).toThrow();

      const res = sync2.importEncryptedBundle(bundlePath, 'chave-forte-123');
      expect(res.ok).toBe(true);
      expect(res.importedProjects).toBe(1);
      expect(db2.getSettings().theme).toBe('dark');
      expect(db2.listHostedProjects()[0]?.name).toBe('Projeto Sync');
    } finally {
      db1.close();
      db2.close();
    }
  });

  it('pushes sanitized bundle to PocketBase/Supabase endpoints and records sync status', async () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(dir);
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      const sync = new CloudSyncService(db);
      await expect(
        sync.pushToRemote('pocketbase', 'http://evil.example.com', '', 'frase secreta forte')
      ).rejects.toThrow(/HTTPS/);
      await expect(
        sync.pushToRemote('supabase', 'https://demo.supabase.co', 'pub-key', 'fraca')
      ).rejects.toThrow(/12 caracteres/);

      db.saveSettings({ theme: 'dark' });
      const status = await sync.pushToRemote(
        'supabase',
        'https://demo.supabase.co',
        'pub-key',
        'frase secreta forte'
      );
      expect(status.lastResult).toBe('ok');
      expect(sync.getStatus().provider).toBe('supabase');

      const request = fetchMock.mock.calls[0]?.[1];
      expect(request?.body).toBeTypeOf('string');
      const posted = JSON.parse(String(request?.body)) as { payload: EncryptedBundleEnvelope };
      expect(posted.payload.format).toBe('nexus-sync-v1');
      expect(JSON.stringify(posted.payload)).not.toContain('dark');

      const remoteBundlePath = path.join(dir, 'remote-payload.json');
      fs.writeFileSync(remoteBundlePath, JSON.stringify(posted.payload));
      const restoredDb = new NexusDatabase(path.join(dir, 'restored'));
      try {
        new CloudSyncService(restoredDb).importEncryptedBundle(remoteBundlePath, 'frase secreta forte');
        expect(restoredDb.getSettings().theme).toBe('dark');
      } finally {
        restoredDb.close();
      }
    } finally {
      db.close();
    }
  });
});
