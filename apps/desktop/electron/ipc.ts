import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { AIGatewayService } from '@nexus/ai-gateway';
import type { CloudSyncService } from '@nexus/cloud-sync';
import {
  assertNonEmptyString,
  assertNotCriticalOsPath,
  assertOptionalBoolean,
  assertSafeFilePath,
  assertStringArray,
  type AIRequest,
  type AppSettings,
  type CheckSoftwareUpdatesOptions,
  type ExtractedMediaPayload,
  type HostTemplateId,
  type MediaAudioFormat,
  type MediaCaptureDownloadOptions,
  type PlatformAdapter,
  type RadarComparisonResult,
  type RadarReport,
  type RadarScanOptions,
  type ReCommandName,
  type ReportsOverview,
  type SystemProcessInfo,
  type SystemStats,
  type VoiceEngine,
} from '@nexus/contracts';
import {
  inspectLegacySources,
  runLegacyMigration,
  type NexusDatabase,
} from '@nexus/database';
import {
  BackupManager,
  CloudflareTunnelManager,
  ENV_PRESET_TEMPLATES,
  MultiHostEngine,
  PocketBaseManager,
  diagnoseDevEnvironment,
  installBinary,
  readEnvPairs,
  scaffoldProjectTemplate,
  writeEnvPairs,
  type EnvPair,
  type ExternalBinaryTool,
} from '@nexus/host-engines';
import { compareRadarReports, type RadarInvestService } from '@nexus/invest-core';
import { MediaCaptureCanceledError, isMediaCanceledError, type MediaCaptureService } from '@nexus/media-capture';
import type { ReStudioService } from '@nexus/re-core';
import {
  QuarantineVault,
  RealtimeShieldManager,
  analyzeCleanTargets,
  checkSoftwareUpdates,
  cleanAntiTrackTargets,
  cleanSelectedTargets,
  cleanSystemOrphans,
  detectExternalSecurityTools,
  findDuplicateFiles,
  getDefaultSmartScanPaths,
  getDiskSmartReport,
  getToolkitHealthReport,
  inspectLocalNetwork,
  inspectUrlSafety,
  listActiveProcesses,
  listDriversOrModules,
  listInstalledPrograms,
  readSystemEventLogs,
  runAdvancedNetDiag,
  runClamScanTarget,
  runDirectoryScan,
  runToolkitMaintenanceAction,
  scanAntiTrackTargets,
  scanSystemOrphans,
  shredFile,
} from '@nexus/security-engines';
import type { CoreEventBus } from './kernel/eventBus.js';
import type { ModuleRegistry } from './kernel/moduleRegistry.js';
import type { NotificationService } from './kernel/notifier.js';
import type { CoreScheduler } from './kernel/scheduler.js';
import type { SecretsVault } from './kernel/secretsVault.js';
import type { TaskManager } from './kernel/taskManager.js';
import type { CaptureBrowserManager } from './sidecars/captureWindow.js';
import type { VoiceSidecarManager } from './sidecars/voiceSidecar.js';
import { checkAppUpdates, downloadAndApplyUpdate } from './updater.js';
import { resolveEffectiveProjectsRoot } from './workspaceRoot.js';

export interface KernelContext {
  db: NexusDatabase;
  bus: CoreEventBus;
  vault: SecretsVault;
  tasks: TaskManager;
  modules: ModuleRegistry;
  adapter: PlatformAdapter;
  ai: AIGatewayService;
  quarantine: QuarantineVault;
  hostEngine: MultiHostEngine;
  backupManager: BackupManager;
  reStudio: ReStudioService;
  voiceSidecar: VoiceSidecarManager;
  radarInvest: RadarInvestService;
  mediaCapture: MediaCaptureService;
  captureBrowser: CaptureBrowserManager;
  cloudSync: CloudSyncService;
  scheduler: CoreScheduler;
  notifier: NotificationService;
  shieldManager: RealtimeShieldManager;
  tunnelManager: CloudflareTunnelManager;
  pocketbaseManager: PocketBaseManager;
  applyPowerSettings: (antiSleep: boolean) => void;
  applyWindowTheme: () => void;
  getWindow: () => BrowserWindow | null;
  defaultProjectsRoot: string;
  userDataDir?: string;
}

let prevCpuTotals: { idle: number; total: number } | null = null;
let prevNetSample: { rx: number; tx: number; at: number } | null = null;
let cachedTopProcesses: SystemProcessInfo[] = [];
let topProcessesUpdatedAt = 0;
let topProcessesInFlight = false;

function readLinuxNetTotals(): { rx: number; tx: number } | null {
  if (process.platform !== 'linux') return null;
  try {
    const content = fs.readFileSync('/proc/net/dev', 'utf8');
    let rx = 0;
    let tx = 0;
    for (const line of content.split('\n').slice(2)) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.includes(':')) continue;
      const [ifaceRaw, rest] = trimmed.split(':');
      if (!ifaceRaw || !rest) continue;
      const iface = ifaceRaw.trim();
      if (iface === 'lo') continue;
      const cols = rest.trim().split(/\s+/);
      const r = Number(cols[0] ?? 0);
      const t = Number(cols[8] ?? 0);
      if (Number.isFinite(r)) rx += r;
      if (Number.isFinite(t)) tx += t;
    }
    return { rx, tx };
  } catch {
    return null;
  }
}

function refreshTopProcessesAsync(): void {
  const now = Date.now();
  if (topProcessesInFlight || now - topProcessesUpdatedAt < 2500) return;
  if (process.platform !== 'linux' && process.platform !== 'darwin') return;
  topProcessesInFlight = true;
  const args =
    process.platform === 'linux'
      ? ['-eo', 'pid=,comm=,%cpu=,%mem=', '--sort=-%cpu']
      : ['-Ao', 'pid=,comm=,%cpu=,%mem=', '-r'];
  execFile('ps', args, { timeout: 1500, maxBuffer: 256 * 1024 }, (err, stdout) => {
    topProcessesInFlight = false;
    topProcessesUpdatedAt = Date.now();
    if (err || !stdout) return;
    const parsed: SystemProcessInfo[] = [];
    for (const line of stdout.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const match = trimmed.match(/^(\d+)\s+(.+?)\s+(\d+(?:[.,]\d+)?)\s+(\d+(?:[.,]\d+)?)$/);
      if (!match || !match[1] || !match[2] || !match[3] || !match[4]) continue;
      const pid = Number(match[1]);
      const name = path.basename(match[2].trim());
      const cpuPercent = Number(match[3].replace(',', '.'));
      const memPercent = Number(match[4].replace(',', '.'));
      if (!Number.isFinite(pid) || name === 'ps') continue;
      parsed.push({
        pid,
        name,
        cpuPercent: Number.isFinite(cpuPercent) ? Number(cpuPercent.toFixed(1)) : 0,
        memPercent: Number.isFinite(memPercent) ? Number(memPercent.toFixed(1)) : 0,
      });
      if (parsed.length >= 5) break;
    }
    cachedTopProcesses = parsed;
  });
}

