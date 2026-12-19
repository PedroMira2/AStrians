export type SupportedPlatform = 'win32' | 'linux';

export type ModulePermission =
  | 'fs:read'
  | 'fs:write'
  | 'fs:shred'
  | 'net:local'
  | 'net:external'
  | 'ai:query'
  | 'sidecar:spawn'
  | 'os:elevated'
  | 'secrets:read';

export type ModuleCategory = 'core' | 'system' | 'dev' | 'extension';

export interface ModuleManifest {
  id: string;
  name: string;
  description: string;
  category: ModuleCategory;
  optional: boolean;
  defaultEnabled: boolean;
  supportedPlatforms: SupportedPlatform[];
  permissions: ModulePermission[];
}

export interface SystemProcessInfo {
  pid: number;
  name: string;
  cpuPercent: number;
  memPercent: number;
}

export interface SystemStats {
  platform: NodeJS.Platform;
  arch: string;
  hostname: string;
  uptimeSeconds: number;
  cpuUsagePercent: number;
  cpuModel: string;
  cpuCores: number;
  totalMemBytes: number;
  freeMemBytes: number;
  usedMemPercent: number;
  localIp: string;
  loadAvg1m?: number;
  netRxBytesPerSec?: number;
  netTxBytesPerSec?: number;
  diskFreeBytes?: number;
  diskTotalBytes?: number;
  topProcesses?: SystemProcessInfo[];
}

export interface CleanTarget {
  id: string;
  name: string;
  path: string;
  category: 'Sistema' | 'Navegadores' | 'Logs' | 'Cache';
  exists: boolean;
  sizeBytes: number;
  fileCount: number;
}

export interface CleanResult {
  success: boolean;
  cleanedBytes: number;
  cleanedFiles: number;
  skippedFiles: number;
  errors: string[];
}

export interface DuplicateGroup {
  id: string;
  sizeBytes: number;
  sha256: string;
  files: string[];
}

export interface ShredProgress {
  pass: number;
  totalPasses: number;
  percent: number;
  message: string;
}

export interface ShredResult {
  success: boolean;
  fileName?: string;
  sizeBytes?: number;
  error?: string;
}

export interface ThreatFinding {
  filePath: string;
  fileName: string;
  sizeBytes: number;
  sha256?: string;
  isInfected: boolean;
  threatName?: string;
  severity?: 'Baixa' | 'Média' | 'Alta' | 'Crítica';
  description?: string;
  detectionType?: 'Assinatura Hash' | 'Análise Heurística' | 'Dupla Extensão';
  skipped?: boolean;
  reason?: string;
  error?: string;
}

export interface ScanSummary {
  canceled: boolean;
  totalFiles: number;
  scannedFiles: number;
  threats: ThreatFinding[];
  durationMs: number;
}

export interface QuarantineItem {
  id: string;
  fileName: string;
  originalPath: string;
  vaultFileName: string;
  threatName: string;
  severity: string;
  description: string;
  sha256: string;
  fileSize: number;
  quarantinedAt: string;
}

export interface NetworkPortResult {
  port: number;
  name: string;
  risk: 'Baixo' | 'Médio' | 'Alto' | 'Crítico';
  status: 'open' | 'closed';
  description: string;
}

export interface NetworkInspectionResult {
  success: boolean;
  adapterName: string;
  localIp: string;
  gateway: string;
  netmask: string;
  mac: string;
  score: number;
  isSecure: boolean;
  openPorts: NetworkPortResult[];
  vulnerabilities: Array<{
    title: string;
    severity: string;
    description: string;
  }>;
  timestamp: string;
}

export interface ProjectAnalysis {
  name: string;
  projectPath: string;
  type: 'static' | 'vite-react' | 'node-api' | 'fullstack';
  typeName: string;
  buildRequired: boolean;
  buildCommand: string | null;
  hasBackend: boolean;
  backendEntry: string | null;
  packageScripts: Record<string, string>;
}

export interface HostedProject extends ProjectAnalysis {
  id: string;
  port: number;
  backendPort: number;
  status: 'idle' | 'running' | 'error';
  publicUrl: string | null;
  createdAt: string;
}

export interface BackupEntry {
  id: string;
  projectName: string;
  fileName: string;
  filePath: string;
  sizeBytes: number;
  createdAt: string;
}

