import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DevToolStatus, HostTemplateId, PocketBaseStatus, TunnelInfo } from '@nexus/contracts';
import { resolveBinaryPath } from './binaryManager.js';
import type { EnvPair } from './envManager.js';

const execFileAsync = promisify(execFile);

export interface EnvPresetTemplate {
  id: string;
  label: string;
  pairs: EnvPair[];
}

export const ENV_PRESET_TEMPLATES: EnvPresetTemplate[] = [
  {
    id: 'node-api',
    label: 'API Node / Express',
    pairs: [
      { key: 'PORT', value: '3000' },
      { key: 'NODE_ENV', value: 'production' },
      { key: 'CORS_ORIGIN', value: '*' },
    ],
  },
  {
    id: 'vite-pocketbase',
    label: 'Vite + PocketBase Local',
    pairs: [
      { key: 'VITE_POCKETBASE_URL', value: 'http://127.0.0.1:8090' },
      { key: 'VITE_APP_NAME', value: 'AStrians App' },
    ],
  },
  {
    id: 'ai-service',
    label: 'Serviço IA + Discord Webhook',
    pairs: [
      { key: 'AI_PROVIDER', value: 'auto' },
      { key: 'DISCORD_WEBHOOK_URL', value: '' },
    ],
  },
];

async function checkBinary(cmd: string, args: string[]): Promise<{ ok: boolean; version?: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { timeout: 3000, windowsHide: true });
    const raw = (stdout || stderr).trim().split(/\r?\n/)[0] ?? '';
    return { ok: true, version: raw.slice(0, 64) };
  } catch {
    return { ok: false };
  }
}

export async function diagnoseDevEnvironment(userDataDir = ''): Promise<DevToolStatus[]> {
  const [resolvedCf, resolvedPb] = await Promise.all([
    resolveBinaryPath('cloudflared', userDataDir),
    resolveBinaryPath('pocketbase', userDataDir),
  ]);

  const checks: Array<{ id: string; name: string; cmd: string; args: string[]; hint: string }> = [
    { id: 'node', name: 'Node.js', cmd: 'node', args: ['-v'], hint: 'Runtime JS principal (>= 22.12)' },
    { id: 'npm', name: 'npm', cmd: 'npm', args: ['-v'], hint: 'Gestor de pacotes Node' },
    { id: 'git', name: 'Git', cmd: 'git', args: ['--version'], hint: 'Controlo de versões e clones' },
    { id: 'python', name: 'Python 3', cmd: process.platform === 'win32' ? 'python' : 'python3', args: ['--version'], hint: 'Necessário para sidecar de Voz IA' },
    { id: 'cloudflared', name: 'Cloudflare Tunnel (cloudflared)', cmd: resolvedCf || 'cloudflared', args: ['--version'], hint: 'Partilha pública HTTPS temporária de projetos locais' },
    { id: 'ffmpeg', name: 'FFmpeg', cmd: 'ffmpeg', args: ['-version'], hint: 'Conversão e fusão de media no CAPFACE' },
    { id: 'docker', name: 'Docker CLI', cmd: 'docker', args: ['--version'], hint: 'Contentores e stacks locais' },
    { id: 'pocketbase', name: 'PocketBase', cmd: resolvedPb || 'pocketbase', args: ['--version'], hint: 'Base de dados e Auth local' },
  ];

  const results = await Promise.all(
    checks.map(async (c) => {
      const res = await checkBinary(c.cmd, c.args);
      return {
        id: c.id,
        name: c.name,
        available: res.ok,
        version: res.version,
        hint: c.hint,
      };
    })
  );
  return results;
}

export function scaffoldProjectTemplate(targetParentDir: string, templateId: HostTemplateId, rawName: string): string {
  const safeName = rawName.trim().replace(/[^a-zA-Z0-9_-]/g, '-') || 'meu-projeto-nexus';
  const dir = path.join(targetParentDir, safeName);
  fs.mkdirSync(dir, { recursive: true });

  if (templateId === 'static-landing') {
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      `<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeName}</title><style>body{font-family:system-ui,sans-serif;max-width:720px;margin:4rem auto;padding:1.5rem;background:#0b0b0d;color:#f4f4f2}</style></head><body><h1>${safeName}</h1><p>Site estático criado pelo AStrians Nexus Cloud Host.</p></body></html>`,
      'utf8'
    );
  } else if (templateId === 'node-express-api') {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: safeName, version: '1.0.0', main: 'server.js', scripts: { start: 'node server.js' } }, null, 2),
      'utf8'
    );
    fs.writeFileSync(
      path.join(dir, 'server.js'),
      `const http = require('node:http');\nconst port = process.env.PORT || 3000;\nhttp.createServer((req, res) => {\n  res.writeHead(200, { 'Content-Type': 'application/json' });\n  res.end(JSON.stringify({ ok: true, service: '${safeName}', path: req.url, ts: new Date().toISOString() }));\n}).listen(port, '127.0.0.1', () => console.log('API ready on ' + port));\n`,
      'utf8'
    );
  } else {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: safeName, version: '1.0.0', scripts: { dev: 'vite', build: 'vite build' } }, null, 2),
      'utf8'
    );
    fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'dist', 'index.html'),
      `<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>${safeName}</title></head><body><h1>${safeName} (Starter)</h1><p>Alojado no AStrians Nexus.</p></body></html>`,
      'utf8'
    );
  }

  return dir;
}