function readSystemStats(): SystemStats {
  const cpus = os.cpus();
  const totalMemBytes = os.totalmem();
  const freeMemBytes = os.freemem();
  const usedMemPercent = Number((((totalMemBytes - freeMemBytes) / totalMemBytes) * 100).toFixed(1));

  let cpuUsagePercent = 0;
  if (cpus.length > 0) {
    let idle = 0;
    let total = 0;
    for (const c of cpus) {
      idle += c.times.idle;
      total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
    }
    if (prevCpuTotals && total > prevCpuTotals.total) {
      const dTotal = total - prevCpuTotals.total;
      const dIdle = Math.max(0, idle - prevCpuTotals.idle);
      cpuUsagePercent = Number((Math.max(0, Math.min(1, (dTotal - dIdle) / dTotal)) * 100).toFixed(1));
    } else {
      cpuUsagePercent = total > 0 ? Number((((total - idle) / total) * 100).toFixed(1)) : 0;
    }
    prevCpuTotals = { idle, total };
  }

  let localIp = '127.0.0.1';
  for (const list of Object.values(os.networkInterfaces())) {
    for (const info of list ?? []) {
      if (info.family === 'IPv4' && !info.internal) {
        localIp = info.address;
        break;
      }
    }
    if (localIp !== '127.0.0.1') break;
  }

  let netRxBytesPerSec: number | undefined;
  let netTxBytesPerSec: number | undefined;
  const netNow = readLinuxNetTotals();
  if (netNow) {
    const nowMs = Date.now();
    if (prevNetSample && nowMs > prevNetSample.at) {
      const dtSec = (nowMs - prevNetSample.at) / 1000;
      netRxBytesPerSec = Math.max(0, Math.round((netNow.rx - prevNetSample.rx) / dtSec));
      netTxBytesPerSec = Math.max(0, Math.round((netNow.tx - prevNetSample.tx) / dtSec));
    } else {
      netRxBytesPerSec = 0;
      netTxBytesPerSec = 0;
    }
    prevNetSample = { rx: netNow.rx, tx: netNow.tx, at: nowMs };
  }

  let diskFreeBytes: number | undefined;
  let diskTotalBytes: number | undefined;
  try {
    const st = fs.statfsSync(os.homedir());
    diskFreeBytes = st.bavail * st.bsize;
    diskTotalBytes = st.blocks * st.bsize;
  } catch {
    // statfsSync optional on restricted mounts
  }

  refreshTopProcessesAsync();

  const loadAvg1m = Number((os.loadavg()[0] ?? 0).toFixed(2));

  return {
    platform: process.platform,
    arch: os.arch(),
    hostname: os.hostname(),
    uptimeSeconds: Math.round(os.uptime()),
    cpuUsagePercent,
    cpuModel: cpus[0]?.model ?? 'Desconhecido',
    cpuCores: cpus.length,
    totalMemBytes,
    freeMemBytes,
    usedMemPercent,
    localIp,
    loadAvg1m,
    netRxBytesPerSec,
    netTxBytesPerSec,
    diskFreeBytes,
    diskTotalBytes,
    topProcesses: cachedTopProcesses.length > 0 ? cachedTopProcesses : undefined,
  };
}

