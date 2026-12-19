import crypto from 'node:crypto';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { VoiceEngine, VoiceGenerationRecord } from '@nexus/contracts';
import type { NexusDatabase } from '@nexus/database';
import type { SecretsVault } from '../kernel/secretsVault.js';

const execFileAsync = promisify(execFile);

export interface VoiceSynthesizeInput {
  engine: VoiceEngine;
  voiceName: string;
  text: string;
  samplePath: string;
  refText?: string;
}

function resolveVoiceSidecarScript(projectsRootDir: string, appRootDir?: string): string {
  const packagedResources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates = [
    packagedResources ? path.join(packagedResources, 'voice-python', 'server.py') : '',
    appRootDir ? path.resolve(appRootDir, '..', '..', 'sidecars', 'voice-python', 'server.py') : '',
    appRootDir ? path.resolve(appRootDir, 'sidecars', 'voice-python', 'server.py') : '',
    path.join(path.resolve(projectsRootDir), 'sidecars', 'voice-python', 'server.py'),
    path.join(path.resolve(projectsRootDir), 'AStrians', 'sidecars', 'voice-python', 'server.py'),
    path.join(path.resolve(projectsRootDir), 'AStriansNexus', 'sidecars', 'voice-python', 'server.py'),
    path.resolve(process.cwd(), 'sidecars', 'voice-python', 'server.py'),
    path.resolve(process.cwd(), '..', '..', 'sidecars', 'voice-python', 'server.py'),
  ].filter(Boolean);

  return candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0]!;
}

/**
 * Gestor do Sidecar Python de Voz IA:
 * - Autentica pedidos loopback com token efémero por sessão (X-Nexus-Token).
 * - Injeta segredos do SecretsVault apenas na memória do processo filho.
 */
export class VoiceSidecarManager {
  private proc: ChildProcess | null = null;
  private port: number | null = null;
  private sessionToken: string | null = null;
  private readonly outputDir: string;
  private readonly tempDir: string;
  private readonly venvDir: string;
  private readonly requirementsPath: string;
  private readonly sidecarScript: string;
  private legacyEnginesDir: string;

  constructor(
    userDataDir: string,
    projectsRootDir: string,
    private readonly db: NexusDatabase,
    private readonly vault: SecretsVault,
    appRootDir?: string
  ) {
    this.outputDir = path.join(userDataDir, 'voice_outputs');
    this.tempDir = path.join(userDataDir, 'voice_temp');
    this.venvDir = path.join(userDataDir, 'voice_venv');
    fs.mkdirSync(this.outputDir, { recursive: true });
    fs.mkdirSync(this.tempDir, { recursive: true });

    this.sidecarScript = resolveVoiceSidecarScript(projectsRootDir, appRootDir);
    this.requirementsPath = path.join(path.dirname(this.sidecarScript), 'requirements.txt');
    this.legacyEnginesDir = path.join(projectsRootDir, 'clonador_voz');
  }

  public setProjectsRootDir(projectsRootDir: string): void {
    const nextDir = path.join(path.resolve(projectsRootDir), 'clonador_voz');
    if (nextDir !== this.legacyEnginesDir) {
      this.legacyEnginesDir = nextDir;
      this.stop();
    }
  }

  public getOutputDir(): string {
    return this.outputDir;
  }

  public getVenvPythonPath(): string {
    return process.platform === 'win32'
      ? path.join(this.venvDir, 'Scripts', 'python.exe')
      : path.join(this.venvDir, 'bin', 'python');
  }

  private async resolveSystemPython(): Promise<string | null> {
    const candidates = process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python'];
    for (const cmd of candidates) {
      try {
        await execFileAsync(cmd, ['--version'], { timeout: 3000, windowsHide: true });
        return cmd;
      } catch {
        // try next
      }
    }
    return null;
  }

  private async resolvePythonBinary(): Promise<string | null> {
    const venvPy = this.getVenvPythonPath();
    if (fs.existsSync(venvPy)) return venvPy;
    return this.resolveSystemPython();
  }