export interface WafMetrics {
  totalRequests: number;
  totalErrors: number;
  errorRatePercent: number;
  avgLatencyMs: number;
  statusCounts: Record<'2xx' | '3xx' | '4xx' | '5xx', number>;
  topEndpoints: Array<{ path: string; count: number }>;
  recentRequests: Array<{
    time: string;
    method: string;
    path: string;
    status: number;
    durationMs: number;
    ip: string;
  }>;
}

export interface AIRequest {
  prompt: string;
  systemInstruction?: string;
  provider?: 'auto' | 'gemini' | 'ollama' | 'heuristic';
  model?: string;
  temperature?: number;
  useGoogleSearch?: boolean;
}

export interface AIResponse {
  ok: boolean;
  providerUsed: 'gemini' | 'ollama' | 'heuristic';
  model: string;
  text: string;
  error?: string;
}

// --- Fase 2: RE Studio, Voice Studio, RadarInvest, Scheduler ---

export type ReCommandName =
  | 'doctor'
  | 'inspect-artifact'
  | 'analyze-javascript-application'
  | 'inspect-pe-resources';

export interface ReAnalysisResult {
  ok: boolean;
  command: ReCommandName;
  targetPath?: string;
  reaRootPath: string;
  stdout: string;
  stderr: string;
  parsedJson?: unknown;
  durationMs: number;
}

export type VoiceEngine = 'f5' | 'xtts' | 'elevenlabs';

export interface VoiceGenerationRecord {
  id: string;
  engine: VoiceEngine;
  voiceName: string;
  textPreview: string;
  fileName: string;
  filePath: string;
  sizeBytes: number;
  createdAt: string;
}

export interface RadarOpportunity {
  rank: number;
  name: string;
  ticker: string;
  b3Ticker?: string;
  exchange: string;
  region: 'US' | 'EU' | 'BR' | string;
  sector: string;
  horizonCategory: string;
  horizonLabel: string;
  decision: 'SIM' | 'NÃO' | string;
  simpleWhy: string;
  diaX: string;
  diaY: string;
  nativeCurrency: string;
  currentPriceNative: number;
  entryMinNative?: number;
  entryMaxNative?: number;
  target1Native?: number;
  stopNative?: number;
  returnBearPct: number;
  returnBasePct: number;
  returnBullPct: number;
  weightPct: number;
  confidence: string;
  catalyst?: string;
}

export interface RadarReport {
  id?: string;
  timestamp: string;
  dangerousDays: string;
  todaySimple: string;
  opportunities: RadarOpportunity[];
  avoidOpportunities: Array<{ name: string; ticker: string; reason: string }>;
  sources: string[];
  providerUsed?: string;
  offlineMode?: boolean;
  webSearchUsed?: boolean;
  createdAt?: string;
}

export interface RadarScanOptions {
  provider?: 'auto' | 'gemini' | 'ollama';
}

export interface RadarTickerDelta {
  ticker: string;
  name: string;
  status: 'added' | 'removed' | 'retained' | 'changed';
  baselinePrice?: number;
  targetPrice?: number;
  priceDelta?: number;
  priceDeltaPct?: number;
  baselineReturnBasePct?: number;
  targetReturnBasePct?: number;
  returnBaseDeltaPct?: number;
  baselineWeightPct?: number;
  targetWeightPct?: number;
  weightDeltaPct?: number;
  baselineDecision?: string;
  targetDecision?: string;
}

export interface RadarComparisonResult {
  baselineId?: string;
  targetId?: string;
  addedTickers: string[];
  removedTickers: string[];
  retainedTickers: string[];
  deltas: RadarTickerDelta[];
  summary?: Record<string, unknown>;
}

export interface ScheduledJob {
  id: string;
  moduleId: string;
  name: string;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: string | null;
}

// --- Fase 3: Media Capture (CAPFACE), Cloud Sync, External AV & Updater ---

export type MediaAudioFormat = 'mp3' | 'm4a' | 'wav';

export interface ExtractedMediaPayload {
  postUrl: string;
  author: string;
  date: string;
  text: string;
  images: Array<{ url: string; width: number; height: number }>;
  videos: Array<{ url: string; quality?: string; audioUrl?: string; mimeType?: string }>;
}