export function registerIpcHandlers(ctx: KernelContext): void {
  let scanCanceled = false;

  const audit = (moduleId: string, action: string, details: string, severity: 'info' | 'warning' | 'error' | 'critical' = 'info') => {
    const entry = ctx.db.addAuditLog({ moduleId, action, details, severity });
    ctx.bus.emit('audit:logged', entry);
  };

  // --- Core ---
  ipcMain.handle('core:system-stats', () => readSystemStats());
  ipcMain.handle('core:modules', () => ctx.modules.listModules());
  ipcMain.handle('core:tasks', () => ctx.tasks.listTasks());
  ipcMain.handle('core:audit-logs', (_e, limit?: number) => ctx.db.listAuditLogs(typeof limit === 'number' ? limit : 150));
  ipcMain.handle('core:clear-audit-logs', () => {
    ctx.db.clearAuditLogs();
    return { success: true };
  });
  ipcMain.handle('core:export-support-bundle', async () => {
    const options = {
      title: 'Exportar diagnóstico do AStrians Nexus',
      defaultPath: path.join(app.getPath('documents'), 'astrians-nexus-support.json'),
      filters: [{ name: 'Diagnóstico JSON', extensions: ['json'] }],
    };
    const window = ctx.getWindow();
    const result = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };

    const tasks = ctx.tasks.listTasks();
    const taskCounts = tasks.reduce<Record<string, number>>((counts, task) => {
      counts[task.status] = (counts[task.status] ?? 0) + 1;
      return counts;
    }, {});
    const bundle = {
      format: 'astrians-nexus-support-v1',
      generatedAt: new Date().toISOString(),
      app: {
        version: app.getVersion(),
        platform: process.platform,
        architecture: process.arch,
        electronVersion: process.versions.electron,
        nodeVersion: process.versions.node,
      },
      modules: ctx.modules.listModules().map(({ id, optional, enabled }) => ({ id, optional, enabled })),
      taskCounts,
      hostedProjectCount: ctx.hostEngine.listProjects().length,
      scheduledJobs: ctx.scheduler.listJobs().map(({ id, enabled, lastRunAt, lastStatus }) => ({
        id,
        enabled,
        lastRunAt,
        lastStatus,
      })),
      auditSummary: ctx.db.listAuditLogs(50).map(({ moduleId, severity, createdAt }) => ({
        moduleId,
        severity,
        createdAt,
      })),
      vault: {
        osEncryptionAvailable: ctx.vault.isOsEncryptionAvailable(),
        configuredKeyNames: ctx.vault.listConfiguredKeys().filter((key) => !key.startsWith('__')),
      },
    };

    const filePath = path.resolve(result.filePath);
    fs.writeFileSync(filePath, `${JSON.stringify(bundle, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.chmodSync(filePath, 0o600);
    return { ok: true, filePath };
  });
  const getEffectiveWorkspaceRoot = () =>
    resolveEffectiveProjectsRoot(ctx.defaultProjectsRoot, ctx.db.getSettings().customWorkspaceRoot);

  ipcMain.handle('core:get-settings', () => ctx.db.getSettings());
  ipcMain.handle('core:save-settings', (_e, next: Partial<AppSettings>) => {
    const saved = ctx.db.saveSettings(next ?? {});
    ctx.applyPowerSettings(saved.antiSleep);
    if (next?.theme !== undefined) ctx.applyWindowTheme();
    if (next?.customWorkspaceRoot !== undefined) {
      const root = getEffectiveWorkspaceRoot();
      ctx.reStudio.setProjectsRootDir(root);
      ctx.voiceSidecar.setProjectsRootDir(root);
    }
    audit('core', 'Definições atualizadas', 'Preferências da plataforma guardadas no SQLite.');
    return saved;
  });

  // --- Vault ---
  ipcMain.handle('vault:status', () => ({
    osEncryptionAvailable: ctx.vault.isOsEncryptionAvailable(),
    configuredKeys: ctx.vault.listConfiguredKeys().filter((k) => !k.startsWith('__')),
  }));

  ipcMain.handle('vault:set-secret', (_e, key: unknown, value: unknown) => {
    const validKey = assertNonEmptyString(key, 'key', 64);
    if (!['GEMINI_API_KEY', 'ELEVENLABS_API_KEY', 'HF_TOKEN', 'GITHUB_UPDATE_TOKEN'].includes(validKey)) {
      throw new Error(`Chave de segredo não permitida: ${validKey}`);
    }
    const strVal = typeof value === 'string' ? value : '';
    ctx.vault.setSecret(validKey, strVal);
    audit('vault', 'Segredo atualizado', `Chave ${validKey} ${strVal.trim() ? 'guardada' : 'removida'} no Cofre.`);
    return { success: true };
  });

  // --- AI Gateway ---
  ipcMain.handle('ai:generate', async (_e, request: AIRequest) => {
    const prompt = assertNonEmptyString(request?.prompt, 'prompt', 20_000);
    return ctx.ai.generate({ ...request, prompt });
  });

  // --- Legacy Migration ---
  ipcMain.handle('migration:preview', (_e, rootDir?: string) => {
    const dir = rootDir ? assertSafeFilePath(rootDir, 'rootDir') : getEffectiveWorkspaceRoot();
    return inspectLegacySources(dir);
  });

  ipcMain.handle('migration:run', (_e, rootDir?: string) => {
    const dir = rootDir ? assertSafeFilePath(rootDir, 'rootDir') : getEffectiveWorkspaceRoot();
    return runLegacyMigration(ctx.db, dir);
  });

  // --- Dialogs & Shell ---
  ipcMain.handle('dialog:select-file', async (_e, title?: string) => {
    const win = ctx.getWindow();
    if (!win) return null;
    const res = await dialog.showOpenDialog(win, {
      title: title || 'Selecionar Ficheiro',
      properties: ['openFile'],
    });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });

  ipcMain.handle('dialog:select-folder', async (_e, title?: string) => {
    const win = ctx.getWindow();
    if (!win) return null;
    const res = await dialog.showOpenDialog(win, {
      title: title || 'Selecionar Pasta',
      properties: ['openDirectory'],
    });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });

  ipcMain.handle('shell:open-external', async (_e, url: unknown) => {
    const valid = assertNonEmptyString(url, 'url', 2048);
    if (!valid.startsWith('http://') && !valid.startsWith('https://')) {
      throw new Error('Apenas URLs http:// ou https:// podem ser abertos externamente.');
    }
    await shell.openExternal(valid);
    return true;
  });

  // --- System & Security ---
  ipcMain.handle('sys:clean-analyze', () => {
    ctx.modules.assertPermission('system-guard', 'fs:read');
    return analyzeCleanTargets(ctx.adapter);
  });

  ipcMain.handle('sys:clean-run', async (_e, ids: unknown) => {
    ctx.modules.assertPermission('system-guard', 'fs:write');
    const validIds = assertStringArray(ids, 'ids', 50);
    return ctx.tasks.runTask('system-guard', 'Limpeza de Caches e Temporários', async (report) => {
      report(30, `A limpar ${validIds.length} categorias selecionadas...`);
      const result = cleanSelectedTargets(ctx.adapter, validIds);
      audit('system-guard', 'Limpeza executada', `${result.cleanedFiles} ficheiros removidos (${(result.cleanedBytes / 1048576).toFixed(2)} MB).`);
      return result;
    });
  });

  ipcMain.handle('sys:duplicates', async (_e, dirPath: unknown, minSizeKb = 50) => {
    ctx.modules.assertPermission('system-guard', 'fs:read');
    const validDir = assertSafeFilePath(dirPath, 'dirPath');
    const minBytes = Math.max(1, Number(minSizeKb) || 50) * 1024;
    return ctx.tasks.runTask('system-guard', 'Procura de Ficheiros Duplicados (SHA-256)', async (report) => {
      const groups = await findDuplicateFiles(validDir, minBytes, (msg) => report(50, msg));
      audit('system-guard', 'Análise de duplicados', `${groups.length} grupos duplicados encontrados em ${validDir}.`);
      return groups;
    });
  });

  ipcMain.handle('sys:delete-file', (_e, filePath: unknown) => {
    ctx.modules.assertPermission('system-guard', 'fs:write');
    const validPath = assertNotCriticalOsPath(assertSafeFilePath(filePath, 'filePath'));
    if (!fs.existsSync(validPath)) return { success: false, error: 'Ficheiro não encontrado.' };
    fs.unlinkSync(validPath);
    audit('system-guard', 'Ficheiro duplicado eliminado', path.basename(validPath));
    return { success: true };
  });

  ipcMain.handle('sys:shred-file', async (_e, filePath: unknown) => {
    ctx.modules.assertPermission('system-guard', 'fs:shred');
    const validPath = assertNotCriticalOsPath(assertSafeFilePath(filePath, 'filePath'));
    return ctx.tasks.runTask('system-guard', `Destruição DoD 5220.22-M (${path.basename(validPath)})`, async (report) => {
      const res = shredFile(validPath, (p) => report(p.percent, p.message));
      if (res.success) {
        audit('system-guard', 'Destruição segura concluída', `${res.fileName} obliterado com 3 passes.`, 'warning');
      }
      return res;
    });
  });

  ipcMain.handle('sys:scan-run', async (_e, targetPath?: unknown) => {
    ctx.modules.assertPermission('system-guard', 'fs:read');
    scanCanceled = false;
    const targets = targetPath ? [assertSafeFilePath(targetPath, 'targetPath')] : getDefaultSmartScanPaths();
    return ctx.tasks.runTask('system-guard', 'Verificação Heurística e Hash', async (report) => {
      const summary = await runDirectoryScan(
        targets,
        2000,
        ({ scanned, total, currentFile }) => {
          const pct = total > 0 ? (scanned / total) * 100 : 100;
          report(pct, `${scanned}/${total}: ${currentFile}`);
        },
        () => scanCanceled
      );
      audit(
        'system-guard',
        'Scan concluído',
        `${summary.scannedFiles} ficheiros analisados; ${summary.threats.length} deteções.`,
        summary.threats.length > 0 ? 'warning' : 'info'
      );
      return summary;
    });
  });

  ipcMain.handle('sys:scan-cancel', () => {
    scanCanceled = true;
    return true;
  });

  ipcMain.handle('sys:network-inspect', async () => {
    ctx.modules.assertPermission('system-guard', 'net:local');
    const result = await inspectLocalNetwork(ctx.adapter);
    audit('system-guard', 'Inspeção de rede local', `Gateway ${result.gateway}, score ${result.score}/100.`);
    return result;
  });

  ipcMain.handle('sys:quarantine-list', () => ctx.quarantine.listItems());
  ipcMain.handle('sys:quarantine-add', (_e, filePath: unknown) => {
    ctx.modules.assertPermission('system-guard', 'fs:write');
    const validPath = assertSafeFilePath(filePath, 'filePath');
    const res = ctx.quarantine.quarantineFile(validPath);
    if (res.success && res.item) {
      audit('system-guard', 'Ficheiro isolado (AES-256-GCM)', res.item.fileName, 'warning');
    }
    return res;
  });
  ipcMain.handle('sys:quarantine-restore', (_e, id: unknown) => {
    ctx.modules.assertPermission('system-guard', 'fs:write');
    return ctx.quarantine.restoreFile(assertNonEmptyString(id, 'id', 64));
  });
  ipcMain.handle('sys:quarantine-delete', (_e, id: unknown) => {
    ctx.modules.assertPermission('system-guard', 'fs:write');
    return ctx.quarantine.deletePermanently(assertNonEmptyString(id, 'id', 64));
  });

  ipcMain.handle('sys:autostart-list', () => ctx.adapter.getAutostartEntries());
  ipcMain.handle('sys:autostart-remove', (_e, name: unknown, location: unknown) =>
    ctx.adapter.removeAutostartEntry(assertNonEmptyString(name, 'name', 128), assertNonEmptyString(location, 'location', 512))
  );
  ipcMain.handle('sys:empty-trash', () => ctx.adapter.emptyTrash());

  // --- Cloud & Dev Host ---
  ipcMain.handle('host:list', () => ctx.hostEngine.listProjects());
  ipcMain.handle('host:add', (_e, folderPath: unknown) => {
    ctx.modules.assertPermission('cloud-host', 'fs:read');
    const valid = assertSafeFilePath(folderPath, 'folderPath');
    const project = ctx.hostEngine.addProject(valid);
    audit('cloud-host', 'Projeto adicionado ao Host', `${project.name} (porta ${project.port})`);
    return project;
  });
  ipcMain.handle('host:remove', async (_e, id: unknown) => {
    await ctx.hostEngine.removeProject(assertNonEmptyString(id, 'id', 64));
    return { success: true };
  });
  ipcMain.handle('host:start', async (_e, id: unknown) => {
    ctx.modules.assertPermission('cloud-host', 'net:local');
    return ctx.hostEngine.startProject(assertNonEmptyString(id, 'id', 64));
  });
  ipcMain.handle('host:stop', async (_e, id: unknown) => {
    await ctx.hostEngine.stopProject(assertNonEmptyString(id, 'id', 64));
    return { success: true };
  });
  ipcMain.handle('host:build', async (_e, id: unknown) => {
    ctx.modules.assertPermission('cloud-host', 'fs:write');
    const validId = assertNonEmptyString(id, 'id', 64);
    return ctx.tasks.runTask('cloud-host', 'Build de Projeto Local', async (report) => {
      report(35, 'A compilar projeto (npm run build)...');
      const res = await ctx.hostEngine.buildProject(validId);
      audit(
        'cloud-host',
        res.success ? 'Build concluído' : 'Falha no build',
        res.success ? `Concluído em ${res.durationMs} ms` : (res.error ?? 'Erro de compilação'),
        res.success ? 'info' : 'error'
      );
      return res;
    });
  });
  ipcMain.handle('host:metrics', () => ctx.hostEngine.getMetrics());
  ipcMain.handle('host:env-read', (_e, projectPath: unknown) =>
    readEnvPairs(assertSafeFilePath(projectPath, 'projectPath'))
  );
  ipcMain.handle('host:env-write', (_e, projectPath: unknown, pairs: EnvPair[]) => {
    ctx.modules.assertPermission('cloud-host', 'fs:write');
    writeEnvPairs(assertSafeFilePath(projectPath, 'projectPath'), Array.isArray(pairs) ? pairs : []);
    audit('cloud-host', 'Ficheiro .env atualizado', path.basename(String(projectPath)));
    return { success: true };
  });
  ipcMain.handle('host:backups-list', () => ctx.backupManager.listBackups());
  ipcMain.handle('host:backup-verify', (_e, id: unknown) =>
    ctx.backupManager.verifyBackup(assertNonEmptyString(id, 'id', 128))
  );
  ipcMain.handle('host:backup-restore', async (_e, id: unknown, destinationParent: unknown) => {
    ctx.modules.assertPermission('cloud-host', 'fs:write');
    const backupId = assertNonEmptyString(id, 'id', 128);
    const destination = assertSafeFilePath(destinationParent, 'destinationParent');
    return ctx.tasks.runTask('cloud-host', 'Restaurar backup do projeto', async (report) => {
      report(10, 'A validar o arquivo e a pasta de destino...');
      const result = await ctx.backupManager.restoreBackup(backupId, destination);
      audit('cloud-host', 'Backup restaurado', path.basename(result.restorePath));
      return result;
    });
  });
  ipcMain.handle('host:backup-create', async (_e, projectPath: unknown, projectName: unknown) => {
    ctx.modules.assertPermission('cloud-host', 'fs:write');
    const validPath = assertSafeFilePath(projectPath, 'projectPath');
    const name = assertNonEmptyString(projectName, 'projectName', 128);
    return ctx.tasks.runTask('cloud-host', `Snapshot tar.gz (${name})`, async (report) => {
      report(40, 'A comprimir projeto (excluindo node_modules e .git)...');
      const entry = await ctx.backupManager.createBackup(validPath, name);
      audit('cloud-host', 'Backup criado', `${entry.fileName} (${(entry.sizeBytes / 1048576).toFixed(2)} MB)`);
      return entry;
    });
  });
  ipcMain.handle('host:backup-delete', (_e, id: unknown) =>
    ctx.backupManager.deleteBackup(assertNonEmptyString(id, 'id', 64))
  );

  // --- Fase 2: RE Studio ---
  ipcMain.handle('re:status', () => ctx.reStudio.isAvailable());
  ipcMain.handle('re:run', async (_e, command: unknown, targetPath?: unknown) => {
    ctx.modules.assertPermission('re-studio', 'fs:read');
    const cmd = assertNonEmptyString(command, 'command', 64) as ReCommandName;
    const validTarget = targetPath ? assertSafeFilePath(targetPath, 'targetPath') : undefined;
    return ctx.tasks.runTask('re-studio', `REA: ${cmd}`, async (report) => {
      report(30, 'A executar análise estática REA...');
      const res = await ctx.reStudio.runCommand(cmd, validTarget);
      audit('re-studio', `Comando ${cmd}`, validTarget ?? 'doctor', res.ok ? 'info' : 'warning');
      return res;
    });
  });

  // --- Fase 2: Estúdio de Voz (Sidecar Python) ---
  ipcMain.handle('voice:status', () => {
    ctx.modules.assertPermission('voice-studio', 'sidecar:spawn');
    return ctx.voiceSidecar.getStatus();
  });
  ipcMain.handle('voice:env-status', () => {
    ctx.modules.assertPermission('voice-studio', 'fs:read');
    return ctx.voiceSidecar.getEnvironmentStatus();
  });
  ipcMain.handle('voice:setup-venv', async () => {
    ctx.modules.assertPermission('voice-studio', 'sidecar:spawn');
    return ctx.tasks.runTask('voice-studio', 'Configurar Ambiente Python (venv)', async (report) => {
      const res = await ctx.voiceSidecar.setupVirtualEnv((msg) => report(55, msg));
      audit(
        'voice-studio',
        res.ok ? 'Ambiente Python venv pronto' : 'Falha no setup Python venv',
        res.ok ? (res.pythonPath ?? 'venv') : (res.error ?? 'Erro'),
        res.ok ? 'info' : 'error'
      );
      return res;
    });
  });
  ipcMain.handle(
    'vocalis:transcribe',
    async (
      _e,
      payload: { audioBase64?: unknown; filePath?: unknown; mimeType?: unknown; language?: unknown }
    ) => {
      ctx.modules.assertPermission('vocalis', 'ai:query');
      const audioBase64 = typeof payload?.audioBase64 === 'string' ? payload.audioBase64 : undefined;
      const filePath =
        typeof payload?.filePath === 'string' && payload.filePath.trim()
          ? assertSafeFilePath(payload.filePath, 'filePath')
          : undefined;
      const mimeType = typeof payload?.mimeType === 'string' ? payload.mimeType : 'audio/webm';
      const language = typeof payload?.language === 'string' ? payload.language : 'pt';
      return ctx.voiceSidecar.transcribeAudio({ audioBase64, filePath, mimeType, language });
    }
  );
  ipcMain.handle('voice:list', () => ctx.voiceSidecar.listGenerations());
  ipcMain.handle('voice:read-audio', (_e, id: unknown) => {
    ctx.modules.assertPermission('voice-studio', 'fs:read');
    return ctx.voiceSidecar.readAudioDataUrl(assertNonEmptyString(id, 'id', 128));
  });
  ipcMain.handle('voice:delete', (_e, id: unknown) => {
    ctx.modules.assertPermission('voice-studio', 'fs:write');
    return ctx.voiceSidecar.deleteGeneration(assertNonEmptyString(id, 'id', 128));
  });
  ipcMain.handle(
    'voice:synthesize',
    async (
      _e,
      payload: { engine: unknown; voiceName: unknown; text: unknown; samplePath: unknown; refText?: unknown }
    ) => {
      ctx.modules.assertPermission('voice-studio', 'sidecar:spawn');
      const engine = assertNonEmptyString(payload?.engine, 'engine', 20) as VoiceEngine;
      const voiceName = assertNonEmptyString(payload?.voiceName, 'voiceName', 80);
      const text = assertNonEmptyString(payload?.text, 'text', 5000);
      const samplePath = assertSafeFilePath(payload?.samplePath, 'samplePath');
      const refText = typeof payload?.refText === 'string' ? payload.refText.trim() : '';

      return ctx.tasks.runTask('voice-studio', `Síntese de Voz (${engine})`, async (report) => {
        report(35, `A contactar motor ${engine} via sidecar autenticado...`);
        const res = await ctx.voiceSidecar.synthesize({ engine, voiceName, text, samplePath, refText });
        if (res.ok && res.record) {
          audit('voice-studio', 'Áudio sintetizado', `${res.record.fileName} (${engine})`);
          await ctx.notifier.notify('Estúdio de Voz', `Áudio ${res.record.fileName} concluído.`, 'success');
        }
        return res;
      });
    }
  );

  // --- Fase 2: RadarInvest ---
  ipcMain.handle('invest:list', () => ctx.radarInvest.listReports());
  ipcMain.handle('invest:compare', (_e, baseline: RadarReport, target: RadarReport) => {
    ctx.modules.assertPermission('radar-invest', 'ai:query');
    return compareRadarReports(baseline, target);
  });
  ipcMain.handle('invest:scan', async (_e, focusTopic?: unknown, rawOptions?: unknown) => {
    ctx.modules.assertPermission('radar-invest', 'ai:query');
    const topic = typeof focusTopic === 'string' && focusTopic.trim() ? focusTopic.trim() : undefined;
    const rawProvider =
      rawOptions && typeof rawOptions === 'object' ? (rawOptions as { provider?: unknown }).provider : undefined;
    const scanOptions: RadarScanOptions | undefined =
      rawProvider === 'auto' || rawProvider === 'gemini' || rawProvider === 'ollama'
        ? { provider: rawProvider }
        : undefined;
    return ctx.tasks.runTask('radar-invest', 'RadarInvest — Scan Global', async (report) => {
      report(40, 'A consultar AI Gateway (Gemini / Ollama Fallback)...');
      const res = await ctx.radarInvest.runScan(topic, scanOptions);
      if (res.ok && res.report) {
        audit('radar-invest', 'Novo Radar gerado', `${res.report.opportunities.length} oportunidades analisadas.`);
        await ctx.notifier.notify('RadarInvest', `Scan concluído (${res.report.opportunities.length} oportunidades).`, 'info');
      }
      return res;
    });
  });

  // --- Fase 2: Scheduler & Centro Unificado de Relatórios ---
  ipcMain.handle('scheduler:list', () => ctx.scheduler.listJobs());
  ipcMain.handle('scheduler:toggle', (_e, id: unknown, enabled: unknown) =>
    ctx.scheduler.setJobEnabled(assertNonEmptyString(id, 'id', 64), assertOptionalBoolean(enabled, false))
  );
  ipcMain.handle(
    'scheduler:update',
    (_e, id: unknown, patch: { intervalMinutes?: unknown; enabled?: unknown }) => {
      const validId = assertNonEmptyString(id, 'id', 64);
      const intervalMinutes =
        typeof patch?.intervalMinutes === 'number' && Number.isFinite(patch.intervalMinutes)
          ? patch.intervalMinutes
          : undefined;
      const enabled = typeof patch?.enabled === 'boolean' ? patch.enabled : undefined;
      const updated = ctx.scheduler.updateJobConfig(validId, { intervalMinutes, enabled });
      if (updated) {
        audit('core', 'Agendamento atualizado', `${updated.name}: a cada ${updated.intervalMinutes} min.`);
      }
      return updated;
    }
  );
  ipcMain.handle('scheduler:run-now', (_e, id: unknown) =>
    ctx.scheduler.runJobNow(assertNonEmptyString(id, 'id', 64))
  );
  ipcMain.handle('reports:overview', (): ReportsOverview => {
    const summary = ctx.db.getUnifiedReportsCounts();
    const files: ReportsOverview['files'] = [];
    const scanReportDir = (dir: string, category: string) => {
      if (!fs.existsSync(dir)) return;
      try {
        for (const name of fs.readdirSync(dir)) {
          const full = path.join(dir, name);
          try {
            const st = fs.lstatSync(full);
            if (!st.isFile()) continue;
            if (!/\.(html|json|tar\.gz|csv)$/i.test(name)) continue;
            files.push({
              name,
              path: full,
              category,
              sizeBytes: st.size,
              createdAt: st.mtime.toISOString(),
            });
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore
      }
    };
    const downloadsDir = app.getPath('downloads');
    scanReportDir(path.join(downloadsDir, 'Nexus_Relatorios'), 'Canivete Suíço');
    scanReportDir(path.join(downloadsDir, 'Nexus_Media_Captures'), 'Media Capture');
    scanReportDir(path.join(resolveUserDataDir(), 'backups'), 'Backup Cloud Host');
    files.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { summary, files: files.slice(0, 60) };
  });

  // --- Fase 3: Media Capture, Cloud Sync, External AV & Updater ---
  ipcMain.handle('dialog:save-file', async (_e, defaultName: unknown) => {
    const win = ctx.getWindow();
    if (!win) return null;
    const res = await dialog.showSaveDialog(win, {
      defaultPath: assertNonEmptyString(defaultName, 'defaultName', 256),
    });
    return res.canceled ? null : (res.filePath ?? null);
  });

  ipcMain.handle('sys:external-av-status', () => detectExternalSecurityTools());
  ipcMain.handle('sys:clamscan', (_e, targetPath: unknown) => {
    ctx.modules.assertPermission('system-guard', 'fs:read');
    return runClamScanTarget(assertSafeFilePath(targetPath, 'targetPath'));
  });

  const validateMediaFormat = (raw: unknown, fallback?: MediaAudioFormat): MediaAudioFormat => {
    if (raw === undefined || raw === null) {
      if (fallback) return fallback;
      throw new Error('Formato de áudio inválido.');
    }
    if (raw === 'mp3' || raw === 'm4a' || raw === 'wav') {
      return raw;
    }
    throw new Error(`Formato de áudio não suportado: ${String(raw)}. Use mp3, m4a ou wav.`);
  };

  const validateMediaOptions = (raw: unknown): MediaCaptureDownloadOptions | undefined => {
    if (!raw || typeof raw !== 'object') return undefined;
    const obj = raw as { extractAudio?: unknown; remuxToMp4?: unknown };
    const options: MediaCaptureDownloadOptions = {};
    if (obj.extractAudio !== undefined) {
      options.extractAudio = validateMediaFormat(obj.extractAudio);
    }
    if (obj.remuxToMp4 !== undefined) {
      options.remuxToMp4 = assertOptionalBoolean(obj.remuxToMp4, false);
    }
    return options;
  };

  const assertHttpUrl = (raw: unknown, fieldName: string, maxLen = 4096): string => {
    const trimmed = assertNonEmptyString(raw, fieldName, maxLen);
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new TypeError(`Campo '${fieldName}' deve ser uma URL http:// ou https:// válida.`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Campo '${fieldName}' apenas suporta URLs http:// ou https://.`);
    }
    return trimmed;
  };

  const validateMediaPayload = (raw: unknown): ExtractedMediaPayload => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new TypeError('Payload de captura inválido.');
    }
    const obj = raw as Record<string, unknown>;
    if (!Array.isArray(obj.images) || !Array.isArray(obj.videos)) {
      throw new TypeError('Payload de captura deve conter listas "images" e "videos".');
    }
    if (obj.images.length > 500 || obj.videos.length > 500) {
      throw new RangeError('Payload de captura excede o limite de 500 itens por lista.');
    }
    const postUrl = assertHttpUrl(obj.postUrl, 'postUrl', 2048);
    const author = typeof obj.author === 'string' && obj.author.trim() ? obj.author.trim().slice(0, 128) : 'post';
    const date = typeof obj.date === 'string' ? obj.date.slice(0, 128) : '';
    const text = typeof obj.text === 'string' ? obj.text.slice(0, 20_000) : '';

    const images: ExtractedMediaPayload['images'] = [];
    for (let idx = 0; idx < obj.images.length; idx++) {
      if (!Object.prototype.hasOwnProperty.call(obj.images, idx)) {
        throw new TypeError(`Payload images[${idx}] inválido.`);
      }
      const item: unknown = obj.images[idx];
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new TypeError(`Payload images[${idx}] inválido.`);
      }
      const img = item as Record<string, unknown>;
      images.push({
        url: assertHttpUrl(img.url, `images[${idx}].url`, 4096),
        width: typeof img.width === 'number' && Number.isFinite(img.width) ? img.width : 0,
        height: typeof img.height === 'number' && Number.isFinite(img.height) ? img.height : 0,
      });
    }

    const videos: ExtractedMediaPayload['videos'] = [];
    for (let idx = 0; idx < obj.videos.length; idx++) {
      if (!Object.prototype.hasOwnProperty.call(obj.videos, idx)) {
        throw new TypeError(`Payload videos[${idx}] inválido.`);
      }
      const item: unknown = obj.videos[idx];
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new TypeError(`Payload videos[${idx}] inválido.`);
      }
      const vid = item as Record<string, unknown>;
      const videoEntry: ExtractedMediaPayload['videos'][number] = {
        url: assertHttpUrl(vid.url, `videos[${idx}].url`, 4096),
      };
      if (typeof vid.quality === 'string' && vid.quality.trim()) {
        videoEntry.quality = vid.quality.trim().slice(0, 64);
      }
      if (
        vid.audioUrl !== undefined &&
        vid.audioUrl !== null &&
        !(typeof vid.audioUrl === 'string' && !vid.audioUrl.trim())
      ) {
        videoEntry.audioUrl = assertHttpUrl(vid.audioUrl, `videos[${idx}].audioUrl`, 4096);
      }
      if (typeof vid.mimeType === 'string' && vid.mimeType.trim()) {
        videoEntry.mimeType = vid.mimeType.trim().slice(0, 128);
      }
      videos.push(videoEntry);
    }

    return { postUrl, author, date, text, images, videos };
  };

  ipcMain.handle('media:list', () => ctx.mediaCapture.listCaptures());
  ipcMain.handle('media:ffmpeg-status', () => ctx.mediaCapture.isFfmpegAvailable());
  ipcMain.handle('media:cancel', () => {
    ctx.modules.assertPermission('media-capture', 'fs:write');
    const canceled = ctx.mediaCapture.cancelActiveDownload();
    if (canceled) {
      audit('media-capture', 'Captura cancelada', 'Operação de captura/FFmpeg cancelada pelo utilizador.', 'warning');
    }
    return { canceled };
  });
  ipcMain.handle('media:open-browser', (_e, url?: unknown) => {
    ctx.modules.assertPermission('media-capture', 'net:external');
    const validUrl = typeof url === 'string' && url.startsWith('https://') ? url : 'https://www.facebook.com';
    return ctx.captureBrowser.openSessionWindow(validUrl);
  });
  ipcMain.handle('media:capture-page', async (_e, rawOptions?: unknown) => {
    ctx.modules.assertPermission('media-capture', 'fs:write');
    const options = validateMediaOptions(rawOptions);
    const extracted = await ctx.captureBrowser.extractCurrentPage();
    if (!extracted.ok || !extracted.payload) {
      return { ok: false, error: extracted.error ?? 'Falha na extração da página.' };
    }
    try {
      const record = await ctx.tasks.runTask(
        'media-capture',
        `Captura de página (${extracted.payload.author || 'CAPFACE'})`,
        async (report) => {
          report(5, 'A iniciar captura da página...');
          const rec = await ctx.mediaCapture.downloadPublication(
            extracted.payload!,
            extracted.cookieHeader ?? '',
            (done, total, detail) => {
              const pct = detail?.percent ?? (total > 0 ? (done / total) * 100 : 100);
              report(pct, detail?.message ?? `Descarregados ${done}/${total} ficheiros`);
            },
            options
          );
          audit('media-capture', 'Captura de página concluída', `${rec.imageCount} img, ${rec.videoCount} vid.`);
          return rec;
        }
      );
      return { ok: true, record };
    } catch (err) {
      if (isMediaCanceledError(err)) {
        return { ok: false, canceled: true, error: 'Captura cancelada pelo utilizador.' };
      }
      throw err;
    }
  });
  ipcMain.handle('media:download-payload', async (_e, rawPayload: unknown, rawOptions?: unknown) => {
    ctx.modules.assertPermission('media-capture', 'fs:write');
    const payload = validateMediaPayload(rawPayload);
    const options = validateMediaOptions(rawOptions);
    try {
      return await ctx.tasks.runTask('media-capture', `Captura de media (${payload.author || 'post'})`, async (report) => {
        report(5, 'A iniciar captura de media...');
        const record = await ctx.mediaCapture.downloadPublication(
          payload,
          '',
          (done, total, detail) => {
            const pct = detail?.percent ?? (total > 0 ? (done / total) * 100 : 100);
            report(pct, detail?.message ?? `Descarregados ${done}/${total} ficheiros`);
          },
          options
        );
        audit('media-capture', 'Captura concluída', `${record.imageCount} imagens, ${record.videoCount} vídeos.`);
        return record;
      });
    } catch (err) {
      if (isMediaCanceledError(err)) {
        throw err instanceof MediaCaptureCanceledError
          ? err
          : new MediaCaptureCanceledError('Captura cancelada pelo utilizador.');
      }
      throw err;
    }
  });

  ipcMain.handle('sync:status', () => ctx.cloudSync.getStatus());
  ipcMain.handle('sync:export-encrypted', (_e, filePath: unknown, passphrase: unknown) => {
    const res = ctx.cloudSync.exportEncryptedBundle(
      assertSafeFilePath(filePath, 'filePath'),
      assertNonEmptyString(passphrase, 'passphrase', 256)
    );
    audit('cloud-sync', 'Pacote cifrado exportado', path.basename(res.filePath));
    return res;
  });
  ipcMain.handle('sync:import-encrypted', (_e, filePath: unknown, passphrase: unknown) => {
    const res = ctx.cloudSync.importEncryptedBundle(
      assertSafeFilePath(filePath, 'filePath'),
      assertNonEmptyString(passphrase, 'passphrase', 256)
    );
    audit('cloud-sync', 'Pacote cifrado importado', `${res.importedProjects} projetos, ${res.importedReports} relatórios.`);
    return res;
  });
  ipcMain.handle(
    'sync:push-remote',
    (_e, provider: unknown, remoteUrl: unknown, authToken: unknown, passphrase: unknown) => {
      const p = assertNonEmptyString(provider, 'provider', 32) as 'pocketbase' | 'supabase';
      if (p !== 'pocketbase' && p !== 'supabase') throw new Error('Provedor de sincronização inválido.');
      return ctx.cloudSync.pushToRemote(
        p,
        assertNonEmptyString(remoteUrl, 'remoteUrl', 1024),
        typeof authToken === 'string' ? authToken : '',
        assertNonEmptyString(passphrase, 'passphrase', 256)
      );
    }
  );

  ipcMain.handle('app:check-updates', () => {
    const settings = ctx.db.getSettings();
    return checkAppUpdates({
      feedUrl: settings.updateFeedUrl || undefined,
      token: ctx.vault.getSecret('GITHUB_UPDATE_TOKEN') ?? undefined,
    });
  });

  ipcMain.handle('app:install-update', () => {
    const settings = ctx.db.getSettings();
    return downloadAndApplyUpdate({
      feedUrl: settings.updateFeedUrl || undefined,
      token: ctx.vault.getSecret('GITHUB_UPDATE_TOKEN') ?? undefined,
      onProgress: (percent, message) => {
        const win = ctx.getWindow();
        if (win && !win.isDestroyed()) {
          win.webContents.send('app:update-progress', { percent, message });
        }
      },
    });
  });

  // --- Fase 4: Canivete Suíço Pro, MeuCCleaner, AvastClone & AStriansBase ---
  ipcMain.handle('toolkit:health', () => {
    ctx.modules.assertPermission('toolkit-canivete', 'fs:read');
    return getToolkitHealthReport();
  });
  ipcMain.handle('toolkit:disks', () => {
    ctx.modules.assertPermission('toolkit-canivete', 'fs:read');
    return getDiskSmartReport();
  });
  ipcMain.handle('toolkit:net-diag', () => {
    ctx.modules.assertPermission('toolkit-canivete', 'net:local');
    return runAdvancedNetDiag(ctx.adapter);
  });
  ipcMain.handle('toolkit:programs', () => {
    ctx.modules.assertPermission('toolkit-canivete', 'fs:read');
    return listInstalledPrograms();
  });
  ipcMain.handle('toolkit:drivers', () => {
    ctx.modules.assertPermission('toolkit-canivete', 'fs:read');
    return listDriversOrModules();
  });
  ipcMain.handle('toolkit:run', async (_e, action: unknown) => {
    ctx.modules.assertPermission('toolkit-canivete', 'fs:write');
    const act = assertNonEmptyString(action, 'action', 64);
    const reportsDir = path.join(app.getPath('downloads'), 'Nexus_Relatorios');
    return ctx.tasks.runTask('toolkit-canivete', `Canivete: ${act}`, async (report) => {
      report(30, `A executar módulo ${act}...`);
      const res = await runToolkitMaintenanceAction(act, ctx.adapter, reportsDir);
      audit('toolkit-canivete', `Ação executada: ${res.title}`, `${res.logs.length} passos (${res.durationMs} ms).`);
      return res;
    });
  });

  ipcMain.handle('sys:antitrack-scan', () => {
    ctx.modules.assertPermission('system-guard', 'fs:read');
    return scanAntiTrackTargets();
  });
  ipcMain.handle('sys:antitrack-clean', (_e, ids: unknown) => {
    ctx.modules.assertPermission('system-guard', 'fs:write');
    const valid = assertStringArray(ids, 'ids', 40);
    const res = cleanAntiTrackTargets(valid);
    audit('system-guard', 'Anti-Track executado', `${res.cleaned} itens removidos.`);
    return res;
  });
  ipcMain.handle('sys:eventlogs-list', () => {
    ctx.modules.assertPermission('system-guard', 'fs:read');
    return readSystemEventLogs();
  });
  ipcMain.handle('sys:orphans-scan', () => {
    ctx.modules.assertPermission('system-guard', 'fs:read');
    return scanSystemOrphans();
  });
  ipcMain.handle('sys:orphans-clean', (_e, paths: unknown) => {
    ctx.modules.assertPermission('system-guard', 'fs:write');
    const res = cleanSystemOrphans(assertStringArray(paths, 'paths', 200));
    audit('system-guard', 'Limpeza de órfãos', `${res.cleaned} ficheiros órfãos removidos.`);
    return res;
  });

  ipcMain.handle('sys:shields-status', () => ctx.shieldManager.getStatus());
  ipcMain.handle('sys:shields-toggle', (_e, key: unknown, enabled: unknown) => {
    ctx.modules.assertPermission('system-guard', 'fs:write');
    const k = assertNonEmptyString(key, 'key', 32) as 'fileShield' | 'webShield' | 'behaviorShield';
    if (k !== 'fileShield' && k !== 'webShield' && k !== 'behaviorShield') {
      throw new Error('Escudo desconhecido.');
    }
    const nextEnabled = assertOptionalBoolean(enabled, true);
    const status = ctx.shieldManager.toggleShield(k, nextEnabled);
    ctx.db.saveSettings({
      shields: {
        fileShield: status.fileShield,
        webShield: status.webShield,
        behaviorShield: status.behaviorShield,
      },
    });
    audit('system-guard', `Escudo ${k}`, nextEnabled ? 'Ativado' : 'Desativado');
    return status;
  });
  ipcMain.handle('sys:shields-update-defs', () => {
    ctx.modules.assertPermission('system-guard', 'net:external');
    return ctx.shieldManager.updateSignatures();
  });
  ipcMain.handle('sys:check-url', (_e, rawUrl: unknown) => {
    ctx.modules.assertPermission('system-guard', 'net:external');
    return inspectUrlSafety(assertNonEmptyString(rawUrl, 'url', 2048));
  });
  ipcMain.handle('sys:processes-list', () => {
    ctx.modules.assertPermission('system-guard', 'fs:read');
    return listActiveProcesses();
  });
  ipcMain.handle('sys:software-updates', (_e, rawOptions?: unknown) => {
    ctx.modules.assertPermission('system-guard', 'net:external');
    const opts: CheckSoftwareUpdatesOptions =
      rawOptions && typeof rawOptions === 'object' ? (rawOptions as CheckSoftwareUpdatesOptions) : {};
    return checkSoftwareUpdates(opts);
  });

  const resolveUserDataDir = () => ctx.userDataDir || app.getPath('userData');

  ipcMain.handle('host:dev-diagnosis', () => {
    ctx.modules.assertPermission('cloud-host', 'fs:read');
    return diagnoseDevEnvironment(resolveUserDataDir());
  });
  ipcMain.handle('host:binary-install', async (_e, tool: unknown) => {
    ctx.modules.assertPermission('cloud-host', 'fs:write');
    const valid = assertNonEmptyString(tool, 'tool', 32) as ExternalBinaryTool;
    if (valid !== 'cloudflared' && valid !== 'pocketbase') {
      throw new Error(`Binário não suportado: ${valid}`);
    }
    return ctx.tasks.runTask('cloud-host', `Instalar binário (${valid})`, async (report) => {
      report(30, `A descarregar ${valid} para pasta local...`);
      const res = await installBinary(valid, ctx.adapter, resolveUserDataDir());
      audit(
        'cloud-host',
        res.ok ? `Binário ${valid} instalado` : `Falha ao instalar ${valid}`,
        res.ok ? `${res.binaryPath} (${res.version ?? 'pronto'})` : (res.error ?? 'Erro desconhecido'),
        res.ok ? 'info' : 'error'
      );
      return res;
    });
  });
  ipcMain.handle('host:health-check', async (_e, id?: unknown) => {
    ctx.modules.assertPermission('cloud-host', 'net:local');
    if (typeof id === 'string' && id.trim()) {
      return ctx.hostEngine.checkProjectHealth(assertNonEmptyString(id, 'id', 64));
    }
    const autoRestart = Boolean(ctx.db.getSettings().hostAutoRestart);
    return ctx.hostEngine.checkAllRunningHealth({
      autoRestart,
      onAlert: async (ev) => {
        const title = ev.restarted ? 'Cloud Host: Auto-Restart Efetuado' : 'Cloud Host: Projeto Offline';
        const body = `${ev.name ?? ev.projectId} (:${ev.port ?? '?'}) — ${ev.error ?? 'Falha HTTP'}`;
        audit('cloud-host', title, body, ev.restarted ? 'warning' : 'error');
        await ctx.notifier.notify(title, body, ev.restarted ? 'warning' : 'error');
      },
    });
  });
  ipcMain.handle('host:env-templates', () => ENV_PRESET_TEMPLATES);
  ipcMain.handle('host:install-template', (_e, parentDir: unknown, templateId: unknown, name: unknown) => {
    ctx.modules.assertPermission('cloud-host', 'fs:write');
    const parent = assertSafeFilePath(parentDir, 'parentDir');
    const tpl = assertNonEmptyString(templateId, 'templateId', 64) as HostTemplateId;
    const projName = assertNonEmptyString(name, 'name', 64);
    const createdDir = scaffoldProjectTemplate(parent, tpl, projName);
    const project = ctx.hostEngine.addProject(createdDir);
    audit('cloud-host', 'Template instalado', `${project.name} (${tpl}) em ${createdDir}`);
    return project;
  });
  ipcMain.handle('host:tunnel-status', () => ctx.tunnelManager.getStatus());
  ipcMain.handle('host:tunnel-start', (_e, projectId: unknown, port: unknown) => {
    ctx.modules.assertPermission('cloud-host', 'net:external');
    return ctx.tunnelManager.startTunnel(assertNonEmptyString(projectId, 'projectId', 64), Number(port) || 3000);
  });
  ipcMain.handle('host:tunnel-stop', () => {
    ctx.tunnelManager.stopTunnel();
    return ctx.tunnelManager.getStatus();
  });
  ipcMain.handle('host:pocketbase-status', () => ctx.pocketbaseManager.getStatus());
  ipcMain.handle('host:pocketbase-start', () => {
    ctx.modules.assertPermission('cloud-host', 'sidecar:spawn');
    return ctx.pocketbaseManager.start();
  });
  ipcMain.handle('host:pocketbase-stop', () => ctx.pocketbaseManager.stop());

  ipcMain.handle('db:list-tables', () => {
    ctx.modules.assertPermission('cloud-host', 'fs:read');
    return ctx.db.listTables();
  });
  ipcMain.handle('db:query-table', (_e, table: unknown, limit?: unknown) => {
    ctx.modules.assertPermission('cloud-host', 'fs:read');
    return ctx.db.queryTable(assertNonEmptyString(table, 'table', 64), typeof limit === 'number' ? limit : 40);
  });
  ipcMain.handle('db:prune', (_e, rawOptions?: unknown) => {
    ctx.modules.assertPermission('cloud-host', 'fs:write');
    const opts =
      typeof rawOptions === 'object' && rawOptions !== null && !Array.isArray(rawOptions)
        ? (rawOptions as Record<string, unknown>)
        : {};
    const keepAuditLogs = typeof opts.keepAuditLogs === 'number' ? opts.keepAuditLogs : undefined;
    const keepTaskDays = typeof opts.keepTaskDays === 'number' ? opts.keepTaskDays : undefined;
    const res = ctx.db.pruneOldRecords({ keepAuditLogs, keepTaskDays });
    audit(
      'cloud-host',
      'Retenção e otimização SQLite',
      `${res.deletedAuditLogs} logs antigos e ${res.deletedTasks} tarefas arquivadas removidas.`
    );
    return res;
  });

  ipcMain.handle('media:download-url', async (_e, url: unknown, rawOptions?: unknown) => {
    ctx.modules.assertPermission('media-capture', 'fs:write');
    const valid = assertHttpUrl(url, 'url', 2048);
    const options = validateMediaOptions(rawOptions);
    const labelHost = new URL(valid).hostname || 'URL';
    return ctx.tasks.runTask('media-capture', `Download direto (${labelHost})`, async (report) => {
      report(5, `A analisar URL direta (${labelHost})...`);
      const record = await ctx.mediaCapture.downloadDirectUrl(
        valid,
        (done, total, detail) => {
          const pct = detail?.percent ?? (total > 0 ? (done / total) * 100 : 100);
          report(pct, detail?.message ?? `Descarregados ${done}/${total} ficheiros`);
        },
        options
      );
      audit('media-capture', 'Extração direta de URL', `${record.author}: ${record.imageCount} img, ${record.videoCount} vid.`);
      return record;
    });
  });
  ipcMain.handle('media:extract-audio', async (_e, targetPath: unknown, format?: unknown) => {
    ctx.modules.assertPermission('media-capture', 'fs:write');
    const validPath = assertSafeFilePath(targetPath, 'targetPath');
    const fmt = validateMediaFormat(format, 'mp3');
    return ctx.tasks.runTask('media-capture', `Extração de Áudio (${fmt.toUpperCase()})`, async (report) => {
      report(15, `A extrair faixa de áudio (${fmt.toUpperCase()}) via FFmpeg...`);
      const res = await ctx.mediaCapture.extractAudio(validPath, {
        format: fmt,
        onProgress: (ev) => report(ev.percent, ev.message),
      });
      audit('media-capture', 'Áudio extraído via FFmpeg', path.basename(res.outputPath));
      return res;
    });
  });
  ipcMain.handle('media:merge-streams', async (_e, videoPath: unknown, audioPath: unknown, outputPath?: unknown) => {
    ctx.modules.assertPermission('media-capture', 'fs:write');
    const validVideo = assertSafeFilePath(videoPath, 'videoPath');
    const validAudio = assertSafeFilePath(audioPath, 'audioPath');
    const validOut = outputPath !== undefined && outputPath !== null ? assertSafeFilePath(outputPath, 'outputPath') : undefined;
    return ctx.tasks.runTask('media-capture', 'Fusão Vídeo + Áudio (FFmpeg)', async (report) => {
      report(15, 'A fundir vídeo e áudio via FFmpeg...');
      const res = await ctx.mediaCapture.mergeVideoAndAudio(validVideo, validAudio, {
        outputPath: validOut,
        onProgress: (ev) => report(ev.percent, ev.message),
      });
      audit('media-capture', 'Fluxos fundidos via FFmpeg', path.basename(res.outputPath));
      return res;
    });
  });
  ipcMain.handle('media:delete', (_e, id: unknown) => {
    ctx.modules.assertPermission('media-capture', 'fs:write');
    ctx.mediaCapture.deleteCapture(assertNonEmptyString(id, 'id', 64));
    return true;
  });
  ipcMain.handle('media:clear', () => {
    ctx.modules.assertPermission('media-capture', 'fs:write');
    ctx.mediaCapture.clearCaptures();
    return true;
  });
  ipcMain.handle('media:open-folder', async (_e, dirPath: unknown) => {
    const valid = assertSafeFilePath(dirPath, 'dirPath');
    await shell.openPath(valid);
    return true;
  });
  ipcMain.handle('media:export-report', () => {
    ctx.modules.assertPermission('media-capture', 'fs:write');
    return ctx.mediaCapture.exportForensicReportHtml();
  });
}