export class CloudflareTunnelManager {
  private proc: ChildProcess | null = null;
  private activeProjectId: string | undefined;
  private activePort: number | undefined;
  private publicUrl: string | null = null;
  private lastMessage = 'Nenhum túnel ativo.';

  constructor(private readonly userDataDir = '') {}

  public async getStatus(): Promise<TunnelInfo> {
    const binPath = await resolveBinaryPath('cloudflared', this.userDataDir);
    const check = binPath ? await checkBinary(binPath, ['--version']) : { ok: false };
    return {
      active: this.proc !== null,
      projectId: this.activeProjectId,
      port: this.activePort,
      publicUrl: this.publicUrl,
      provider: 'cloudflared',
      available: check.ok,
      message: check.ok ? this.lastMessage : 'Binário cloudflared não instalado (use Instalar abaixo ou adicione ao PATH).',
    };
  }

  public async startTunnel(projectId: string, port: number): Promise<TunnelInfo> {
    this.stopTunnel();
    const binPath = await resolveBinaryPath('cloudflared', this.userDataDir);
    if (!binPath) {
      return this.getStatus();
    }

    this.activeProjectId = projectId;
    this.activePort = port;
    this.publicUrl = null;
    this.lastMessage = `A abrir túnel para 127.0.0.1:${port}...`;

    return new Promise((resolve) => {
      const child = spawn(binPath, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], {
        windowsHide: true,
      });
      this.proc = child;
      let resolved = false;
      const finish = () => {
        if (resolved) return;
        resolved = true;
        void this.getStatus().then(resolve);
      };

      const onOutput = (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        const m = text.match(/https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/);
        if (m?.[0]) {
          this.publicUrl = m[0];
          this.lastMessage = `Túnel público ativo: ${m[0]}`;
          finish();
        }
      };

      child.stdout?.on('data', onOutput);
      child.stderr?.on('data', onOutput);
      child.on('exit', () => {
        this.proc = null;
        if (!this.publicUrl) this.lastMessage = 'Túnel cloudflared terminado.';
        finish();
      });
      setTimeout(finish, 5000);
    });
  }

  public stopTunnel(): void {
    if (this.proc) {
      this.proc.kill('SIGTERM');
      this.proc = null;
    }
    this.activeProjectId = undefined;
    this.activePort = undefined;
    this.publicUrl = null;
    this.lastMessage = 'Túnel desligado.';
  }
}

export class PocketBaseManager {
  private proc: ChildProcess | null = null;
  private port = 8090;

  constructor(private readonly dataDir: string) {}

  public async getStatus(): Promise<PocketBaseStatus> {
    const binPath = await resolveBinaryPath('pocketbase', this.dataDir);
    const check = binPath ? await checkBinary(binPath, ['--version']) : { ok: false };
    return {
      available: check.ok,
      running: this.proc !== null,
      port: this.port,
      binaryPath: binPath ?? undefined,
      url: this.proc ? `http://127.0.0.1:${this.port}/_/` : undefined,
      message: check.ok
        ? this.proc
          ? `PocketBase ativo em http://127.0.0.1:${this.port}/_/`
          : 'PocketBase disponível e pronto a iniciar.'
        : 'Binário pocketbase não encontrado (use Instalar abaixo ou adicione ao PATH).',
    };
  }

  public async start(): Promise<PocketBaseStatus> {
    if (this.proc) return this.getStatus();
    const binPath = await resolveBinaryPath('pocketbase', this.dataDir);
    if (!binPath) return this.getStatus();

    const pbData = path.join(this.dataDir, 'pb_data');
    fs.mkdirSync(pbData, { recursive: true });
    this.proc = spawn(binPath, ['serve', `--http=127.0.0.1:${this.port}`, `--dir=${pbData}`], {
      windowsHide: true,
    });
    this.proc.on('exit', () => {
      this.proc = null;
    });
    return this.getStatus();
  }

  public async stop(): Promise<PocketBaseStatus> {
    if (this.proc) {
      this.proc.kill('SIGTERM');
      this.proc = null;
    }
    return this.getStatus();
  }
}
