import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ReStudioService } from '@nexus/re-core';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-re-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('@nexus/re-core', () => {
  it('reports unavailable gracefully when reaproject is missing or unbuilt', async () => {
    const dir = makeTempDir();
    const svc = new ReStudioService({ projectsRootDir: dir });
    const status = svc.isAvailable();
    expect(status.available).toBe(false);

    const res = await svc.runCommand('doctor');
    expect(res.ok).toBe(false);
    expect(res.stderr).toContain('não encontrado');
  });

  it('rejects disallowed commands and missing target paths', async () => {
    const dir = makeTempDir();
    const reaDir = path.join(dir, 'reaproject');
    fs.mkdirSync(path.join(reaDir, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(reaDir, 'dist', 'cli-runtime'), { recursive: true });
    fs.writeFileSync(path.join(reaDir, 'scripts', 'rea.mjs'), 'console.log(JSON.stringify({ ok: true }));');
    fs.writeFileSync(path.join(reaDir, 'dist', 'cli-runtime', 'cli.js'), '');

    const svc = new ReStudioService({ projectsRootDir: dir });
    expect(svc.isAvailable().available).toBe(true);

    await expect(svc.runCommand('inspect-artifact')).rejects.toThrow(/requer um caminho/);
    const doctorRes = await svc.runCommand('doctor');
    expect(doctorRes.ok).toBe(true);
    expect(doctorRes.parsedJson).toEqual({ ok: true });
  });
});
