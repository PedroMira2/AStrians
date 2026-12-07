import type {
  MediaAudioFormat,
  MediaCaptureDownloadOptions,
  MediaCaptureRecord,
  MediaExtractAudioResult,
  MediaMergeStreamsResult,
  MediaProgressEvent,
  PlatformAdapter,
  RadarOpportunity,
  RadarReport,
  ScheduledJob,
  SoftwareUpdateEntry,
} from '@nexus/contracts';

export class ContractMissingError extends Error {
  public readonly milestone: string;

  constructor(milestone: string, detail: string) {
    super(`[Contract ${milestone} Missing] ${detail}`);
    this.name = 'ContractMissingError';
    this.milestone = milestone;
  }
}

// --- M1: Media Capture Cancellation, Progress & FFmpeg ---
export interface MediaCaptureM1 {
  cancelActiveDownload(): boolean | void;
  extractAudio(
    targetPath: string,
    options?: { format?: MediaAudioFormat; onProgress?: (ev: MediaProgressEvent) => void }
  ): Promise<MediaExtractAudioResult>;
  mergeVideoAndAudio(
    videoPath: string,
    audioPath: string,
    options?: { outputPath?: string; onProgress?: (ev: MediaProgressEvent) => void }
  ): Promise<MediaMergeStreamsResult>;
  downloadPublication(
    payload: unknown,
    cookieHeader?: string,
    onProgress?: (completed: number, total: number, detail?: MediaProgressEvent) => void,
    options?: MediaCaptureDownloadOptions
  ): Promise<MediaCaptureRecord>;
  downloadDirectUrl(
    sourceUrl: string,
    onProgress?: (completed: number, total: number, detail?: MediaProgressEvent) => void,
    options?: MediaCaptureDownloadOptions
  ): Promise<MediaCaptureRecord>;
  extractOrMergeMedia?: (options: Record<string, unknown>) => Promise<unknown>;
}

// --- M2: System Guard Software Updates Cache ---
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

// --- M3: RadarInvest Ollama Fallback & Historical Comparator ---
export interface RadarReportM3 extends RadarReport {
  offlineMode?: boolean;
  webSearchUsed?: boolean;
}

export interface RadarScanOptions {
  provider?: 'auto' | 'gemini' | 'ollama';
}

