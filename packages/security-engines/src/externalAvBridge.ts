import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ExternalAvStatus } from '@nexus/contracts';

const execFileAsync = promisify(execFile);

async function hasBinary(bin: string, arg = '--version'): Promise<boolean> {
  try {
    await execFileAsync(bin, [arg], { timeout: 3000, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

export async function detectExternalSecurityTools(): Promise<ExternalAvStatus> {
  const [clamscanAvailable, yaraAvailable, ffmpegAvailable] = await Promise.all([
    hasBinary('clamscan', '--version'),
    hasBinary('yara', '--version'),
    hasBinary('ffmpeg', '-version'),
  ]);
  return { clamscanAvailable, yaraAvailable, ffmpegAvailable };
}

export async function runClamScanTarget(
  targetPath: string,
  execFn: typeof execFileAsync = execFileAsync
): Promise<{ ok: boolean; infected: boolean; output: string }> {
  try {
    const { stdout } = await execFn('clamscan', ['--no-summary', targetPath], {
      timeout: 60_000,
      windowsHide: true,
    });
    return { ok: true, infected: false, output: stdout.trim() };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message: string };
    // Exit code 1 em clamscan indica deteção de vírus (não erro de execução)
    if (e.code === 1) {
      return { ok: true, infected: true, output: (e.stdout ?? '').trim() };
    }
    return { ok: false, infected: false, output: (e.stderr ?? e.message).trim() };
  }
}
