import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  AIRequest,
  AIResponse,
  AntiTrackItem,
  AppSettings,
  AuditLogEntry,
  BackupEntry,
  CheckSoftwareUpdatesOptions,
  ClamScanResult,
  CleanResult,
  CleanTarget,
  DevToolStatus,
  DuplicateGroup,
  ExternalAvStatus,
  ExtractedMediaPayload,
  HostedHealthCheckResult,
  HostedProject,
  HostTemplateId,
  LegacyMigrationPreview,
  LegacyMigrationResult,
  MediaAudioFormat,
  MediaCaptureDownloadOptions,
  MediaCaptureRecord,
  MediaExtractAudioResult,
  MediaMergeStreamsResult,
  ModuleManifest,
  NetworkInspectionResult,
  NexusEventMap,
  OrphanEntry,
  PocketBaseStatus,
  ProcessInfo,
  QuarantineItem,
  ReAnalysisResult,
  ReCommandName,
  ReportsOverview,
  ScanSummary,
  ScheduledJob,
  ShieldStatus,
  ShredResult,
  SoftwareUpdatesResult,
  SqliteTablePreview,
  SyncStatus,
  SystemEventLogEntry,
  SystemStats,
  TaskRecord,
  ToolkitActionResult,
  ToolkitDiskInfo,
  ToolkitDriverEntry,
  ToolkitHealthReport,
  ToolkitNetDiagResult,
  ToolkitProgramEntry,
  TunnelInfo,
  UrlCheckResult,
  VoiceEngine,
  VoiceEnvironmentStatus,
  VoiceGenerationRecord,
  WafMetrics,
} from '@nexus/contracts';
import type { EnvPair, EnvPresetTemplate } from '@nexus/host-engines';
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
  getSystemStats: () => ipcRenderer.invoke('core:system-stats') as Promise<SystemStats>,
  getModules: () => ipcRenderer.invoke('core:modules') as Promise<Array<ModuleManifest & { enabled: boolean }>>,
  getTasks: () => ipcRenderer.invoke('core:tasks') as Promise<TaskRecord[]>,
  getAuditLogs: (limit?: number) => ipcRenderer.invoke('core:audit-logs', limit) as Promise<AuditLogEntry[]>,
  clearAuditLogs: () => ipcRenderer.invoke('core:clear-audit-logs') as Promise<{ success: boolean }>,
  exportSupportBundle: () =>
    ipcRenderer.invoke('core:export-support-bundle') as Promise<{
      ok: boolean;
      canceled?: boolean;
      filePath?: string;
    }>,
  getSettings: () => ipcRenderer.invoke('core:get-settings') as Promise<AppSettings>,
  saveSettings: (next: Partial<AppSettings>) => ipcRenderer.invoke('core:save-settings', next) as Promise<AppSettings>,

  // Cofre de Segredos
  vaultStatus: () =>
    ipcRenderer.invoke('vault:status') as Promise<{ osEncryptionAvailable: boolean; configuredKeys: string[] }>,
  vaultSetSecret: (key: string, value: string) =>
    ipcRenderer.invoke('vault:set-secret', key, value) as Promise<{ success: boolean }>,

  // AI Gateway
  askAI: (request: AIRequest) => ipcRenderer.invoke('ai:generate', request) as Promise<AIResponse>,

  // Migração Legada
  previewLegacyMigration: (rootDir?: string) =>
    ipcRenderer.invoke('migration:preview', rootDir) as Promise<LegacyMigrationPreview>,
  runLegacyMigration: (rootDir?: string) =>
    ipcRenderer.invoke('migration:run', rootDir) as Promise<LegacyMigrationResult>,

  // Diálogos nativos
  selectFile: (title?: string) => ipcRenderer.invoke('dialog:select-file', title) as Promise<string | null>,
  selectFolder: (title?: string) => ipcRenderer.invoke('dialog:select-folder', title) as Promise<string | null>,
  openExternalUrl: (url: string) => ipcRenderer.invoke('shell:open-external', url) as Promise<boolean>,

  // Sistema & Proteção
  analyzeCleanTargets: () => ipcRenderer.invoke('sys:clean-analyze') as Promise<CleanTarget[]>,
  cleanTargets: (ids: string[]) => ipcRenderer.invoke('sys:clean-run', ids) as Promise<CleanResult>,
  findDuplicates: (dirPath: string, minSizeKb?: number) =>
    ipcRenderer.invoke('sys:duplicates', dirPath, minSizeKb) as Promise<DuplicateGroup[]>,
  deleteFile: (filePath: string) =>
    ipcRenderer.invoke('sys:delete-file', filePath) as Promise<{ success: boolean; error?: string }>,
  shredFile: (filePath: string) => ipcRenderer.invoke('sys:shred-file', filePath) as Promise<ShredResult>,
  runScan: (targetPath?: string) => ipcRenderer.invoke('sys:scan-run', targetPath) as Promise<ScanSummary>,
  cancelScan: () => ipcRenderer.invoke('sys:scan-cancel') as Promise<boolean>,
  inspectNetwork: () => ipcRenderer.invoke('sys:network-inspect') as Promise<NetworkInspectionResult>,
  listQuarantine: () => ipcRenderer.invoke('sys:quarantine-list') as Promise<QuarantineItem[]>,
  quarantineFile: (filePath: string) =>
    ipcRenderer.invoke('sys:quarantine-add', filePath) as Promise<{
      success: boolean;
      item?: QuarantineItem;
      error?: string;
    }>,
  restoreQuarantine: (id: string) =>
    ipcRenderer.invoke('sys:quarantine-restore', id) as Promise<{
      success: boolean;
      item?: QuarantineItem;
      error?: string;
    }>,
  deleteQuarantine: (id: string) =>
    ipcRenderer.invoke('sys:quarantine-delete', id) as Promise<{ success: boolean; error?: string }>,
  listAutostart: () =>
    ipcRenderer.invoke('sys:autostart-list') as Promise<
      Array<{ name: string; command: string; location: string; removable: boolean }>
    >,
  removeAutostart: (name: string, location: string) =>
    ipcRenderer.invoke('sys:autostart-remove', name, location) as Promise<{ success: boolean; error?: string }>,
  emptyTrash: () => ipcRenderer.invoke('sys:empty-trash') as Promise<{ success: boolean; error?: string }>,

  // Cloud & Dev Host
  listHostedProjects: () => ipcRenderer.invoke('host:list') as Promise<HostedProject[]>,
  addHostedProject: (folderPath: string) => ipcRenderer.invoke('host:add', folderPath) as Promise<HostedProject>,
  removeHostedProject: (id: string) => ipcRenderer.invoke('host:remove', id) as Promise<{ success: boolean }>,
  startHostedProject: (id: string) =>
    ipcRenderer.invoke('host:start', id) as Promise<{ success: boolean; url?: string; error?: string }>,
  stopHostedProject: (id: string) => ipcRenderer.invoke('host:stop', id) as Promise<{ success: boolean }>,
  buildHostedProject: (id: string) =>
    ipcRenderer.invoke('host:build', id) as Promise<{
      success: boolean;
      durationMs: number;
      output?: string;
      error?: string;
    }>,
  getHostMetrics: () => ipcRenderer.invoke('host:metrics') as Promise<WafMetrics>,
  readProjectEnv: (projectPath: string) => ipcRenderer.invoke('host:env-read', projectPath) as Promise<EnvPair[]>,
  writeProjectEnv: (projectPath: string, pairs: EnvPair[]) =>
    ipcRenderer.invoke('host:env-write', projectPath, pairs) as Promise<{ success: boolean }>,
  listBackups: () => ipcRenderer.invoke('host:backups-list') as Promise<BackupEntry[]>,
  verifyBackup: (id: string) =>
    ipcRenderer.invoke('host:backup-verify', id) as Promise<{ success: true; entryCount: number }>,
  restoreBackup: (id: string, destinationParent: string) =>
    ipcRenderer.invoke('host:backup-restore', id, destinationParent) as Promise<{
      success: true;
      restorePath: string;
      entryCount: number;
    }>,
  createBackup: (projectPath: string, projectName: string) =>
    ipcRenderer.invoke('host:backup-create', projectPath, projectName) as Promise<BackupEntry>,
  deleteBackup: (id: string) => ipcRenderer.invoke('host:backup-delete', id) as Promise<{ success: boolean }>,

  // Eventos em tempo real
  onTaskUpdated: (cb: (payload: NexusEventMap['task:updated']) => void) => subscribe('task:updated', cb),
  onHostLog: (cb: (payload: NexusEventMap['host:log']) => void) => subscribe('host:log', cb),
  onAuditLogged: (cb: (payload: NexusEventMap['audit:logged']) => void) => subscribe('audit:logged', cb),

  // Fase 2: RE Studio, Estúdio de Voz & Scheduler
  reStatus: () =>
    ipcRenderer.invoke('re:status') as Promise<{ available: boolean; reaRootPath: string; reason?: string }>,
  reRun: (command: ReCommandName, targetPath?: string) =>
    ipcRenderer.invoke('re:run', command, targetPath) as Promise<ReAnalysisResult>,

  voiceStatus: () =>
    ipcRenderer.invoke('voice:status') as Promise<{
      running: boolean;
      dependencies?: Record<string, boolean>;
      secrets?: Record<string, boolean>;
      error?: string;
    }>,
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
  voiceList: () => ipcRenderer.invoke('voice:list') as Promise<VoiceGenerationRecord[]>,
  voiceReadAudio: (id: string) =>
    ipcRenderer.invoke('voice:read-audio', id) as Promise<{ ok: boolean; dataUrl?: string; error?: string }>,
  voiceDelete: (id: string) => ipcRenderer.invoke('voice:delete', id) as Promise<{ ok: boolean }>,
  voiceSynthesize: (payload: {
    engine: VoiceEngine;
    voiceName: string;
    text: string;
    samplePath: string;
    refText?: string;
  }) =>
    ipcRenderer.invoke('voice:synthesize', payload) as Promise<{
      ok: boolean;
      record?: VoiceGenerationRecord;
      error?: string;
    }>,

  schedulerList: () => ipcRenderer.invoke('scheduler:list') as Promise<ScheduledJob[]>,
  schedulerToggle: (id: string, enabled: boolean) =>
    ipcRenderer.invoke('scheduler:toggle', id, enabled) as Promise<ScheduledJob | null>,
  schedulerUpdate: (id: string, patch: { intervalMinutes?: number; enabled?: boolean }) =>
    ipcRenderer.invoke('scheduler:update', id, patch) as Promise<ScheduledJob | null>,
  schedulerRunNow: (id: string) =>
    ipcRenderer.invoke('scheduler:run-now', id) as Promise<{ ok: boolean; error?: string }>,
  reportsOverview: () => ipcRenderer.invoke('reports:overview') as Promise<ReportsOverview>,

  // Fase 3: Media Capture, Cloud Sync, External AV & Updater
  selectSaveFile: (defaultName: string) =>
    ipcRenderer.invoke('dialog:save-file', defaultName) as Promise<string | null>,
  externalAvStatus: () => ipcRenderer.invoke('sys:external-av-status') as Promise<ExternalAvStatus>,
  runClamScan: (targetPath: string) => ipcRenderer.invoke('sys:clamscan', targetPath) as Promise<ClamScanResult>,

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

  syncStatus: () => ipcRenderer.invoke('sync:status') as Promise<SyncStatus>,
  syncExportEncrypted: (filePath: string, passphrase: string) =>
    ipcRenderer.invoke('sync:export-encrypted', filePath, passphrase) as Promise<{ ok: boolean; filePath: string }>,
  syncImportEncrypted: (filePath: string, passphrase: string) =>
    ipcRenderer.invoke('sync:import-encrypted', filePath, passphrase) as Promise<{
      ok: boolean;
      importedProjects: number;
      importedReports: number;
    }>,
  syncPushRemote: (provider: 'pocketbase' | 'supabase', remoteUrl: string, authToken: string, passphrase: string) =>
    ipcRenderer.invoke('sync:push-remote', provider, remoteUrl, authToken, passphrase) as Promise<SyncStatus>,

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
  toolkitHealth: () => ipcRenderer.invoke('toolkit:health') as Promise<ToolkitHealthReport>,
  toolkitDisks: () => ipcRenderer.invoke('toolkit:disks') as Promise<ToolkitDiskInfo[]>,
  toolkitNetDiag: () => ipcRenderer.invoke('toolkit:net-diag') as Promise<ToolkitNetDiagResult>,
  toolkitPrograms: () => ipcRenderer.invoke('toolkit:programs') as Promise<ToolkitProgramEntry[]>,
  toolkitDrivers: () => ipcRenderer.invoke('toolkit:drivers') as Promise<ToolkitDriverEntry[]>,
  toolkitRun: (action: string) => ipcRenderer.invoke('toolkit:run', action) as Promise<ToolkitActionResult>,

  // MeuCCleaner & AvastClone extras
  antiTrackScan: () => ipcRenderer.invoke('sys:antitrack-scan') as Promise<AntiTrackItem[]>,
  antiTrackClean: (ids: string[]) =>
    ipcRenderer.invoke('sys:antitrack-clean', ids) as Promise<{ cleaned: number; freedBytes: number; errors: string[] }>,
  eventLogsList: () => ipcRenderer.invoke('sys:eventlogs-list') as Promise<SystemEventLogEntry[]>,
  orphansScan: () => ipcRenderer.invoke('sys:orphans-scan') as Promise<OrphanEntry[]>,
  orphansClean: (paths: string[]) => ipcRenderer.invoke('sys:orphans-clean', paths) as Promise<{ cleaned: number }>,
  shieldsStatus: () => ipcRenderer.invoke('sys:shields-status') as Promise<ShieldStatus>,
  shieldsToggle: (key: 'fileShield' | 'webShield' | 'behaviorShield', enabled: boolean) =>
    ipcRenderer.invoke('sys:shields-toggle', key, enabled) as Promise<ShieldStatus>,
  shieldsUpdateDefs: () => ipcRenderer.invoke('sys:shields-update-defs') as Promise<ShieldStatus>,
  checkUrlSafety: (url: string) => ipcRenderer.invoke('sys:check-url', url) as Promise<UrlCheckResult>,
  listActiveProcesses: () => ipcRenderer.invoke('sys:processes-list') as Promise<ProcessInfo[]>,
  checkSoftwareUpdates: (options?: CheckSoftwareUpdatesOptions) =>
    ipcRenderer.invoke('sys:software-updates', options) as Promise<SoftwareUpdatesResult>,

  // AStriansBase extras (Dev Diagnosis, Templates, Tunnels, PocketBase, SQLite Browser)
  hostDevDiagnosis: () => ipcRenderer.invoke('host:dev-diagnosis') as Promise<DevToolStatus[]>,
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
  hostEnvTemplates: () => ipcRenderer.invoke('host:env-templates') as Promise<EnvPresetTemplate[]>,
  hostInstallTemplate: (parentDir: string, templateId: HostTemplateId, name: string) =>
    ipcRenderer.invoke('host:install-template', parentDir, templateId, name) as Promise<HostedProject>,
  hostTunnelStatus: () => ipcRenderer.invoke('host:tunnel-status') as Promise<TunnelInfo>,
  hostTunnelStart: (projectId: string, port: number) =>
    ipcRenderer.invoke('host:tunnel-start', projectId, port) as Promise<TunnelInfo>,
  hostTunnelStop: () => ipcRenderer.invoke('host:tunnel-stop') as Promise<TunnelInfo>,
  hostPocketBaseStatus: () => ipcRenderer.invoke('host:pocketbase-status') as Promise<PocketBaseStatus>,
  hostPocketBaseStart: () => ipcRenderer.invoke('host:pocketbase-start') as Promise<PocketBaseStatus>,
  hostPocketBaseStop: () => ipcRenderer.invoke('host:pocketbase-stop') as Promise<PocketBaseStatus>,
  dbListTables: () => ipcRenderer.invoke('db:list-tables') as Promise<string[]>,
  dbQueryTable: (table: string, limit?: number) =>
    ipcRenderer.invoke('db:query-table', table, limit) as Promise<SqliteTablePreview>,
  dbPrune: (options?: { keepAuditLogs?: number; keepTaskDays?: number }) =>
    ipcRenderer.invoke('db:prune', options) as Promise<{ deletedAuditLogs: number; deletedTasks: number }>,

  // CAPFACE extras
  mediaDownloadUrl: (url: string, options?: MediaCaptureDownloadOptions) =>
    ipcRenderer.invoke('media:download-url', url, options) as Promise<MediaCaptureRecord>,
  mediaExtractAudio: (targetPath: string, format?: MediaAudioFormat) =>
    ipcRenderer.invoke('media:extract-audio', targetPath, format) as Promise<MediaExtractAudioResult>,
  mediaMergeStreams: (videoPath: string, audioPath: string, outputPath?: string) =>
    ipcRenderer.invoke('media:merge-streams', videoPath, audioPath, outputPath) as Promise<MediaMergeStreamsResult>,
  mediaDelete: (id: string) => ipcRenderer.invoke('media:delete', id) as Promise<boolean>,
  mediaClear: () => ipcRenderer.invoke('media:clear') as Promise<boolean>,
  mediaOpenFolder: (dirPath: string) => ipcRenderer.invoke('media:open-folder', dirPath) as Promise<boolean>,
  mediaExportReport: () => ipcRenderer.invoke('media:export-report') as Promise<string>,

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
