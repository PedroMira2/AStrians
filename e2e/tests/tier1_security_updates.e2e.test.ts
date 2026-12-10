import dns from 'node:dns/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AppSettings,
  AuditLogEntry,
  CleanResult,
  CleanTarget,
  DuplicateGroup,
  ExternalAvStatus,
  QuarantineItem,
  ScanSummary,
  ShieldStatus,
  ShredResult,
  TaskRecord,
  ToolkitActionResult,
  ToolkitHealthReport,
  ToolkitNetDiagResult,
  ToolkitProgramEntry,
  UrlCheckResult,
} from '@nexus/contracts';
import { scanSingleFile } from '@nexus/security-engines';
import { createPlatformAdapter } from '../../apps/desktop/electron/platform/index.js';
import { createFakeCliBin, type FakeCliHandle } from '../helpers/fakeCli.js';
import { installSelectiveFetchStub, type FetchStubHandle } from '../helpers/fetchStub.js';
import {
  normalizeSoftwareUpdatesItems,
  requireSoftwareUpdatesResult,
} from '../helpers/futureContracts.js';
import {
  createNexusHarness,
  createTempScopedAdapter,
  type NexusHarness,
} from '../helpers/harness.js';
import { startMockHttpServers, type MockHttpServersHandle } from '../helpers/httpServers.js';

const itLinuxOnly = it.skipIf(process.platform !== 'linux');

