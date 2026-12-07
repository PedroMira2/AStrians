import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  findDuplicateFiles,
  getDiskSmartReport,
  getToolkitHealthReport,
  hashFilesInWorker,
  inspectUrlSafety,
  listActiveProcesses,
  RealtimeShieldManager,
  runDirectoryScan,
  scanAntiTrackTargets,
  scanSystemOrphans,
} from '../src/index.js';

describe('@nexus/security-engines — Canivete Suíço & Escudos', () => {
  it('recolhe processos ativos, saúde do sistema e discos sem erros', async () => {
    const [procs, disks, health] = await Promise.all([
      listActiveProcesses(),
      getDiskSmartReport(),
      getToolkitHealthReport(),
    ]);

    expect(Array.isArray(procs)).toBe(true);
    expect(Array.isArray(disks)).toBe(true);
    expect(health.totalMemGb).toBeGreaterThan(0);
    expect(health.cpuPercent).toBeGreaterThanOrEqual(0);
    expect(health.ramUsedPercent).toBeGreaterThanOrEqual(0);
    expect(health.ramUsedPercent).toBeLessThanOrEqual(100);
  });

  it('deteta alvos de anti-rastreio e órfãos no perfil atual', () => {
    const antiTrack = scanAntiTrackTargets();
    expect(antiTrack.length).toBeGreaterThan(0);
    expect(antiTrack.every((item) => Boolean(item.id && item.browser && item.path))).toBe(true);

    const orphans = scanSystemOrphans();
    expect(Array.isArray(orphans)).toBe(true);
  });

  it('classifica URLs suspeitas (IP direto, Punycode e HTTP) como risco elevado ou médio', async () => {
    const ipRes = await inspectUrlSafety('http://127.0.0.1:9999/phish');
    expect(ipRes.safe).toBe(false);
    expect(ipRes.risk).toBe('Alto');
    expect(ipRes.reasons.some((r) => r.includes('IP direto'))).toBe(true);

    const punyRes = await inspectUrlSafety('https://xn--pypal-4ve.com/login');
    expect(punyRes.safe).toBe(false);
    expect(punyRes.risk).toBe('Alto');
    expect(punyRes.reasons.some((r) => r.includes('Punycode'))).toBe(true);
  });

  it('gere o estado dos escudos em tempo real e atualização de definições', () => {
    const shields = new RealtimeShieldManager(() => {});
    const initial = shields.getStatus();
    expect(initial.fileShield).toBe(true);
    expect(initial.webShield).toBe(true);
    expect(initial.behaviorShield).toBe(true);

    shields.configure({ fileShield: false, behaviorShield: false });
    expect(shields.getStatus().fileShield).toBe(false);
    expect(shields.getStatus().behaviorShield).toBe(false);

    shields.toggleShield('webShield', false);
    expect(shields.getStatus().webShield).toBe(false);

    const updated = shields.updateSignatures();
    expect(updated.signaturesCount).toBeGreaterThan(0);
    expect(updated.signaturesVersion).toContain('2026.12.03+');
    expect(os.homedir().length).toBeGreaterThan(0);
  });

  it('executa hash SHA-256, deduplicação e análise antivírus em Worker Thread acima dos limiares', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-worker-sec-'));
    try {
      const payloadSame = Buffer.alloc(4096, 0x55);
      const payloadOther = Buffer.alloc(4096, 0x66);
      const dupPaths: string[] = [];
      for (let i = 0; i < 4; i += 1) {
        const p = path.join(tmpDir, `dup_${i}.bin`);
        fs.writeFileSync(p, i < 2 ? payloadSame : payloadOther);
        dupPaths.push(p);
      }

      const hashes = await hashFilesInWorker(dupPaths, 'full');
      expect(Object.keys(hashes)).toHaveLength(4);
      expect(hashes[dupPaths[0]!]).toBe(hashes[dupPaths[1]!]);
      expect(hashes[dupPaths[0]!]).not.toBe(hashes[dupPaths[2]!]);

      const groups = await findDuplicateFiles(tmpDir, 1024);
      expect(groups).toHaveLength(2);

      // Cria 28 ficheiros para acionar lotes scanFilesBatchInWorker (>= 25)
      for (let i = 0; i < 23; i += 1) {
        fs.writeFileSync(path.join(tmpDir, `clean_${i}.txt`), `conteudo seguro ${i}\n`, 'utf8');
      }
      fs.writeFileSync(
        path.join(tmpDir, 'eicar_worker.txt'),
        'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
        'utf8'
      );

      const scanSummary = await runDirectoryScan([tmpDir]);
      expect(scanSummary.scannedFiles).toBe(28);
      expect(scanSummary.threats.map((t) => t.fileName)).toContain('eicar_worker.txt');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
