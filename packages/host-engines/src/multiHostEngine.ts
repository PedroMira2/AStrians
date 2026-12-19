import crypto from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import type { HostedHealthCheckResult, HostedProject, PlatformAdapter, WafMetrics } from '@nexus/contracts';
import type { NexusDatabase } from '@nexus/database';
import { AnalyticsAndWaf } from './analyticsAndWaf.js';
import { readEnvPairs } from './envManager.js';
import { analyzeProjectFolder } from './projectAnalyzer.js';

interface RunningInstance {
  server: http.Server;
  backendProc: ChildProcess | null;
}

export class MultiHostEngine {
  private readonly running = new Map<string, RunningInstance>();
  private readonly analytics = new AnalyticsAndWaf();

  constructor(
    private readonly db: NexusDatabase,
    private readonly adapter: PlatformAdapter,
    private readonly onLog: (entry: { projectId?: string; category: string; message: string }) => void
  ) {}

  public listProjects(): HostedProject[] {
    return this.db.listHostedProjects().map((p) => ({
      ...p,
      status: this.running.has(p.id) ? 'running' : 'idle',
      publicUrl: null,
    }));
  }

  public addProject(folderPath: string): HostedProject {
    const analysis = analyzeProjectFolder(folderPath);
    const existing = this.db.listHostedProjects();
    const maxPort = existing.reduce((m, p) => Math.max(m, p.port), 4100);
    const maxBackend = existing.reduce((m, p) => Math.max(m, p.backendPort), 5100);

    const record: Omit<HostedProject, 'status' | 'publicUrl'> = {
      ...analysis,
      id: `proj_${crypto.randomUUID().slice(0, 8)}`,
      port: maxPort + 1,
      backendPort: maxBackend + 1,
      createdAt: new Date().toISOString(),
    };
    this.db.upsertHostedProject(record);
    return { ...record, status: 'idle', publicUrl: null };
  }

  public async removeProject(id: string): Promise<void> {
    await this.stopProject(id);
    this.db.deleteHostedProject(id);
  }

