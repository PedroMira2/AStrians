import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  NexusDatabase,
  inspectLegacySources,
  runLegacyMigration,
} from '@nexus/database';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-db-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('@nexus/database', () => {
  it('initializes settings and merges partial updates safely', () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(dir);
    try {
      const initial = db.getSettings();
      expect(initial.theme).toBe(DEFAULT_APP_SETTINGS.theme);
      expect(initial.enabledModules['system-guard']).toBe(true);
      expect(initial.enabledModules['cloud-host']).toBe(true);
      expect(initial.enabledModules['voice-studio']).toBe(false);
      expect(initial.hasCompletedOnboarding).toBe(false);

      const updated = db.saveSettings({
        theme: 'dark',
        enabledModules: { 'voice-studio': true },
      });
      expect(updated.theme).toBe('dark');
      expect(updated.enabledModules['voice-studio']).toBe(true);
      expect(updated.enabledModules['cloud-host']).toBe(true);
    } finally {
      db.close();
    }
  });

  it('persists audit logs, hosted projects, quarantine items, backups and tasks', () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(dir);
    try {
      const log = db.addAuditLog({
        moduleId: 'system-guard',
        action: 'Scan',
        severity: 'info',
        details: 'Teste concluído',
      });
      expect(log.id).toBeGreaterThan(0);
      expect(db.listAuditLogs(10)).toHaveLength(1);

      db.upsertHostedProject({
        id: 'p1',
        name: 'Site Demo',
        projectPath: path.join(dir, 'site'),
        type: 'static',
        typeName: 'Estático',
        port: 4101,
        backendPort: 5101,
        buildRequired: false,
        buildCommand: null,
        hasBackend: false,
        backendEntry: null,
        packageScripts: {},
        createdAt: new Date().toISOString(),
      });
      expect(db.listHostedProjects()).toHaveLength(1);

      db.insertQuarantineItem({
        id: 'q1',
        fileName: 'evil.exe',
        originalPath: '/tmp/evil.exe',
        vaultFileName: 'q1.vault',
        threatName: 'Test:Threat',
        severity: 'Alta',
        description: 'Teste',
        sha256: 'abc',
        fileSize: 100,
        quarantinedAt: new Date().toISOString(),
      });
      expect(db.listQuarantineItems()).toHaveLength(1);

      db.upsertTask({
        id: 't1',
        moduleId: 'cloud-host',
        title: 'Backup',
        status: 'completed',
        progress: 100,
        message: 'OK',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      expect(db.listRecentTasks()).toHaveLength(1);

      db.deleteQuarantineItem('q1');
      db.deleteHostedProject('p1');
      db.clearAuditLogs();
      expect(db.listQuarantineItems()).toHaveLength(0);
      expect(db.listHostedProjects()).toHaveLength(0);
      expect(db.listAuditLogs()).toHaveLength(0);
    } finally {
      db.close();
    }
  });

  it('previews and runs non-destructive legacy migration', () => {
    const dir = makeTempDir();
    const legacyRoot = path.join(dir, 'Projetos');
    fs.mkdirSync(path.join(legacyRoot, 'AStriansBase'), { recursive: true });
    fs.mkdirSync(path.join(legacyRoot, 'MeuCCleaner'), { recursive: true });

    const projectsJson = path.join(legacyRoot, 'AStriansBase', 'astrians-projects.json');
    fs.writeFileSync(
      projectsJson,
      JSON.stringify([
        {
          id: 'legacy_1',
          name: 'Meu Site',
          path: '/tmp/meu-site',
          type: 'vite-react',
          typeName: 'Vite SPA',
          port: 4000,
          backendPort: 5000,
          buildRequired: true,
        },
      ]),
      'utf8'
    );

    const historyJson = path.join(legacyRoot, 'MeuCCleaner', 'security-history.json');
    fs.writeFileSync(
      historyJson,
      JSON.stringify([{ action: 'Limpeza', details: '20 MB removidos' }]),
      'utf8'
    );

    const preview = inspectLegacySources(legacyRoot);
    const astriansSource = preview.sources.find((s) => s.id === 'astrians-projects');
    expect(astriansSource?.exists).toBe(true);
    expect(astriansSource?.itemCount).toBe(1);

    const db = new NexusDatabase(path.join(dir, 'db'));
    try {
      const result = runLegacyMigration(db, legacyRoot, {
        astriansProjects: projectsJson,
        securityHistory: historyJson,
      });
      expect(result.success).toBe(true);
      expect(result.importedProjects).toBe(1);
      expect(result.importedAuditLogs).toBe(1);
      // Garante que ficheiros originais não foram removidos
      expect(fs.existsSync(projectsJson)).toBe(true);
      expect(fs.existsSync(historyJson)).toBe(true);
    } finally {
      db.close();
    }
  });
});
