import { describe, expect, it } from 'vitest';
import { runClamScanTarget } from '@nexus/security-engines';

describe('@nexus/security-engines externalAvBridge', () => {
  it('interprets clamscan exit code 0 (clean) and exit code 1 (infected) accurately', async () => {
    const cleanExec = (async () => ({ stdout: 'OK', stderr: '' })) as unknown as Parameters<typeof runClamScanTarget>[1];
    const resClean = await runClamScanTarget('/tmp/a.txt', cleanExec);
    expect(resClean).toEqual({ ok: true, infected: false, output: 'OK' });

    const infectedExec = (async () => {
      const err = new Error('infected') as Error & { code: number; stdout: string };
      err.code = 1;
      err.stdout = '/tmp/eicar.txt: Eicar-Signature FOUND';
      throw err;
    }) as unknown as Parameters<typeof runClamScanTarget>[1];

    const resInfected = await runClamScanTarget('/tmp/eicar.txt', infectedExec);
    expect(resInfected.ok).toBe(true);
    expect(resInfected.infected).toBe(true);
    expect(resInfected.output).toContain('FOUND');
  });
});