export interface MediaCaptureRecord {
  id: string;
  sourceUrl: string;
  author: string;
  destinationDir: string;
  imageCount: number;
  videoCount: number;
  createdAt: string;
}

export interface MediaProgressEvent {
  stage: 'analyzing' | 'downloading' | 'ffmpeg' | 'saving' | 'completed' | 'canceled';
  percent: number;
  completedItems: number;
  totalItems: number;
  bytesDownloaded?: number;
  totalBytes?: number;
  message: string;
}

export interface MediaCaptureDownloadOptions {
  extractAudio?: MediaAudioFormat;
  remuxToMp4?: boolean;
}

export interface MediaExtractAudioResult {
  outputPath: string;
  format: MediaAudioFormat;
  sizeBytes: number;
}

export interface MediaMergeStreamsResult {
  outputPath: string;
  sizeBytes: number;
}

export interface ExternalAvStatus {
  clamscanAvailable: boolean;
  yaraAvailable: boolean;
  ffmpegAvailable: boolean;
}

export interface ClamScanResult {
  ok: boolean;
  infected: boolean;
  output: string;
}

export interface SyncStatus {
  lastSyncAt: string | null;
  provider: 'none' | 'pocketbase' | 'supabase';
  remoteUrl: string;
  lastResult: string | null;
}

export interface TaskRecord {
  id: string;
  moduleId: string;
  title: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'canceled';
  progress: number;
  message: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id?: number;
  moduleId: string;
  action: string;
  severity: 'info' | 'warning' | 'error' | 'critical';
  details: string;
  createdAt: string;
}

export interface AppSettings {
  theme: 'system' | 'light' | 'dark';
  enabledModules: Record<string, boolean>;
  modulesActivatedV2?: boolean;
  hasCompletedOnboarding?: boolean;
  ollamaUrl: string;
  ollamaModel: string;
  geminiModel: string;
  discordWebhook: string;
  notificationsEnabled: boolean;
  antiSleep: boolean;
  minimizeToTray: boolean;
  shields?: {
    fileShield: boolean;
    webShield: boolean;
    behaviorShield: boolean;
  };
  vocalisCompletedIds?: number[];
  customWorkspaceRoot?: string;
  hostAutoRestart?: boolean;
  autoCheckUpdates?: boolean;
  updateFeedUrl?: string;
}

export interface HostedHealthCheckResult {
  projectId: string;
  name?: string;
  port?: number;
  ok: boolean;
  statusCode?: number;
  latencyMs?: number;
  restarted?: boolean;
  error?: string;
}

export interface VoiceEnvironmentStatus {
  pythonAvailable: boolean;
  venvReady: boolean;
  venvPythonPath?: string;
  sidecarScriptPath: string;
  requirementsPath: string;
}

export interface ReportsOverview {
  summary: {
    auditLogsCount: number;
    tasksCount: number;
    investRunsCount: number;
    mediaCapturesCount: number;
    backupsCount: number;
    quarantineCount: number;
    scheduledJobsCount: number;
  };
  files: Array<{
    name: string;
    path: string;
    category: string;
    sizeBytes: number;
    createdAt: string;
  }>;
}

// --- Fase 4 Consolidação Integral: Canivete Suíço, MeuCCleaner, AvastClone, AStriansBase ---

export interface ToolkitDiskInfo {
  device: string;
  mount: string;
  sizeLabel: string;
  usedLabel: string;
  availLabel: string;
  usePercent: number;
  smartStatus: string;
  model: string;
}

export interface ToolkitHealthReport {
  timestamp: string;
  platform: NodeJS.Platform;
  hostname: string;
  uptimeHours: number;
  cpuPercent: number;
  ramUsedPercent: number;
  freeMemGb: number;
  totalMemGb: number;
  battery: {
    present: boolean;
    percent?: number;
    status?: string;
  };
  pendingReboot: boolean;
  pendingUpdatesCount: number;
  disks: ToolkitDiskInfo[];
  topProcesses: Array<{ pid: number; name: string; cpu: string; memMb: number }>;
}

export interface ToolkitProgramEntry {
  name: string;
  version: string;
  source: string;
}

export interface ToolkitDriverEntry {
  name: string;
  description: string;
  state: string;
}

