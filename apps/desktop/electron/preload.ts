import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  AIRequest,
  AppSettings,
  CheckSoftwareUpdatesOptions,
  ExtractedMediaPayload,
  HostedHealthCheckResult,
  HostedProject,
  HostTemplateId,
  MediaAudioFormat,
  MediaCaptureDownloadOptions,
  MediaCaptureRecord,
  MediaExtractAudioResult,
  MediaMergeStreamsResult,
  NexusEventMap,
  RadarComparisonResult,
  RadarReport,
  RadarScanOptions,
  ReCommandName,
  ReportsOverview,
  SoftwareUpdatesResult,
  VoiceEngine,
  VoiceEnvironmentStatus,
} from '@nexus/contracts';
import type { EnvPair } from '@nexus/host-engines';
import type { InstallerRunOptions, InstallerRunResult, InstallerSystemInfo } from './installerIpc.js';
import type { UpdateCheckResult, UpdateDownloadResult } from './updater.js';

function subscribe<K extends keyof NexusEventMap>(
  channel: K,
  callback: (payload: NexusEventMap[K]) => void
): () => void {
  const handler = (_event: IpcRendererEvent, payload: NexusEventMap[K]) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const nexusApi = {
  // Sistema & Estado
  getSystemStats: () => ipcRenderer.invoke('core:system-stats'),
  getModules: () => ipcRenderer.invoke('core:modules'),
  getTasks: () => ipcRenderer.invoke('core:tasks'),
  getAuditLogs: (limit?: number) => ipcRenderer.invoke('core:audit-logs', limit),
  clearAuditLogs: () => ipcRenderer.invoke('core:clear-audit-logs'),
  exportSupportBundle: () =>
    ipcRenderer.invoke('core:export-support-bundle') as Promise<{
      ok: boolean;
      canceled?: boolean;
      filePath?: string;
    }>,
  getSettings: () => ipcRenderer.invoke('core:get-settings'),
  saveSettings: (next: Partial<AppSettings>) => ipcRenderer.invoke('core:save-settings', next),

  // Cofre de Segredos
  vaultStatus: () => ipcRenderer.invoke('vault:status'),
  vaultSetSecret: (key: string, value: string) => ipcRenderer.invoke('vault:set-secret', key, value),

  // AI Gateway
  askAI: (request: AIRequest) => ipcRenderer.invoke('ai:generate', request),

  // Migração Legada
  previewLegacyMigration: (rootDir?: string) => ipcRenderer.invoke('migration:preview', rootDir),
  runLegacyMigration: (rootDir?: string) => ipcRenderer.invoke('migration:run', rootDir),

  // Diálogos nativos
  selectFile: (title?: string) => ipcRenderer.invoke('dialog:select-file', title),
  selectFolder: (title?: string) => ipcRenderer.invoke('dialog:select-folder', title),
  openExternalUrl: (url: string) => ipcRenderer.invoke('shell:open-external', url),

  // Sistema & Proteção
  analyzeCleanTargets: () => ipcRenderer.invoke('sys:clean-analyze'),
  cleanTargets: (ids: string[]) => ipcRenderer.invoke('sys:clean-run', ids),
  findDuplicates: (dirPath: string, minSizeKb?: number) => ipcRenderer.invoke('sys:duplicates', dirPath, minSizeKb),
  deleteFile: (filePath: string) => ipcRenderer.invoke('sys:delete-file', filePath),
  shredFile: (filePath: string) => ipcRenderer.invoke('sys:shred-file', filePath),
  runScan: (targetPath?: string) => ipcRenderer.invoke('sys:scan-run', targetPath),
  cancelScan: () => ipcRenderer.invoke('sys:scan-cancel'),
  inspectNetwork: () => ipcRenderer.invoke('sys:network-inspect'),
  listQuarantine: () => ipcRenderer.invoke('sys:quarantine-list'),
  quarantineFile: (filePath: string) => ipcRenderer.invoke('sys:quarantine-add', filePath),
  restoreQuarantine: (id: string) => ipcRenderer.invoke('sys:quarantine-restore', id),
  deleteQuarantine: (id: string) => ipcRenderer.invoke('sys:quarantine-delete', id),
  listAutostart: () => ipcRenderer.invoke('sys:autostart-list'),
  removeAutostart: (name: string, location: string) => ipcRenderer.invoke('sys:autostart-remove', name, location),
  emptyTrash: () => ipcRenderer.invoke('sys:empty-trash'),

  // Cloud & Dev Host
  listHostedProjects: () => ipcRenderer.invoke('host:list'),
  addHostedProject: (folderPath: string) => ipcRenderer.invoke('host:add', folderPath),
  removeHostedProject: (id: string) => ipcRenderer.invoke('host:remove', id),
  startHostedProject: (id: string) => ipcRenderer.invoke('host:start', id),
  stopHostedProject: (id: string) => ipcRenderer.invoke('host:stop', id),
  buildHostedProject: (id: string) => ipcRenderer.invoke('host:build', id),
  getHostMetrics: () => ipcRenderer.invoke('host:metrics'),
  readProjectEnv: (projectPath: string) => ipcRenderer.invoke('host:env-read', projectPath),
  writeProjectEnv: (projectPath: string, pairs: EnvPair[]) => ipcRenderer.invoke('host:env-write', projectPath, pairs),
  listBackups: () => ipcRenderer.invoke('host:backups-list'),
  verifyBackup: (id: string) =>
    ipcRenderer.invoke('host:backup-verify', id) as Promise<{ success: true; entryCount: number }>,
  restoreBackup: (id: string, destinationParent: string) =>
    ipcRenderer.invoke('host:backup-restore', id, destinationParent) as Promise<{
      success: true;
      restorePath: string;
      entryCount: number;
    }>,
  createBackup: (projectPath: string, projectName: string) => ipcRenderer.invoke('host:backup-create', projectPath, projectName),
  deleteBackup: (id: string) => ipcRenderer.invoke('host:backup-delete', id),

  // Eventos em tempo real
  onTaskUpdated: (cb: (payload: NexusEventMap['task:updated']) => void) => subscribe('task:updated', cb),
  onHostLog: (cb: (payload: NexusEventMap['host:log']) => void) => subscribe('host:log', cb),
  onAuditLogged: (cb: (payload: NexusEventMap['audit:logged']) => void) => subscribe('audit:logged', cb),

  // Fase 2: RE Studio, Estúdio de Voz, RadarInvest & Scheduler
  reStatus: () => ipcRenderer.invoke('re:status'),
  reRun: (command: ReCommandName, targetPath?: string) => ipcRenderer.invoke('re:run', command, targetPath),

  voiceStatus: () => ipcRenderer.invoke('voice:status'),
  voiceEnvStatus: () => ipcRenderer.invoke('voice:env-status') as Promise<VoiceEnvironmentStatus>,
  voiceSetupVenv: () =>
    ipcRenderer.invoke('voice:setup-venv') as Promise<{ ok: boolean; pythonPath?: string; error?: string }>,
  vocalisTranscribe: (payload: {
    audioBase64?: string;
    filePath?: string;
    mimeType?: string;
    language?: string;
  }) =>
    ipcRenderer.invoke('vocalis:transcribe', payload) as Promise<{
      ok: boolean;
      text?: string;
      engine?: string;
      error?: string;
    }>,
  voiceList: () => ipcRenderer.invoke('voice:list'),
  voiceReadAudio: (id: string) => ipcRenderer.invoke('voice:read-audio', id),
  voiceDelete: (id: string) => ipcRenderer.invoke('voice:delete', id),
  voiceSynthesize: (payload: {
    engine: VoiceEngine;
    voiceName: string;
    text: string;
    samplePath: string;
    refText?: string;
  }) => ipcRenderer.invoke('voice:synthesize', payload),

  investList: () => ipcRenderer.invoke('invest:list'),
  investCompare: (baseline: RadarReport, target: RadarReport) =>
    ipcRenderer.invoke('invest:compare', baseline, target) as Promise<RadarComparisonResult>,
  investRunScan: (focusTopic?: string, options?: RadarScanOptions) =>
    ipcRenderer.invoke('invest:scan', focusTopic, options),

  schedulerList: () => ipcRenderer.invoke('scheduler:list'),
  schedulerToggle: (id: string, enabled: boolean) => ipcRenderer.invoke('scheduler:toggle', id, enabled),
  schedulerUpdate: (id: string, patch: { intervalMinutes?: number; enabled?: boolean }) =>
    ipcRenderer.invoke('scheduler:update', id, patch),
  schedulerRunNow: (id: string) => ipcRenderer.invoke('scheduler:run-now', id),
  reportsOverview: () => ipcRenderer.invoke('reports:overview') as Promise<ReportsOverview>,

  // Fase 3: Media Capture, Cloud Sync, External AV & Updater
  selectSaveFile: (defaultName: string) => ipcRenderer.invoke('dialog:save-file', defaultName),
  externalAvStatus: () => ipcRenderer.invoke('sys:external-av-status'),
  runClamScan: (targetPath: string) => ipcRenderer.invoke('sys:clamscan', targetPath),

  mediaList: () => ipcRenderer.invoke('media:list') as Promise<MediaCaptureRecord[]>,
  mediaFfmpegStatus: () => ipcRenderer.invoke('media:ffmpeg-status') as Promise<boolean>,
  mediaCancel: () => ipcRenderer.invoke('media:cancel') as Promise<{ canceled: boolean }>,
  mediaOpenBrowser: (url?: string) => ipcRenderer.invoke('media:open-browser', url) as Promise<{ opened: boolean }>,
  mediaCapturePage: (options?: MediaCaptureDownloadOptions) =>
    ipcRenderer.invoke('media:capture-page', options) as Promise<{
      ok: boolean;
      canceled?: boolean;
      error?: string;
      record?: MediaCaptureRecord;
    }>,
  mediaDownloadPayload: (payload: ExtractedMediaPayload) =>
    ipcRenderer.invoke('media:download-payload', payload) as Promise<MediaCaptureRecord>,

  syncStatus: () => ipcRenderer.invoke('sync:status'),
  syncExportEncrypted: (filePath: string, passphrase: string) =>
    ipcRenderer.invoke('sync:export-encrypted', filePath, passphrase),
  syncImportEncrypted: (filePath: string, passphrase: string) =>
    ipcRenderer.invoke('sync:import-encrypted', filePath, passphrase),
  syncPushRemote: (provider: 'pocketbase' | 'supabase', remoteUrl: string, authToken: string, passphrase: string) =>
    ipcRenderer.invoke('sync:push-remote', provider, remoteUrl, authToken, passphrase),

  checkUpdates: () => ipcRenderer.invoke('app:check-updates') as Promise<UpdateCheckResult>,
  installUpdate: () => ipcRenderer.invoke('app:install-update') as Promise<UpdateDownloadResult>,
  onUpdateStatus: (cb: (payload: UpdateCheckResult) => void): (() => void) => {
    const handler = (_e: IpcRendererEvent, payload: UpdateCheckResult) => cb(payload);
    ipcRenderer.on('app:update-status', handler);
    return () => {
      ipcRenderer.removeListener('app:update-status', handler);
    };
  },
  onUpdateProgress: (cb: (payload: { percent: number; message: string }) => void): (() => void) => {
    const handler = (_e: IpcRendererEvent, payload: { percent: number; message: string }) => cb(payload);
    ipcRenderer.on('app:update-progress', handler);
    return () => {
      ipcRenderer.removeListener('app:update-progress', handler);
    };
  },

  // Eventos adicionais
  onSecurityThreat: (cb: (payload: NexusEventMap['security:threat']) => void) => subscribe('security:threat', cb),

  // Canivete Suíço Pro
  toolkitHealth: () => ipcRenderer.invoke('toolkit:health'),
  toolkitDisks: () => ipcRenderer.invoke('toolkit:disks'),
  toolkitNetDiag: () => ipcRenderer.invoke('toolkit:net-diag'),
  toolkitPrograms: () => ipcRenderer.invoke('toolkit:programs'),
  toolkitDrivers: () => ipcRenderer.invoke('toolkit:drivers'),
  toolkitRun: (action: string) => ipcRenderer.invoke('toolkit:run', action),

  // MeuCCleaner & AvastClone extras
  antiTrackScan: () => ipcRenderer.invoke('sys:antitrack-scan'),
  antiTrackClean: (ids: string[]) => ipcRenderer.invoke('sys:antitrack-clean', ids),
  eventLogsList: () => ipcRenderer.invoke('sys:eventlogs-list'),
  orphansScan: () => ipcRenderer.invoke('sys:orphans-scan'),
  orphansClean: (paths: string[]) => ipcRenderer.invoke('sys:orphans-clean', paths),
  shieldsStatus: () => ipcRenderer.invoke('sys:shields-status'),
  shieldsToggle: (key: 'fileShield' | 'webShield' | 'behaviorShield', enabled: boolean) =>
    ipcRenderer.invoke('sys:shields-toggle', key, enabled),
  shieldsUpdateDefs: () => ipcRenderer.invoke('sys:shields-update-defs'),
  checkUrlSafety: (url: string) => ipcRenderer.invoke('sys:check-url', url),
  listActiveProcesses: () => ipcRenderer.invoke('sys:processes-list'),
  checkSoftwareUpdates: (options?: CheckSoftwareUpdatesOptions) =>
    ipcRenderer.invoke('sys:software-updates', options) as Promise<SoftwareUpdatesResult>,

  // AStriansBase extras (Dev Diagnosis, Templates, Tunnels, PocketBase, SQLite Browser)
  hostDevDiagnosis: () => ipcRenderer.invoke('host:dev-diagnosis'),
  hostBinaryInstall: (tool: 'cloudflared' | 'pocketbase') =>
    ipcRenderer.invoke('host:binary-install', tool) as Promise<{
      ok: boolean;
      binaryPath?: string;
      version?: string;
      error?: string;
    }>,
  hostCheckHealth: (id?: string) =>
    ipcRenderer.invoke('host:health-check', id) as Promise<
      HostedHealthCheckResult[] | { ok: boolean; statusCode?: number; latencyMs?: number; error?: string }
    >,
  hostEnvTemplates: () => ipcRenderer.invoke('host:env-templates'),
  hostInstallTemplate: (parentDir: string, templateId: HostTemplateId, name: string) =>
    ipcRenderer.invoke('host:install-template', parentDir, templateId, name),
  hostTunnelStatus: () => ipcRenderer.invoke('host:tunnel-status'),
  hostTunnelStart: (projectId: string, port: number) => ipcRenderer.invoke('host:tunnel-start', projectId, port),
  hostTunnelStop: () => ipcRenderer.invoke('host:tunnel-stop'),
  hostPocketBaseStatus: () => ipcRenderer.invoke('host:pocketbase-status'),
  hostPocketBaseStart: () => ipcRenderer.invoke('host:pocketbase-start'),
  hostPocketBaseStop: () => ipcRenderer.invoke('host:pocketbase-stop'),
  dbListTables: () => ipcRenderer.invoke('db:list-tables'),
  dbQueryTable: (table: string, limit?: number) => ipcRenderer.invoke('db:query-table', table, limit),
  dbPrune: (options?: { keepAuditLogs?: number; keepTaskDays?: number }) =>
    ipcRenderer.invoke('db:prune', options) as Promise<{ deletedAuditLogs: number; deletedTasks: number }>,

  // CAPFACE extras
  mediaDownloadUrl: (url: string, options?: MediaCaptureDownloadOptions) =>
    ipcRenderer.invoke('media:download-url', url, options) as Promise<MediaCaptureRecord>,
  mediaExtractAudio: (targetPath: string, format?: MediaAudioFormat) =>
    ipcRenderer.invoke('media:extract-audio', targetPath, format) as Promise<MediaExtractAudioResult>,
  mediaMergeStreams: (videoPath: string, audioPath: string, outputPath?: string) =>
    ipcRenderer.invoke('media:merge-streams', videoPath, audioPath, outputPath) as Promise<MediaMergeStreamsResult>,
  mediaDelete: (id: string) => ipcRenderer.invoke('media:delete', id),
  mediaClear: () => ipcRenderer.invoke('media:clear'),
  mediaOpenFolder: (dirPath: string) => ipcRenderer.invoke('media:open-folder', dirPath),
  mediaExportReport: () => ipcRenderer.invoke('media:export-report'),

  // Instalador gráfico nativo
  installerInspect: () => ipcRenderer.invoke('installer:inspect') as Promise<InstallerSystemInfo>,
  installerChooseDir: (currentDir?: string) =>
    ipcRenderer.invoke('installer:choose-dir', currentDir) as Promise<string | null>,
  installerRun: (options: InstallerRunOptions) =>
    ipcRenderer.invoke('installer:run', options) as Promise<InstallerRunResult>,
  installerUninstall: () =>
    ipcRenderer.invoke('installer:uninstall') as Promise<{ ok: boolean; message: string }>,
  installerLaunch: (executablePath: string) =>
    ipcRenderer.invoke('installer:launch-installed', executablePath) as Promise<boolean>,
  installerClose: () => ipcRenderer.invoke('installer:close') as Promise<boolean>,
  onInstallerProgress: (cb: (payload: { percent: number; message: string }) => void): (() => void) => {
    const handler = (_e: IpcRendererEvent, payload: { percent: number; message: string }) => cb(payload);
    ipcRenderer.on('installer:progress', handler);
    return () => {
      ipcRenderer.removeListener('installer:progress', handler);
    };
  },
};

export type NexusApi = typeof nexusApi;

contextBridge.exposeInMainWorld('nexus', nexusApi);