  public async getEnvironmentStatus(): Promise<{
    pythonAvailable: boolean;
    venvReady: boolean;
    venvPythonPath?: string;
    sidecarScriptPath: string;
    requirementsPath: string;
  }> {
    const sysPy = await this.resolveSystemPython();
    const venvPy = this.getVenvPythonPath();
    const venvReady = fs.existsSync(venvPy);
    return {
      pythonAvailable: Boolean(sysPy) || venvReady,
      venvReady,
      venvPythonPath: venvReady ? venvPy : undefined,
      sidecarScriptPath: this.sidecarScript,
      requirementsPath: this.requirementsPath,
    };
  }

  public async setupVirtualEnv(
    onProgress?: (msg: string) => void
  ): Promise<{ ok: boolean; pythonPath?: string; error?: string }> {
    const sysPy = await this.resolveSystemPython();
    if (!sysPy) {
      return { ok: false, error: 'Python 3 não encontrado no PATH do sistema.' };
    }
    try {
      const venvPy = this.getVenvPythonPath();
      if (!fs.existsSync(venvPy)) {
        onProgress?.('A criar ambiente virtual Python isolado (venv)...');
        await execFileAsync(sysPy, ['-m', 'venv', this.venvDir], {
          timeout: 60_000,
          windowsHide: true,
        });
      }
      if (!fs.existsSync(venvPy)) {
        return { ok: false, error: `Executável Python da venv não encontrado em ${venvPy}` };
      }
      if (fs.existsSync(this.requirementsPath)) {
        onProgress?.('A instalar dependências de requirements.txt na venv...');
        await execFileAsync(
          venvPy,
          ['-m', 'pip', 'install', '--no-input', '--disable-pip-version-check', '-r', this.requirementsPath],
          { timeout: 300_000, windowsHide: true }
        );
      }
      this.stop();
      onProgress?.('Ambiente virtual Python pronto.');
      return { ok: true, pythonPath: venvPy };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async transcribeAudio(input: {
    audioBase64?: string;
    filePath?: string;
    mimeType?: string;
    language?: string;
  }): Promise<{ ok: boolean; text?: string; engine?: string; error?: string }> {
    if (!input.audioBase64 && !input.filePath) {
      return { ok: false, error: 'Forneça audioBase64 ou filePath para transcrição.' };
    }
    try {
      const { port, token } = await this.ensureStarted();
      const resp = await fetch(`http://127.0.0.1:${port}/api/transcribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Nexus-Token': token,
        },
        body: JSON.stringify({
          audioBase64: input.audioBase64,
          filePath: input.filePath,
          mimeType: input.mimeType ?? 'audio/webm',
          language: input.language ?? 'pt',
        }),
        signal: AbortSignal.timeout(60_000),
      });
      const data = (await resp.json()) as { ok: boolean; text?: string; engine?: string; error?: string };
      return data;
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async ensureStarted(): Promise<{ port: number; token: string }> {
    if (this.proc && this.port && this.sessionToken) {
      return { port: this.port, token: this.sessionToken };
    }

    if (!fs.existsSync(this.sidecarScript)) {
      throw new Error(`Script do sidecar não encontrado: ${this.sidecarScript}`);
    }

    const pythonBin = await this.resolvePythonBinary();
    if (!pythonBin) {
      throw new Error('Python 3 não encontrado no PATH do sistema.');
    }

    const token = crypto.randomBytes(24).toString('hex');
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NEXUS_VOICE_TOKEN: token,
      PYTHONUNBUFFERED: '1',
    };
    const elevenKey = this.vault.getSecret('ELEVENLABS_API_KEY');
    const hfToken = this.vault.getSecret('HF_TOKEN');
    if (elevenKey) env.ELEVENLABS_API_KEY = elevenKey;
    if (hfToken) env.HF_TOKEN = hfToken;

    const child = spawn(
      pythonBin,
      [
        this.sidecarScript,
        '--port',
        '0',
        '--output-dir',
        this.outputDir,
        '--temp-dir',
        this.tempDir,
        '--engines-dir',
        this.legacyEnginesDir,
      ],
      { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
    );

    this.proc = child;
    this.sessionToken = token;

    const boundPort = await new Promise<number>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timeout ao iniciar sidecar Python de Voz.')), 10_000);
      let stderrBuf = '';

      child.stdout?.on('data', (chunk) => {
        const text = chunk.toString();
        const m = text.match(/NEXUS_VOICE_READY port=(\d+)/);
        if (m?.[1]) {
          clearTimeout(timeout);
          resolve(Number(m[1]));
        }
      });

      child.stderr?.on('data', (chunk) => {
        stderrBuf += chunk.toString();
      });

      child.on('exit', (code) => {
        clearTimeout(timeout);
        this.proc = null;
        this.port = null;
        reject(new Error(`Sidecar Python terminou (código ${code}): ${stderrBuf.trim()}`));
      });
    });

    this.port = boundPort;
    return { port: boundPort, token };
  }

  public async getStatus(): Promise<{
    running: boolean;
    dependencies?: Record<string, boolean>;
    secrets?: Record<string, boolean>;
    error?: string;
  }> {
    try {
      const { port, token } = await this.ensureStarted();
      const resp = await fetch(`http://127.0.0.1:${port}/api/engines`, {
        headers: { 'X-Nexus-Token': token },
        signal: AbortSignal.timeout(4000),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as {
        dependencies: Record<string, boolean>;
        secrets: Record<string, boolean>;
      };
      return { running: true, dependencies: data.dependencies, secrets: data.secrets };
    } catch (err) {
      return { running: false, error: (err as Error).message };
    }
  }

  public async synthesize(
    input: VoiceSynthesizeInput
  ): Promise<{ ok: boolean; record?: VoiceGenerationRecord; error?: string }> {
    try {
      const { port, token } = await this.ensureStarted();
      const resp = await fetch(`http://127.0.0.1:${port}/api/clone`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Nexus-Token': token,
        },
        body: JSON.stringify({
          engine: input.engine,
          voiceName: input.voiceName,
          text: input.text,
          samplePath: input.samplePath,
          refText: input.refText ?? '',
        }),
        signal: AbortSignal.timeout(120_000),
      });

      const payload = (await resp.json()) as {
        ok: boolean;
        fileName?: string;
        filePath?: string;
        sizeBytes?: number;
        error?: string;
      };

      if (!resp.ok || !payload.ok || !payload.fileName || !payload.filePath) {
        return { ok: false, error: payload.error ?? `HTTP ${resp.status}` };
      }

      const record: VoiceGenerationRecord = {
        id: `voice_${crypto.randomUUID().slice(0, 8)}`,
        engine: input.engine,
        voiceName: input.voiceName,
        textPreview: input.text.slice(0, 80),
        fileName: payload.fileName,
        filePath: payload.filePath,
        sizeBytes: payload.sizeBytes ?? 0,
        createdAt: new Date().toISOString(),
      };
      this.db.insertVoiceGeneration(record);
      return { ok: true, record };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  public listGenerations(): VoiceGenerationRecord[] {
    return this.db.listVoiceGenerations(50);
  }

  public readAudioDataUrl(id: string): { ok: boolean; dataUrl?: string; error?: string } {
    const rec = this.db.listVoiceGenerations(200).find((v) => v.id === id);
    if (!rec) return { ok: false, error: 'Áudio não encontrado.' };
    const resolved = path.resolve(rec.filePath);
    if (!fs.existsSync(resolved)) {
      return { ok: false, error: 'Ficheiro de áudio não existe no disco.' };
    }
    const allowedBases = [path.resolve(this.outputDir), path.resolve(this.legacyEnginesDir)];
    if (!allowedBases.some((base) => resolved.startsWith(`${base}${path.sep}`))) {
      return { ok: false, error: 'Caminho de áudio fora dos diretórios autorizados.' };
    }
    const ext = path.extname(resolved).toLowerCase();
    const mime = ext === '.wav' ? 'audio/wav' : ext === '.ogg' ? 'audio/ogg' : 'audio/mpeg';
    const b64 = fs.readFileSync(resolved).toString('base64');
    return { ok: true, dataUrl: `data:${mime};base64,${b64}` };
  }

  public deleteGeneration(id: string): { ok: boolean } {
    const rec = this.db.listVoiceGenerations(200).find((v) => v.id === id);
    if (rec) {
      const resolved = path.resolve(rec.filePath);
      if (resolved.startsWith(`${path.resolve(this.outputDir)}${path.sep}`) && fs.existsSync(resolved)) {
        try {
          fs.unlinkSync(resolved);
        } catch {
          // ignore
        }
      }
      this.db.deleteVoiceGeneration(id);
    }
    return { ok: true };
  }

  public stop(): void {
    if (this.proc) {
      try {
        this.proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.proc = null;
      this.port = null;
      this.sessionToken = null;
    }
  }
}
