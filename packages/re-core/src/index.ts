import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ReAnalysisResult, ReCommandName } from '@nexus/contracts';

const execFileAsync = promisify(execFile);

const ALLOWED_RE_COMMANDS = new Set<ReCommandName>([
  'doctor',
  'inspect-artifact',
  'analyze-javascript-application',
  'inspect-pe-resources',
]);

export interface ReBridgeOptions {
  projectsRootDir: string;
  nodeExecutable?: string;
}

/**
 * Integração segura com o motor `reaproject` (REA v6.4.0) via execFile (sem shell).
 */
export class ReStudioService {
  private reaRootPath: string;
  private reaScriptPath: string;
  private readonly nodeExecutable: string;

  constructor(options: ReBridgeOptions) {
    this.reaRootPath = path.join(path.resolve(options.projectsRootDir), 'reaproject');
    this.reaScriptPath = path.join(this.reaRootPath, 'scripts', 'rea.mjs');
    this.nodeExecutable = options.nodeExecutable ?? process.execPath;
  }

  public setProjectsRootDir(projectsRootDir: string): void {
    this.reaRootPath = path.join(path.resolve(projectsRootDir), 'reaproject');
    this.reaScriptPath = path.join(this.reaRootPath, 'scripts', 'rea.mjs');
  }

  public isAvailable(): { available: boolean; reaRootPath: string; reason?: string } {
    if (!fs.existsSync(this.reaScriptPath)) {
      return {
        available: false,
        reaRootPath: this.reaRootPath,
        reason: `CLI do REA não encontrado em ${this.reaScriptPath}`,
      };
    }
    const compiledCli = path.join(this.reaRootPath, 'dist', 'cli-runtime', 'cli.js');
    if (!fs.existsSync(compiledCli)) {
      return {
        available: false,
        reaRootPath: this.reaRootPath,
        reason: `Runtime compilado do REA em falta (${compiledCli}). Execute 'npm run build' em reaproject.`,
      };
    }
    return { available: true, reaRootPath: this.reaRootPath };
  }

  public async runCommand(command: ReCommandName, targetPath?: string): Promise<ReAnalysisResult> {
    const startedAt = Date.now();
    if (!ALLOWED_RE_COMMANDS.has(command)) {
      throw new Error(`Comando REA não permitido: ${command}`);
    }

    const status = this.isAvailable();
    if (!status.available) {
      return {
        ok: false,
        command,
        targetPath,
        reaRootPath: this.reaRootPath,
        stdout: '',
        stderr: status.reason ?? 'REA indisponível',
        durationMs: Date.now() - startedAt,
      };
    }

    const args = [this.reaScriptPath, command];
    if (command !== 'doctor') {
      if (!targetPath) {
        throw new Error(`O comando '${command}' requer um caminho alvo.`);
      }
      const resolvedTarget = path.resolve(targetPath);
      if (!fs.existsSync(resolvedTarget)) {
        throw new Error(`Alvo não encontrado: ${resolvedTarget}`);
      }
      args.push(resolvedTarget);
      if (command === 'inspect-pe-resources') {
        args.push('--format', 'json');
      } else {
        args.push('--json');
      }
    } else {
      args.push('--json');
    }

    try {
      const { stdout, stderr } = await execFileAsync(this.nodeExecutable, args, {
        cwd: this.reaRootPath,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        timeout: 45_000,
        maxBuffer: 25 * 1024 * 1024,
        windowsHide: true,
      });

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(stdout);
      } catch {
        // Output textual normal
      }

      return {
        ok: true,
        command,
        targetPath,
        reaRootPath: this.reaRootPath,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        parsedJson,
        durationMs: Date.now() - startedAt,
      };
    } catch (err) {
      const execErr = err as { stdout?: string; stderr?: string; message: string };
      return {
        ok: false,
        command,
        targetPath,
        reaRootPath: this.reaRootPath,
        stdout: (execErr.stdout ?? '').trim(),
        stderr: (execErr.stderr ?? execErr.message).trim(),
        durationMs: Date.now() - startedAt,
      };
    }
  }
}