describe('Tier 1 — Security, Updates & Toolkit (F4, F5)', () => {
  let servers: MockHttpServersHandle;
  let fetchStub: FetchStubHandle;
  let fakeCli: FakeCliHandle;
  let auxTempDir: string;
  let harness: NexusHarness;

  beforeEach(async () => {
    servers = undefined as unknown as MockHttpServersHandle;
    fetchStub = undefined as unknown as FetchStubHandle;
    fakeCli = undefined as unknown as FakeCliHandle;
    auxTempDir = '';
    harness = undefined as unknown as NexusHarness;

    servers = await startMockHttpServers();
    fetchStub = installSelectiveFetchStub({ servers });
    auxTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-e2e-sec-'));
    fakeCli = createFakeCliBin(auxTempDir);
    const safeAdapter = createTempScopedAdapter(createPlatformAdapter(), auxTempDir);
    harness = await createNexusHarness({ adapter: safeAdapter });
  });

  afterEach(async () => {
    try {
      await harness?.dispose();
    } finally {
      try {
        fakeCli?.restore();
        if (auxTempDir) {
          fs.rmSync(auxTempDir, { recursive: true, force: true });
        }
      } finally {
        try {
          fetchStub?.restore();
        } finally {
          await servers?.close();
        }
      }
    }
  });

  itLinuxOnly('01. [F4] sys:software-updates parses APT and Flatpak upgradable packages from fake CLI outputs', async () => {
    fakeCli.install({
      apt: { mode: 'updates' },
      flatpak: { mode: 'updates' },
    });

    const raw = await harness.invoke<unknown>('sys:software-updates');
    const items = normalizeSoftwareUpdatesItems(raw);

    expect(items.some((u) => u.source === 'APT' && u.name === 'openssl' && u.availableVersion === '3.0.13-0ubuntu3.4')).toBe(
      true
    );
    expect(items.some((u) => u.source === 'Flatpak' && u.name === 'org.mozilla.firefox' && u.availableVersion === '133.0.1')).toBe(
      true
    );
  });

  it('02. [F5] sys:clean-analyze & sys:clean-run clean temp-scoped cache targets via TaskManager and log audit', async () => {
    const targets = await harness.invoke<CleanTarget[]>('sys:clean-analyze');
    expect(targets.length).toBeGreaterThanOrEqual(2);
    const browserTarget = targets.find((t) => t.id === 'e2e_browser_cache');
    expect(browserTarget).toBeDefined();

    fs.writeFileSync(path.join(browserTarget!.path, 'cache1.bin'), Buffer.alloc(4096, 0xaa));
    fs.writeFileSync(path.join(browserTarget!.path, 'cache2.bin'), Buffer.alloc(2048, 0xbb));

    const analyzed = await harness.invoke<CleanTarget[]>('sys:clean-analyze');
    const updatedTarget = analyzed.find((t) => t.id === 'e2e_browser_cache');
    expect(updatedTarget?.fileCount).toBe(2);
    expect(updatedTarget?.sizeBytes).toBe(6144);

    const cleanRes = await harness.invoke<CleanResult>('sys:clean-run', ['e2e_browser_cache']);
    expect(cleanRes.success).toBe(true);
    expect(cleanRes.cleanedFiles).toBe(2);
    expect(cleanRes.cleanedBytes).toBe(6144);
    expect(fs.readdirSync(browserTarget!.path)).toHaveLength(0);

    const tasks = await harness.invoke<TaskRecord[]>('core:tasks');
    expect(tasks.some((t) => t.moduleId === 'system-guard' && t.status === 'completed')).toBe(true);

    const audits = await harness.invoke<AuditLogEntry[]>('core:audit-logs', 20);
    expect(audits.some((a) => a.moduleId === 'system-guard' && a.action.includes('Limpeza executada'))).toBe(true);
  });

  it('03. [F5] sys:duplicates finds identical SHA-256 files (>50KB) ignoring same-4KB-prefix decoys and deletes copy', async () => {
    const dupDir = path.join(harness.tempRoot, 'duplicates-target');
    fs.mkdirSync(dupDir, { recursive: true });

    const prefix = Buffer.alloc(4096, 0x11);
    const tailA = Buffer.alloc(60 * 1024, 0x22);
    const tailB = Buffer.alloc(60 * 1024, 0x33);

    const file1 = path.join(dupDir, 'alpha.bin');
    const file2 = path.join(dupDir, 'alpha_copy.bin');
    const decoy = path.join(dupDir, 'decoy_same_prefix.bin');

    fs.writeFileSync(file1, Buffer.concat([prefix, tailA]));
    fs.writeFileSync(file2, Buffer.concat([prefix, tailA]));
    fs.writeFileSync(decoy, Buffer.concat([prefix, tailB]));

    const groups = await harness.invoke<DuplicateGroup[]>('sys:duplicates', dupDir, 50);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.files).toHaveLength(2);
    expect(groups[0]?.files).not.toContain(decoy);

    const delRes = await harness.invoke<{ success: boolean }>('sys:delete-file', file2);
    expect(delRes.success).toBe(true);
    expect(fs.existsSync(file2)).toBe(false);
    expect(fs.existsSync(file1)).toBe(true);
  });

  it('04. [F5] sys:shred-file performs DoD 5220.22-M 3-pass shred and removes file via TaskManager', async () => {
    const targetFile = path.join(harness.tempRoot, 'confidential.txt');
    fs.writeFileSync(targetFile, 'top-secret-payload-data', 'utf8');

    const res = await harness.invoke<ShredResult>('sys:shred-file', targetFile);
    expect(res.success).toBe(true);
    expect(res.fileName).toBe('confidential.txt');
    expect(fs.existsSync(targetFile)).toBe(false);

    const tasks = await harness.invoke<TaskRecord[]>('core:tasks');
    expect(tasks.some((t) => t.moduleId === 'system-guard' && t.title.includes('DoD 5220.22-M'))).toBe(true);
  });

  it('05. [F5] sys:scan-run detects EICAR hash, PowerShell obfuscation heuristic, and double-extension executable', async () => {
    const scanDir = path.join(harness.tempRoot, 'scan-target');
    fs.mkdirSync(scanDir, { recursive: true });

    const eicarText = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
    fs.writeFileSync(path.join(scanDir, 'eicar.txt'), eicarText, 'utf8');
    fs.writeFileSync(path.join(scanDir, 'dropper.ps1'), 'powershell -EncodedCommand SQBFAFgA', 'utf8');
    fs.writeFileSync(path.join(scanDir, 'invoice.pdf.exe'), 'MZ-fake-binary', 'utf8');
    fs.writeFileSync(path.join(scanDir, 'empty.txt'), '', 'utf8');

    const summary = await harness.invoke<ScanSummary>('sys:scan-run', scanDir);
    expect(summary.canceled).toBe(false);
    expect(summary.scannedFiles).toBe(4);
    expect(summary.threats).toHaveLength(3);
    expect(summary.threats.some((t) => t.detectionType === 'Assinatura Hash')).toBe(true);
    expect(summary.threats.some((t) => t.detectionType === 'Análise Heurística')).toBe(true);
    expect(summary.threats.some((t) => t.detectionType === 'Dupla Extensão')).toBe(true);
  });

  it('06. [F5] sys:quarantine-add, list, restore, and delete roundtrip AES-256-GCM encryption', async () => {
    const samplePath = path.join(harness.tempRoot, 'suspicious.dat');
    const originalText = 'QUARANTINE_PLAINTEXT_MARKER_12345';
    fs.writeFileSync(samplePath, originalText, 'utf8');

    const added = await harness.invoke<{ success: boolean; item?: QuarantineItem }>('sys:quarantine-add', samplePath);
    expect(added.success).toBe(true);
    expect(added.item).toBeDefined();
    expect(fs.existsSync(samplePath)).toBe(false);

    const vaultFile = path.join(harness.userDataDir, 'quarantine', added.item!.vaultFileName);
    const vaultRaw = fs.readFileSync(vaultFile);
    expect(vaultRaw.subarray(0, 4).toString('ascii')).toBe('NXV1');
    expect(vaultRaw.toString('utf8')).not.toContain(originalText);

    const list1 = await harness.invoke<QuarantineItem[]>('sys:quarantine-list');
    expect(list1).toHaveLength(1);

    const restored = await harness.invoke<{ success: boolean }>('sys:quarantine-restore', added.item!.id);
    expect(restored.success).toBe(true);
    expect(fs.existsSync(samplePath)).toBe(true);
    expect(fs.readFileSync(samplePath, 'utf8')).toBe(originalText);

    const reAdded = await harness.invoke<{ success: boolean; item?: QuarantineItem }>('sys:quarantine-add', samplePath);
    expect(reAdded.success).toBe(true);
    const deleted = await harness.invoke<{ success: boolean }>('sys:quarantine-delete', reAdded.item!.id);
    expect(deleted.success).toBe(true);
    expect(await harness.invoke<QuarantineItem[]>('sys:quarantine-list')).toHaveLength(0);
  });

  it('07. [F5] sys:shields-toggle persists shield preferences to settings and updates signature definitions', async () => {
    const toggled = await harness.invoke<ShieldStatus>('sys:shields-toggle', 'behaviorShield', false);
    expect(toggled.behaviorShield).toBe(false);

    const settings = await harness.invoke<AppSettings>('core:get-settings');
    expect(settings.shields?.behaviorShield).toBe(false);

    const beforeSig = toggled.signaturesVersion;
    const updatedDefs = await harness.invoke<ShieldStatus>('sys:shields-update-defs');
    expect(updatedDefs.signaturesCount).toBeGreaterThan(0);
    expect(updatedDefs.signaturesVersion).toContain('2026.12.03+');
    expect(updatedDefs.signaturesVersion.length).toBeGreaterThanOrEqual(beforeSig.length);

    // Verify scanSingleFile flags EICAR without starting watchers on real ~/Downloads
    const tempEicar = path.join(harness.tempRoot, 'shield-check.txt');
    fs.writeFileSync(tempEicar, 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*', 'utf8');
    const finding = scanSingleFile(tempEicar);
    expect(finding?.isInfected).toBe(true);
  });

  it('08. [F5] sys:check-url classifies HTTPS, HTTP, raw IPv4, and Punycode URLs offline via fetchStub', async () => {
    const safeRes = await harness.invoke<UrlCheckResult>('sys:check-url', 'https://example.com');
    expect(safeRes.safe).toBe(true);
    expect(safeRes.risk).toBe('Baixo');
    expect(safeRes.statusCode).toBe(200);

    const httpRes = await harness.invoke<UrlCheckResult>('sys:check-url', 'http://example.com');
    expect(httpRes.safe).toBe(false);
    expect(httpRes.risk).toBe('Médio');

    const ipRes = await harness.invoke<UrlCheckResult>('sys:check-url', 'https://192.0.2.1/login');
    expect(ipRes.safe).toBe(false);
    expect(ipRes.risk).toBe('Alto');

    const punyRes = await harness.invoke<UrlCheckResult>('sys:check-url', 'https://xn--pple-43d.com');
    expect(punyRes.safe).toBe(false);
    expect(punyRes.risk).toBe('Alto');
  });

  itLinuxOnly('09. [F5] sys:external-av-status & sys:clamscan handle clean (exit 0) and infected (exit 1) via fake clamscan', async () => {
    fakeCli.install({
      clamscan: { mode: 'clean' },
      ffmpeg: { mode: 'success' },
    });

    const status = await harness.invoke<ExternalAvStatus>('sys:external-av-status');
    expect(status.clamscanAvailable).toBe(true);
    expect(status.ffmpegAvailable).toBe(true);

    const cleanFile = path.join(harness.tempRoot, 'clean.bin');
    fs.writeFileSync(cleanFile, 'clean', 'utf8');
    const cleanRes = await harness.invoke<{ ok: boolean; infected: boolean; output: string }>('sys:clamscan', cleanFile);
    expect(cleanRes).toMatchObject({ ok: true, infected: false });

    fakeCli.updateConfig({ clamscan: { mode: 'infected' } });
    const infectedRes = await harness.invoke<{ ok: boolean; infected: boolean; output: string }>(
      'sys:clamscan',
      cleanFile
    );
    expect(infectedRes.ok).toBe(true);
    expect(infectedRes.infected).toBe(true);
    expect(infectedRes.output).toContain('FOUND');
  });

  it('10. [F5] toolkit:health, toolkit:programs, toolkit:net-diag, and toolkit:run succeed offline with temp adapter', async () => {
    if (process.platform === 'linux') {
      fakeCli.install({
        apt: { mode: 'updates' },
        flatpak: { mode: 'updates' },
      });

      const health = await harness.invoke<ToolkitHealthReport>('toolkit:health');
      expect(health.hostname).toBeTruthy();
      expect(health.pendingUpdatesCount).toBe(2);

      const programs = await harness.invoke<ToolkitProgramEntry[]>('toolkit:programs');
      expect(Array.isArray(programs)).toBe(true);
      expect(programs.some((p) => p.source === 'Flatpak' && p.name === 'Firefox')).toBe(true);
    }

    const dnsSpy = vi.spyOn(dns, 'lookup');
    try {
      dnsSpy.mockResolvedValue({ address: '127.0.0.1', family: 4 });
      const netDiag = await harness.invoke<ToolkitNetDiagResult>('toolkit:net-diag');
      expect(netDiag.dnsOk).toBe(true);
      expect(netDiag.latencyMs).not.toBeNull();
      expect(netDiag.gateway).toBe('127.0.0.1');
      expect(netDiag.summary).toContain('DNS operacional');
      expect(netDiag.summary).toContain('Gateway');

      dnsSpy.mockRejectedValue(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
      const netDiagOffline = await harness.invoke<ToolkitNetDiagResult>('toolkit:net-diag');
      expect(netDiagOffline.dnsOk).toBe(false);
      expect(netDiagOffline.latencyMs).toBeNull();
      expect(netDiagOffline.gateway).toBe('127.0.0.1');
      expect(netDiagOffline.summary).toContain('Sem resolução DNS externa');
      expect(netDiagOffline.summary).toContain('Gateway');
    } finally {
      dnsSpy.mockRestore();
    }

    const targets = await harness.invoke<CleanTarget[]>('sys:clean-analyze');
    const junk = targets.find((t) => t.id === 'e2e_system_junk');
    fs.writeFileSync(path.join(junk!.path, 'junk.tmp'), 'temporary-junk-content', 'utf8');

    const cleanAction = await harness.invoke<ToolkitActionResult>('toolkit:run', 'cleanup-caches');
    expect(cleanAction.ok).toBe(true);
    expect(fs.readdirSync(junk!.path)).toHaveLength(0);

    const reportAction = await harness.invoke<ToolkitActionResult>('toolkit:run', 'export-html-report');
    expect(reportAction.ok).toBe(true);
    expect(reportAction.reportPath).toBeDefined();
    expect(reportAction.reportPath!.startsWith(path.join(harness.downloadsDir, 'Nexus_Relatorios'))).toBe(true);
    expect(fs.existsSync(reportAction.reportPath!)).toBe(true);
  });

  it('11. [F5] sys:antitrack-scan and sys:orphans-scan execute read-only cleanly and return typed arrays', async () => {
    const antiTrack = await harness.invoke<unknown[]>('sys:antitrack-scan');
    expect(Array.isArray(antiTrack)).toBe(true);
    expect(antiTrack.length).toBeGreaterThan(0);

    const orphans = await harness.invoke<unknown[]>('sys:orphans-scan');
    expect(Array.isArray(orphans)).toBe(true);
  });

  itLinuxOnly('12. [F4][M2] sys:software-updates returns structured SoftwareUpdatesResult { items, checkedAt, fromCache, warnings }', async () => {
    fakeCli.install({
      apt: { mode: 'updates' },
      flatpak: { mode: 'updates' },
    });

    const raw = await harness.invoke<unknown>('sys:software-updates');
    const res = requireSoftwareUpdatesResult(raw);
    expect(res.fromCache).toBe(false);
    expect(Number.isNaN(Date.parse(res.checkedAt))).toBe(false);
    expect(res.items.length).toBeGreaterThanOrEqual(4);
    expect(res.warnings).toEqual([]);
  });

  itLinuxOnly('13. [F4][M2] sys:software-updates serves cached result within session TTL without re-invoking apt/flatpak', async () => {
    fakeCli.install({
      apt: { mode: 'updates' },
      flatpak: { mode: 'updates' },
    });

    const first = requireSoftwareUpdatesResult(await harness.invoke<unknown>('sys:software-updates'));
    expect(first.fromCache).toBe(false);
    expect(fakeCli.readInvocations('apt')).toHaveLength(1);
    expect(fakeCli.readInvocations('flatpak')).toHaveLength(1);

    fakeCli.updateConfig({
      apt: {
        mode: 'updates',
        customStdout: 'Listing...\nnginx/noble-updates 1.24.0-2ubuntu7.2 amd64 [upgradable from: 1.24.0-2ubuntu7.1]\n',
      },
    });

    const second = requireSoftwareUpdatesResult(await harness.invoke<unknown>('sys:software-updates'));
    expect(second.fromCache).toBe(true);
    expect(second.items).toEqual(first.items);
    expect(fakeCli.readInvocations('apt')).toHaveLength(1);
    expect(fakeCli.readInvocations('flatpak')).toHaveLength(1);
  });

  itLinuxOnly('14. [F4][M2] sys:software-updates({ forceRefresh: true }) bypasses session cache and fetches updated packages', async () => {
    fakeCli.install({
      apt: { mode: 'updates' },
      flatpak: { mode: 'updates' },
    });

    requireSoftwareUpdatesResult(await harness.invoke<unknown>('sys:software-updates'));
    expect(fakeCli.readInvocations('apt')).toHaveLength(1);

    fakeCli.updateConfig({
      apt: {
        mode: 'updates',
        customStdout: 'Listing...\nnginx/noble-updates 1.24.0-2ubuntu7.2 amd64 [upgradable from: 1.24.0-2ubuntu7.1]\n',
      },
    });

    const refreshed = requireSoftwareUpdatesResult(
      await harness.invoke<unknown>('sys:software-updates', { forceRefresh: true })
    );
    expect(refreshed.fromCache).toBe(false);
    expect(refreshed.items.some((i) => i.name === 'nginx')).toBe(true);
    expect(fakeCli.readInvocations('apt')).toHaveLength(2);
  });

  itLinuxOnly('15. [F4][M2] sys:software-updates surfaces non-fatal warnings when apt fails while returning Flatpak updates', async () => {
    fakeCli.install({
      apt: { mode: 'fail' },
      flatpak: { mode: 'updates' },
    });

    const res = requireSoftwareUpdatesResult(
      await harness.invoke<unknown>('sys:software-updates', { forceRefresh: true })
    );
    expect(res.items.some((i) => i.source === 'Flatpak' && i.name === 'org.mozilla.firefox')).toBe(true);
    expect(res.warnings.length).toBeGreaterThanOrEqual(1);
  });

  it('16. [F5] core:save-settings repaints the window background so the titlebar matches the persisted theme', async () => {
    const backgrounds = harness.electronMock.state.windowBackgrounds;
    const before = backgrounds.length;

    await harness.invoke('core:save-settings', { theme: 'dark' });
    expect(backgrounds.slice(before)).toContain('#0b0b0d');

    await harness.invoke('core:save-settings', { theme: 'light' });
    expect(backgrounds.slice(before)).toContain('#f7f7f5');
  });

  it('17. [F5] core:export-support-bundle excludes secrets, project paths, and audit details', async () => {
    const supportPath = path.join(harness.tempRoot, 'support.json');
    harness.electronMock.setSaveDialogResult({ canceled: false, filePath: supportPath });
    harness.vault.setSecret('GEMINI_API_KEY', 'support-private-secret');
    harness.db.addAuditLog({
      moduleId: 'system-guard',
      action: 'Scan',
      severity: 'info',
      details: 'support-private-audit-detail',
    });

    const result = await harness.invoke<{ ok: boolean; filePath?: string }>('core:export-support-bundle');
    expect(result.ok).toBe(true);

    const raw = fs.readFileSync(supportPath, 'utf8');
    expect(raw).not.toContain('support-private-secret');
    expect(raw).not.toContain('support-private-audit-detail');
    expect(raw).not.toContain(harness.projectsDir);
    expect(raw).toContain('GEMINI_API_KEY');
    expect(raw).toContain('astrians-nexus-support-v1');
  });
});
