import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NexusDatabase } from '@nexus/database';

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(`ENC:${s}`, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8').replace(/^ENC:/, ''),
  },
}));

import { CoreScheduler } from '../electron/kernel/scheduler.js';
import { SecretsVault } from '../electron/kernel/secretsVault.js';
import { VoiceSidecarManager } from '../electron/sidecars/voiceSidecar.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-sched-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('CoreScheduler', () => {
  it('registers, toggles, and runs scheduled jobs with SQLite status persistence', async () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(dir);
    const scheduler = new CoreScheduler(db);
    const runner = vi.fn().mockResolvedValue(undefined);

    try {
      scheduler.registerJob(
        { id: 'job1', moduleId: 'system-guard', name: 'Job Teste', intervalMinutes: 60, enabled: false },
        runner
      );
      expect(scheduler.listJobs()).toHaveLength(1);

      const execRes = await scheduler.runJobNow('job1');
      expect(execRes.ok).toBe(true);
      expect(runner).toHaveBeenCalledTimes(1);

      const stored = scheduler.listJobs()[0];
      expect(stored?.lastStatus).toBe('ok');
      expect(stored?.lastRunAt).not.toBeNull();

      scheduler.setJobEnabled('job1', true);
      expect(scheduler.listJobs()[0]?.enabled).toBe(true);

      const updated = scheduler.updateJobConfig('job1', { intervalMinutes: 15, enabled: false });
      expect(updated?.intervalMinutes).toBe(15);
      expect(updated?.enabled).toBe(false);

      const counts = db.getUnifiedReportsCounts();
      expect(counts.scheduledJobsCount).toBe(1);
    } finally {
      scheduler.stopAll();
      db.close();
    }
  });

  it('VoiceSidecarManager reports environment status and validates transcribe inputs', async () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(dir);
    const vault = new SecretsVault(dir);
    const mgr = new VoiceSidecarManager(dir, process.cwd(), db, vault);
    try {
      const env = await mgr.getEnvironmentStatus();
      expect(typeof env.pythonAvailable).toBe('boolean');
      expect(env.venvReady).toBe(false);
      expect(mgr.getVenvPythonPath()).toContain('voice_venv');
      expect(fs.existsSync(env.sidecarScriptPath)).toBe(true);
      expect(fs.existsSync(env.requirementsPath)).toBe(true);

      const emptyRes = await mgr.transcribeAudio({});
      expect(emptyRes.ok).toBe(false);
      expect(emptyRes.error).toMatch(/audioBase64|filePath/i);
    } finally {
      mgr.stop();
      db.close();
    }
  });
});