  public async startProject(id: string): Promise<{ success: boolean; url?: string; error?: string }> {
    const project = this.db.listHostedProjects().find((p) => p.id === id);
    if (!project) return { success: false, error: 'Projeto não encontrado.' };

    if (this.running.has(id)) {
      await this.stopProject(id);
    }

    try {
      let backendProc: ChildProcess | null = null;
      if (project.hasBackend && project.backendEntry) {
        const envPairs = readEnvPairs(project.projectPath);
        const projectEnv: Record<string, string> = {};
        for (const pair of envPairs) {
          if (pair.key) projectEnv[pair.key] = pair.value;
        }
        if (envPairs.length > 0) {
          this.onLog({
            projectId: id,
            category: 'backend',
            message: `${envPairs.length} variável(is) .env carregada(s) para o backend.`,
          });
        }
        this.onLog({ projectId: id, category: 'backend', message: `A iniciar backend na porta ${project.backendPort}...` });
        backendProc = spawn(process.execPath, [project.backendEntry], {
          cwd: project.projectPath,
          env: {
            ...process.env,
            ...projectEnv,
            ELECTRON_RUN_AS_NODE: '1',
            PORT: String(project.backendPort),
            NODE_ENV: projectEnv.NODE_ENV || 'production',
          },
          detached: process.platform !== 'win32',
          windowsHide: true,
        });
        backendProc.on('error', (err) =>
          this.onLog({ projectId: id, category: 'error', message: `Falha no processo backend: ${err.message}` })
        );
        backendProc.stdout?.on('data', (d) => this.onLog({ projectId: id, category: 'backend', message: d.toString() }));
        backendProc.stderr?.on('data', (d) => this.onLog({ projectId: id, category: 'backend', message: d.toString() }));
      }

      const app = express();
      app.use(cors());
      app.use(this.analytics.middleware());

      if (project.hasBackend) {
        app.use(
          '/api',
          createProxyMiddleware({
            target: `http://127.0.0.1:${project.backendPort}`,
            changeOrigin: true,
          })
        );
      }

      const distDir = path.join(project.projectPath, 'dist');
      const staticDir = fs.existsSync(distDir) ? distDir : project.projectPath;
      app.use(express.static(staticDir));

      const server = await new Promise<http.Server>((resolve, reject) => {
        const srv = app.listen(project.port, '127.0.0.1', () => resolve(srv));
        srv.on('error', reject);
      });

      this.running.set(id, { server, backendProc });
      const url = `http://127.0.0.1:${project.port}`;
      this.onLog({ projectId: id, category: 'system', message: `Projeto '${project.name}' ativo em ${url}` });
      return { success: true, url };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  public async stopProject(id: string): Promise<void> {
    const inst = this.running.get(id);
    if (!inst) return;
    this.running.delete(id);

    await new Promise<void>((resolve) => {
      inst.server.close(() => resolve());
      inst.server.closeAllConnections?.();
    });

    if (inst.backendProc?.pid) {
      await this.adapter.killProcessTree(inst.backendProc.pid);
    }
    this.onLog({ projectId: id, category: 'system', message: 'Servidor parado.' });
  }

  public async stopAll(): Promise<void> {
    for (const id of Array.from(this.running.keys())) {
      await this.stopProject(id);
    }
  }

  public getMetrics(): WafMetrics {
    return this.analytics.getMetrics();
  }

  public async checkProjectHealth(
    id: string
  ): Promise<{ ok: boolean; statusCode?: number; latencyMs?: number; error?: string }> {
    const inst = this.running.get(id);
    const project = this.db.listHostedProjects().find((p) => p.id === id);
    if (!inst || !project) {
      return { ok: false, error: 'Projeto não está em execução.' };
    }
    if (inst.backendProc && inst.backendProc.exitCode !== null) {
      return {
        ok: false,
        error: `Processo backend terminou inesperadamente (código ${inst.backendProc.exitCode}).`,
      };
    }

    const started = Date.now();
    try {
      const resp = await fetch(`http://127.0.0.1:${project.port}/`, {
        method: 'GET',
        signal: AbortSignal.timeout(3000),
      });
      const latencyMs = Date.now() - started;
      return {
        ok: resp.status < 500,
        statusCode: resp.status,
        latencyMs,
        error: resp.status >= 500 ? `HTTP ${resp.status}` : undefined,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async checkAllRunningHealth(options?: {
    autoRestart?: boolean;
    onAlert?: (ev: HostedHealthCheckResult) => Promise<void> | void;
  }): Promise<HostedHealthCheckResult[]> {
    const autoRestart = Boolean(options?.autoRestart);
    const activeIds = Array.from(this.running.keys());
    const projectsMap = new Map(this.db.listHostedProjects().map((p) => [p.id, p]));
    const results: HostedHealthCheckResult[] = [];

    for (const id of activeIds) {
      const proj = projectsMap.get(id);
      const check = await this.checkProjectHealth(id);
      let restarted: boolean | undefined;

      if (!check.ok && autoRestart) {
        const restartRes = await this.startProject(id);
        restarted = restartRes.success;
      }

      const result: HostedHealthCheckResult = {
        projectId: id,
        name: proj?.name,
        port: proj?.port,
        ok: check.ok,
        statusCode: check.statusCode,
        latencyMs: check.latencyMs,
        restarted,
        error: check.error,
      };
      results.push(result);

      if (!check.ok) {
        this.onLog({
          projectId: id,
          category: 'healthcheck',
          message: `Falha de saúde (${check.error ?? 'offline'})${restarted ? ' — auto-restart efetuado com sucesso' : ''}.`,
        });
        await options?.onAlert?.(result);
      }
    }

    return results;
  }

  public async buildProject(id: string): Promise<{ success: boolean; durationMs: number; output: string; error?: string }> {
    const started = Date.now();
    const project = this.db.listHostedProjects().find((p) => p.id === id);
    if (!project) {
      return { success: false, durationMs: 0, output: '', error: 'Projeto não encontrado.' };
    }
    if (!project.buildCommand) {
      return { success: false, durationMs: 0, output: '', error: 'Este projeto não tem script de build configurado.' };
    }

    this.onLog({ projectId: id, category: 'build', message: `A executar '${project.buildCommand}' em ${project.name}...` });
    const spawnCmd = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'npm';
    const spawnArgs = process.platform === 'win32' ? ['/d', '/s', '/c', 'npm.cmd', 'run', 'build'] : ['run', 'build'];

    return new Promise((resolve) => {
      const child = spawn(spawnCmd, spawnArgs, {
        cwd: project.projectPath,
        env: { ...process.env, NODE_ENV: 'production' },
        windowsHide: true,
        shell: false,
      });
      let out = '';
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          child.kill('SIGTERM');
          resolve({ success: false, durationMs: Date.now() - started, output: out, error: 'Timeout de build (120s).' });
        }
      }, 120_000);

      child.stdout?.on('data', (chunk) => {
        const txt = chunk.toString();
        out += txt;
        this.onLog({ projectId: id, category: 'build', message: txt.trim() });
      });
      child.stderr?.on('data', (chunk) => {
        const txt = chunk.toString();
        out += txt;
        this.onLog({ projectId: id, category: 'build', message: txt.trim() });
      });
      child.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ success: false, durationMs: Date.now() - started, output: out, error: err.message });
      });
      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const ok = code === 0;
        this.onLog({
          projectId: id,
          category: 'build',
          message: ok ? `Build de '${project.name}' concluído.` : `Build terminou com código ${code}.`,
        });
        resolve({
          success: ok,
          durationMs: Date.now() - started,
          output: out.slice(-4000),
          error: ok ? undefined : `npm run build saiu com código ${code}`,
        });
      });
    });
  }
}
