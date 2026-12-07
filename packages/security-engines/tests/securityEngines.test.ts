import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PlatformAdapter } from '@nexus/contracts';
import { NexusDatabase } from '@nexus/database';
import {
  QuarantineVault,
  analyzeCleanTargets,
  cleanSelectedTargets,
  findDuplicateFiles,
  inspectLocalNetwork,
  runDirectoryScan,
  scanSingleFile,
  shredFile,
} from '@nexus/security-engines';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-sec-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('@nexus/security-engines', () => {
  it('regression: distinguishes files with identical size and 4KB header via full SHA-256', async () => {
    const dir = makeTempDir();
    const sharedPrefix = Buffer.alloc(4096, 0x41);
    const tailA = Buffer.alloc(60 * 1024, 0x42);
    const tailB = Buffer.alloc(60 * 1024, 0x43);

    const fileA = path.join(dir, 'a.bin');
    const fileAcopy = path.join(dir, 'a_copy.bin');
    const fileB = path.join(dir, 'b.bin');

    fs.writeFileSync(fileA, Buffer.concat([sharedPrefix, tailA]));
    fs.writeFileSync(fileAcopy, Buffer.concat([sharedPrefix, tailA]));
    fs.writeFileSync(fileB, Buffer.concat([sharedPrefix, tailB]));

    const groups = await findDuplicateFiles(dir, 1024);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.files.sort()).toEqual([fileA, fileAcopy].sort());
    expect(groups[0]?.files).not.toContain(fileB);
  });

  it('regression: does NOT flag 0-byte empty files as malware', async () => {
    const dir = makeTempDir();
    const emptyFile = path.join(dir, 'empty.txt');
    fs.writeFileSync(emptyFile, '');

    const res = scanSingleFile(emptyFile);
    expect(res?.isInfected).toBe(false);

    const eicar = path.join(dir, 'eicar.txt');
    fs.writeFileSync(
      eicar,
      'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
    );

    const doubleExt = path.join(dir, 'fatura.pdf.exe');
    fs.writeFileSync(doubleExt, 'MZ');

    const summary = await runDirectoryScan([dir]);
    expect(summary.threats).toHaveLength(2);
    expect(summary.threats.map((t) => t.fileName).sort()).toEqual(['eicar.txt', 'fatura.pdf.exe']);
  });

  it('encrypts quarantine files with AES-256-GCM, detects tampering, restores and deletes', () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(path.join(dir, 'db'));
    const aesKey = crypto.randomBytes(32);
    const vault = new QuarantineVault(dir, db, () => aesKey);

    try {
      const target = path.join(dir, 'suspicious.txt');
      fs.writeFileSync(target, 'conteudo-sensivel-teste');

      const qRes = vault.quarantineFile(target, { name: 'Test:Malware', severity: 'Alta' });
      expect(qRes.success).toBe(true);
      expect(fs.existsSync(target)).toBe(false);

      const items = vault.listItems();
      expect(items).toHaveLength(1);
      const vaultFile = path.join(dir, 'quarantine', items[0]!.vaultFileName);
      const encryptedBytes = fs.readFileSync(vaultFile);
      expect(encryptedBytes.subarray(0, 4).toString()).toBe('NXV1');
      expect(encryptedBytes.toString()).not.toContain('conteudo-sensivel-teste');

      // Restaura intacto
      const rRes = vault.restoreFile(items[0]!.id);
      expect(rRes.success).toBe(true);
      expect(fs.readFileSync(target, 'utf8')).toBe('conteudo-sensivel-teste');

      // Re-isola e testa deteção de adulteração AES-GCM
      const qRes2 = vault.quarantineFile(target, { name: 'Test:Tamper' });
      expect(qRes2.success).toBe(true);
      const vaultFile2 = path.join(dir, 'quarantine', qRes2.item!.vaultFileName);
      const buf = fs.readFileSync(vaultFile2);
      buf[buf.length - 1] = buf[buf.length - 1]! ^ 0xff;
      fs.writeFileSync(vaultFile2, buf);

      const tamperedRestore = vault.restoreFile(qRes2.item!.id);
      expect(tamperedRestore.success).toBe(false);

      const delRes = vault.deletePermanently(qRes2.item!.id);
      expect(delRes.success).toBe(true);
      expect(vault.listItems()).toHaveLength(0);
    } finally {
      db.close();
    }
  });

  it('shreds file using DoD 5220.22-M 3-pass overwrite and removes it', () => {
    const dir = makeTempDir();
    const secretFile = path.join(dir, 'secret.doc');
    fs.writeFileSync(secretFile, 'dados-confidenciais-123456');

    const passes: number[] = [];
    const res = shredFile(secretFile, (p) => passes.push(p.pass));
    expect(res.success).toBe(true);
    expect(fs.existsSync(secretFile)).toBe(false);
    expect(passes).toContain(1);
    expect(passes).toContain(2);
    expect(passes).toContain(3);

    const missingRes = shredFile(secretFile);
    expect(missingRes.success).toBe(false);
  });

  it('analyzes and cleans targets using PlatformAdapter and inspects local network', async () => {
    const dir = makeTempDir();
    const cacheDir = path.join(dir, 'cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, 'tmp1.dat'), Buffer.alloc(2048, 1));

    const mockAdapter: PlatformAdapter = {
      platform: 'linux',
      getBrowserCacheTargets: () => [{ id: 'test_cache', name: 'Cache Teste', path: cacheDir, category: 'Navegadores' }],
      getSystemJunkTargets: () => [],
      getDefaultGateway: async () => '127.0.0.1',
      getActiveProcesses: async () => [],
      getAutostartEntries: async () => [],
      removeAutostartEntry: async () => ({ success: true }),
      emptyTrash: async () => ({ success: true }),
      killProcessTree: async () => {},
      getBinaryAssetConfig: () => ({ url: '', binaryName: '', archiveType: 'none' }),
    };

    const analyzed = analyzeCleanTargets(mockAdapter);
    expect(analyzed[0]?.sizeBytes).toBe(2048);
    expect(analyzed[0]?.fileCount).toBe(1);

    const cleaned = cleanSelectedTargets(mockAdapter, ['test_cache']);
    expect(cleaned.success).toBe(true);
    expect(cleaned.cleanedFiles).toBe(1);
    expect(cleaned.cleanedBytes).toBe(2048);

    const netRes = await inspectLocalNetwork(mockAdapter);
    expect(netRes.success).toBe(true);
    expect(netRes.gateway).toBe('127.0.0.1');
  });
});
