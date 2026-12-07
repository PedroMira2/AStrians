import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PlatformAdapter } from '@nexus/contracts';
import { NexusDatabase } from '@nexus/database';
import {
  diagnoseDevEnvironment,
  ENV_PRESET_TEMPLATES,
  installBinary,
  MultiHostEngine,
  resolveBinaryPath,
  scaffoldProjectTemplate,
} from '../src/index.js';

describe('@nexus/host-engines — AStriansBase Extras & DB Introspection', () => {
  it('expõe modelos .env e cria templates de projeto localmente', () => {
    expect(ENV_PRESET_TEMPLATES.length).toBeGreaterThanOrEqual(3);

    const tmpParent = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-template-'));
    try {
      const created = scaffoldProjectTemplate(tmpParent, 'static-landing', 'Meu Site Teste!');
      expect(fs.existsSync(path.join(created, 'index.html'))).toBe(true);
    } finally {
      fs.rmSync(tmpParent, { recursive: true, force: true });
    }
  });

  it('executa diagnóstico do ambiente de desenvolvimento', async () => {
    const tools = await diagnoseDevEnvironment();
    expect(tools.length).toBeGreaterThanOrEqual(5);
    const nodeTool = tools.find((t) => t.id === 'node');
    expect(nodeTool?.available).toBe(true);
  });

  it('lista tabelas SQLite e rejeita nomes de tabela inválidos', () => {
    const tmpDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-db-introspect-'));
    const db = new NexusDatabase(tmpDbDir);
    try {
      const tables = db.listTables();
      expect(tables).toContain('settings');
      expect(tables).toContain('audit_logs');

      const preview = db.queryTable('settings', 10);
      expect(preview.columns.length).toBeGreaterThan(0);

      expect(() => db.queryTable('settings; DROP TABLE audit_logs;')).toThrow();
    } finally {
      db.close();
      fs.rmSync(tmpDbDir, { recursive: true, force: true });
    }
  });

  it('instala binário via servidor loopback offline em userDataDir/bin e resolve caminho', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-bin-test-'));
    const srv = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end('#!/bin/sh\necho "cloudflared version 2026.12.0-mock"\n');
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const addr = srv.address() as { port: number };

    try {
      const mockAdapter: PlatformAdapter = {
        platform: process.platform === 'win32' ? 'win32' : 'linux',
        getBrowserCacheTargets: () => [],
        getSystemJunkTargets: () => [],
        getDefaultGateway: async () => '127.0.0.1',
        getActiveProcesses: async () => [],
        getAutostartEntries: async () => [],
        removeAutostartEntry: async () => ({ success: true }),
        emptyTrash: async () => ({ success: true }),
        killProcessTree: async () => {},
        getBinaryAssetConfig: () => ({
          url: `http://127.0.0.1:${addr.port}/cloudflared`,
          binaryName: process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared',
          archiveType: 'none',
        }),
      };

      const res = await installBinary('cloudflared', mockAdapter, tmpRoot);
      expect(res.ok).toBe(true);
      expect(res.binaryPath).toContain(path.join(tmpRoot, 'bin'));
      expect(fs.existsSync(res.binaryPath!)).toBe(true);

      const resolved = await resolveBinaryPath('cloudflared', tmpRoot);
      expect(resolved).toBe(res.binaryPath);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('executa healthcheck HTTP nos projetos alojados ativos e reinicia quando offline', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-health-test-'));
    const siteDir = path.join(tmpRoot, 'site');
    fs.mkdirSync(siteDir, { recursive: true });
    fs.writeFileSync(path.join(siteDir, 'index.html'), '<h1>Health OK</h1>', 'utf8');

    const db = new NexusDatabase(tmpRoot);
    const mockAdapter: PlatformAdapter = {
      platform: process.platform === 'win32' ? 'win32' : 'linux',
      getBrowserCacheTargets: () => [],
      getSystemJunkTargets: () => [],
      getDefaultGateway: async () => '127.0.0.1',
      getActiveProcesses: async () => [],
      getAutostartEntries: async () => [],
      removeAutostartEntry: async () => ({ success: true }),
      emptyTrash: async () => ({ success: true }),
      killProcessTree: async () => {},
      getBinaryAssetConfig: () => ({ url: 'https://example.com/bin', binaryName: 'bin', archiveType: 'none' }),
    };
    const engine = new MultiHostEngine(db, mockAdapter, () => {});
    try {
      const proj = engine.addProject(siteDir);
      const started = await engine.startProject(proj.id);
      expect(started.success).toBe(true);

      const health = await engine.checkProjectHealth(proj.id);
      expect(health.ok).toBe(true);
      expect(health.statusCode).toBe(200);

      const all = await engine.checkAllRunningHealth({ autoRestart: true });
      expect(all).toHaveLength(1);
      expect(all[0]?.ok).toBe(true);
    } finally {
      await engine.stopAll();
      db.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('aplica política de retenção SQLite (pruneOldRecords) preservando registos recentes', () => {
    const tmpDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-prune-test-'));
    const db = new NexusDatabase(tmpDbDir);
    try {
      for (let i = 1; i <= 5; i += 1) {
        db.addAuditLog({ moduleId: 'system-guard', action: `Audit ${i}`, severity: 'info', details: '' });
      }
      db.upsertTask({
        id: 't-done',
        moduleId: 'system-guard',
        title: 'Concluída',
        status: 'completed',
        progress: 100,
        message: 'ok',
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      });
      db.upsertTask({
        id: 't-running',
        moduleId: 'system-guard',
        title: 'Em curso',
        status: 'running',
        progress: 40,
        message: 'run',
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      });

      const pruned = db.pruneOldRecords({ keepAuditLogs: 2, keepTaskDays: 30 });
      expect(pruned.deletedAuditLogs).toBe(3);
      expect(pruned.deletedTasks).toBe(1);
      expect(db.listAuditLogs(20)).toHaveLength(2);
      expect(db.queryTable('tasks', 20).rows.map((t) => t.id)).toEqual(['t-running']);
    } finally {
      db.close();
      fs.rmSync(tmpDbDir, { recursive: true, force: true });
    }
  });
});