export interface ToolkitNetDiagResult {
  latencyMs: number | null;
  dnsOk: boolean;
  gateway: string;
  localIp: string;
  interfaces: Array<{ name: string; address: string; mac: string }>;
  openPortsCount: number;
  summary: string;
}

export interface ToolkitActionResult {
  ok: boolean;
  action: string;
  title: string;
  logs: string[];
  durationMs: number;
  reportPath?: string;
}

export interface AntiTrackItem {
  id: string;
  browser: string;
  kind: string;
  path: string;
  sizeBytes: number;
  exists: boolean;
}

export interface SystemEventLogEntry {
  timestamp: string;
  level: 'info' | 'warning' | 'error' | 'critical';
  source: string;
  message: string;
}

export interface OrphanEntry {
  id: string;
  kind: string;
  path: string;
  reason: string;
}

export interface ShieldStatus {
  fileShield: boolean;
  webShield: boolean;
  behaviorShield: boolean;
  watchedPaths: string[];
  blockedCount: number;
  signaturesCount: number;
  signaturesVersion: string;
}

export interface UrlCheckResult {
  url: string;
  safe: boolean;
  risk: 'Baixo' | 'Médio' | 'Alto';
  statusCode?: number;
  reasons: string[];
}

export interface ProcessInfo {
  pid: number;
  name: string;
  cpu: string;
  memMb: number;
}

export interface SoftwareUpdateEntry {
  name: string;
  currentVersion: string;
  availableVersion: string;
  source: string;
}

export interface SoftwareUpdatesResult {
  items: SoftwareUpdateEntry[];
  checkedAt: string;
  fromCache: boolean;
  warnings: string[];
}

export interface CheckSoftwareUpdatesOptions {
  forceRefresh?: boolean;
  limit?: number;
  ttlMs?: number;
}

export interface DevToolStatus {
  id: string;
  name: string;
  available: boolean;
  version?: string;
  hint: string;
}

export type HostTemplateId = 'static-landing' | 'node-express-api' | 'vite-starter';

export interface TunnelInfo {
  active: boolean;
  projectId?: string;
  port?: number;
  publicUrl?: string | null;
  provider: 'cloudflared';
  available: boolean;
  message: string;
}

export interface PocketBaseStatus {
  available: boolean;
  running: boolean;
  port: number;
  binaryPath?: string;
  url?: string;
  message?: string;
}

export interface SqliteTablePreview {
  table: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
}

export interface LegacyMigrationPreview {
  rootDir: string;
  sources: Array<{
    id: string;
    label: string;
    filePath: string;
    exists: boolean;
    itemCount: number;
  }>;
}

export interface LegacyMigrationResult {
  success: boolean;
  importedProjects: number;
  importedAuditLogs: number;
  importedQuarantine: number;
  errors: string[];
}

export interface NexusEventMap {
  'task:updated': TaskRecord;
  'security:threat': { shield: string; threat: ThreatFinding; quarantined: boolean };
  'host:log': { projectId?: string; time: string; category: string; message: string };
  'host:status': { projectId: string; status: 'idle' | 'running' | 'error'; publicUrl?: string | null };
  'audit:logged': AuditLogEntry;
  'notification:toast': { title: string; body: string; severity: 'info' | 'success' | 'warning' | 'error' };
}

export interface PlatformAdapter {
  readonly platform: SupportedPlatform;
  getBrowserCacheTargets(): Array<{ id: string; name: string; path: string; category: CleanTarget['category'] }>;
  getSystemJunkTargets(): Array<{ id: string; name: string; path: string; category: CleanTarget['category'] }>;
  getDefaultGateway(): Promise<string>;
  getActiveProcesses(): Promise<Array<{ pid: number; name: string; memoryDesc: string }>>;
  getAutostartEntries(): Promise<Array<{ name: string; command: string; location: string; removable: boolean }>>;
  removeAutostartEntry(name: string, location: string): Promise<{ success: boolean; error?: string }>;
  emptyTrash(): Promise<{ success: boolean; error?: string }>;
  killProcessTree(pid: number): Promise<void>;
  getBinaryAssetConfig(tool: 'cloudflared' | 'pocketbase'): { url: string; binaryName: string; archiveType: 'none' | 'zip' };
}

export * from './validation.js';