export interface RadarInvestM3 {
  listReports(limit?: number): RadarReportM3[];
  runScan(
    focusTopic?: string,
    options?: RadarScanOptions
  ): Promise<{ ok: boolean; report?: RadarReportM3; error?: string }>;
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

export type CompareRadarReportsFn = (
  baseline: RadarReport,
  target: RadarReport
) => RadarComparisonResult;

// --- M4: External Binary Manager & Cloud Host 24/7 Monitoring ---
export interface ExternalBinaryManagerContract {
  resolveBinaryPath(tool: 'cloudflared' | 'pocketbase', userDataDir: string): Promise<string | null>;
  installBinary(
    tool: 'cloudflared' | 'pocketbase',
    adapter: PlatformAdapter,
    userDataDir: string,
    fetchFn?: typeof fetch
  ): Promise<{ ok: boolean; binaryPath?: string; version?: string; error?: string }>;
}

export interface MultiHostHealthContract {
  checkProjectHealth(id: string): Promise<{ ok: boolean; statusCode?: number; latencyMs?: number; error?: string }>;
  checkAllRunningHealth(): Promise<Array<{ projectId: string; ok: boolean; restarted?: boolean; error?: string }>>;
}

// --- M5: Python Voice Sidecar Venv & Vocalis Transcription ---
export interface VoiceSidecarM5 {
  getEnvironmentStatus(): Promise<{
    pythonAvailable: boolean;
    venvReady: boolean;
    venvPythonPath?: string;
    sidecarScriptPath: string;
    requirementsPath: string;
  }>;
  setupVirtualEnv(onProgress?: (msg: string) => void): Promise<{ ok: boolean; pythonPath?: string; error?: string }>;
  transcribeAudio(input: {
    audioBase64?: string;
    filePath?: string;
    mimeType?: string;
    language?: string;
  }): Promise<{ ok: boolean; text?: string; engine?: string; error?: string }>;
}

// --- M6: CoreScheduler Maintenance & Unified Reports Center ---
export interface SchedulerM6 {
  updateJobConfig(
    id: string,
    patch: { intervalMinutes?: number; enabled?: boolean }
  ): ScheduledJob | null;
}

export interface ReportsM6 {
  summary: {
    auditLogsCount: number;
    tasksCount: number;
    investRunsCount: number;
    mediaCapturesCount: number;
    backupsCount: number;
    quarantineCount: number;
    scheduledJobsCount: number;
    [k: string]: unknown;
  };
  files: Array<{ name: string; path: string; category: string; sizeBytes: number; createdAt: string }>;
}

// --- Runtime Assertion Helpers (NEVER silently skip) ---

export function requireIpcHandler(
  hasHandler: (channel: string) => boolean,
  channel: string,
  milestone: string
): void {
  if (!hasHandler(channel)) {
    throw new ContractMissingError(milestone, `IPC channel '${channel}' is not registered in ipc.ts`);
  }
}

export function requireMethod<T extends (...args: never[]) => unknown>(
  target: unknown,
  methodName: string,
  milestone: string,
  label = 'target'
): T {
  if (!target || typeof target !== 'object') {
    throw new ContractMissingError(milestone, `${label} is missing or not an object`);
  }
  const fn = (target as Record<string, unknown>)[methodName];
  if (typeof fn !== 'function') {
    throw new ContractMissingError(milestone, `Expected method '${label}.${methodName}()' to exist`);
  }
  return fn as T;
}

export function requireModuleExport<T>(
  mod: Record<string, unknown>,
  exportName: string,
  milestone: string,
  moduleLabel = 'module'
): T {
  const val = mod[exportName];
  if (val === undefined || val === null) {
    throw new ContractMissingError(milestone, `Expected export '${exportName}' in ${moduleLabel}`);
  }
  return val as T;
}

export function requireMediaM1(mediaCapture: unknown): MediaCaptureM1 {
  requireMethod(mediaCapture, 'cancelActiveDownload', 'M1', 'MediaCaptureService');
  requireMethod(mediaCapture, 'extractAudio', 'M1', 'MediaCaptureService');
  requireMethod(mediaCapture, 'mergeVideoAndAudio', 'M1', 'MediaCaptureService');
  return mediaCapture as MediaCaptureM1;
}

export function requireSoftwareUpdatesResult(raw: unknown): SoftwareUpdatesResult {
  if (Array.isArray(raw)) {
    throw new ContractMissingError(
      'M2',
      'sys:software-updates / checkSoftwareUpdates() returned legacy SoftwareUpdateEntry[] array instead of SoftwareUpdatesResult { items, checkedAt, fromCache, warnings }'
    );
  }
  if (!raw || typeof raw !== 'object') {
    throw new ContractMissingError('M2', 'SoftwareUpdatesResult is null or not an object');
  }
  const rec = raw as Record<string, unknown>;
  if (!Array.isArray(rec.items)) {
    throw new ContractMissingError('M2', 'SoftwareUpdatesResult.items must be an array');
  }
  if (typeof rec.checkedAt !== 'string' || !rec.checkedAt.trim()) {
    throw new ContractMissingError('M2', 'SoftwareUpdatesResult.checkedAt must be a non-empty ISO timestamp string');
  }
  if (typeof rec.fromCache !== 'boolean') {
    throw new ContractMissingError('M2', 'SoftwareUpdatesResult.fromCache must be a boolean');
  }
  if (!Array.isArray(rec.warnings)) {
    throw new ContractMissingError('M2', 'SoftwareUpdatesResult.warnings must be an array');
  }
  return raw as SoftwareUpdatesResult;
}

export function requireRadarReportMetadata(report: unknown): RadarReportM3 {
  if (!report || typeof report !== 'object') {
    throw new ContractMissingError('M3', 'RadarReport is missing');
  }
  const rec = report as Record<string, unknown>;
  if (typeof rec.providerUsed !== 'string' || !rec.providerUsed.trim()) {
    throw new ContractMissingError('M3', 'RadarReport.providerUsed must be populated');
  }
  if (typeof rec.offlineMode !== 'boolean') {
    throw new ContractMissingError('M3', 'RadarReport.offlineMode (boolean) is not populated yet');
  }
  if (typeof rec.webSearchUsed !== 'boolean') {
    throw new ContractMissingError('M3', 'RadarReport.webSearchUsed (boolean) is not populated yet');
  }
  return report as RadarReportM3;
}

export function requireInvestComparator(investCoreMod: Record<string, unknown>): CompareRadarReportsFn {
  const candidates = ['compareRadarReports', 'compareInvestReports', 'diffRadarReports'];
  for (const name of candidates) {
    const fn = investCoreMod[name];
    if (typeof fn === 'function') {
      return fn as CompareRadarReportsFn;
    }
  }
  throw new ContractMissingError(
    'M3',
    `Expected pure comparator export (${candidates.join(' | ')}) in @nexus/invest-core`
  );
}

export function normalizeSoftwareUpdatesItems(raw: unknown): SoftwareUpdateEntry[] {
  if (Array.isArray(raw)) {
    return raw as SoftwareUpdateEntry[];
  }
  if (raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)) {
    return (raw as { items: SoftwareUpdateEntry[] }).items;
  }
  throw new Error('Unexpected sys:software-updates response shape');
}

export type { RadarOpportunity };
