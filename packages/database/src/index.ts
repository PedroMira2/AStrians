import fs from 'node:fs';
import path from 'node:path';
// Node 22.5+ built-in SQLite module (zero native node-gyp compilation)
import { DatabaseSync } from 'node:sqlite';
import type {
  AppSettings,
  AuditLogEntry,
  BackupEntry,
  HostedProject,
  MediaCaptureRecord,
  QuarantineItem,
  RadarReport,
  ScheduledJob,
  SyncStatus,
  TaskRecord,
  VoiceGenerationRecord,
} from '@nexus/contracts';
import { SCHEMA_SQL } from './schema.js';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  enabledModules: {
    'system-guard': true,
    'toolkit-canivete': true,
    'cloud-host': true,
    're-studio': false,
    'voice-studio': false,
    'radar-invest': false,
    'media-capture': false,
    'vocalis': false,
  },
  modulesActivatedV2: true,
  hasCompletedOnboarding: false,
  ollamaUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'llama3',
  geminiModel: 'gemini-2.5-flash',
  discordWebhook: '',
  notificationsEnabled: true,
  antiSleep: false,
  minimizeToTray: true,
  shields: {
    fileShield: true,
    webShield: true,
    behaviorShield: true,
  },
  vocalisCompletedIds: [],
  autoCheckUpdates: true,
  updateFeedUrl: '',
  customWorkspaceRoot: '',
  hostAutoRestart: false,
};

export class NexusDatabase {
  private readonly db: DatabaseSync;
  public readonly dbPath: string;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.dbPath = path.join(dataDir, 'nexus.sqlite');
    this.db = new DatabaseSync(this.dbPath);
    this.applySchema();
  }

  private applySchema(): void {
    this.db.exec(SCHEMA_SQL);
  }

  public close(): void {
    this.db.close();
  }

  // --- Settings ---
  public getSettings(): AppSettings {
    const row = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get('app_settings') as
      | { value_json: string }
      | undefined;
    if (!row) {
      this.saveSettings(DEFAULT_APP_SETTINGS);
      return structuredClone(DEFAULT_APP_SETTINGS);
    }
    try {
      const parsed = JSON.parse(row.value_json) as Partial<AppSettings>;
      if (!parsed.modulesActivatedV2) {
        const migrated: AppSettings = {
          ...DEFAULT_APP_SETTINGS,
          ...parsed,
          enabledModules: {
            ...DEFAULT_APP_SETTINGS.enabledModules,
          },
          modulesActivatedV2: true,
          hasCompletedOnboarding: true,
        };
        this.saveSettings(migrated);
        return migrated;
      }
      const settings: AppSettings = {
        ...DEFAULT_APP_SETTINGS,
        ...parsed,
        hasCompletedOnboarding: parsed.hasCompletedOnboarding ?? true,
        enabledModules: {
          ...DEFAULT_APP_SETTINGS.enabledModules,
          ...(parsed.enabledModules ?? {}),
        },
        shields: {
          ...DEFAULT_APP_SETTINGS.shields!,
          ...(parsed.shields ?? {}),
        },
      };
      if (parsed.hasCompletedOnboarding === undefined) {
        this.saveSettings({ hasCompletedOnboarding: true });
      }
      return settings;
    } catch {
      return structuredClone(DEFAULT_APP_SETTINGS);
    }
  }

  public saveSettings(next: Partial<AppSettings>): AppSettings {
    const current = this.db.prepare('SELECT value_json FROM settings WHERE key = ?').get('app_settings') as
      | { value_json: string }
      | undefined;
    let base = structuredClone(DEFAULT_APP_SETTINGS);
    if (current) {
      try {
        base = { ...base, ...(JSON.parse(current.value_json) as Partial<AppSettings>) };
      } catch {
        // Fallback to defaults if corrupted
      }
    }
    const merged: AppSettings = {
      ...base,
      ...next,
      enabledModules: {
        ...base.enabledModules,
        ...(next.enabledModules ?? {}),
      },
      shields: {
        ...DEFAULT_APP_SETTINGS.shields!,
        ...(base.shields ?? {}),
        ...(next.shields ?? {}),
      },
    };
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      )
      .run('app_settings', JSON.stringify(merged), now);
    return merged;
  }

  // --- Audit Logs ---
  public addAuditLog(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): AuditLogEntry {
    const createdAt = new Date().toISOString();
    const stmt = this.db.prepare(
      'INSERT INTO audit_logs (module_id, action, severity, details, created_at) VALUES (?, ?, ?, ?, ?)'
    );
    const info = stmt.run(entry.moduleId, entry.action, entry.severity, entry.details, createdAt);
    return {
      id: Number(info.lastInsertRowid),
      ...entry,
      createdAt,
    };
  }

  public listAuditLogs(limit = 150): AuditLogEntry[] {
    const rows = this.db
      .prepare(
        'SELECT id, module_id as moduleId, action, severity, details, created_at as createdAt FROM audit_logs ORDER BY id DESC LIMIT ?'
      )
      .all(limit) as unknown as AuditLogEntry[];
    return rows;
  }

  public clearAuditLogs(): void {
    this.db.exec('DELETE FROM audit_logs');
  }

  // --- Hosted Projects ---
  public listHostedProjects(): Omit<HostedProject, 'status' | 'publicUrl'>[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, path, type, type_name as typeName, port, backend_port as backendPort,
                build_required as buildRequired, build_command as buildCommand,
                has_backend as hasBackend, backend_entry as backendEntry,
                package_scripts_json as packageScriptsJson, created_at as createdAt
         FROM hosted_projects ORDER BY created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      projectPath: String(r.path),
      type: r.type as HostedProject['type'],
      typeName: String(r.typeName),
      port: Number(r.port),
      backendPort: Number(r.backendPort),
      buildRequired: Boolean(r.buildRequired),
      buildCommand: r.buildCommand ? String(r.buildCommand) : null,
      hasBackend: Boolean(r.hasBackend),
      backendEntry: r.backendEntry ? String(r.backendEntry) : null,
      packageScripts: JSON.parse(String(r.packageScriptsJson || '{}')) as Record<string, string>,
      createdAt: String(r.createdAt),
    }));
  }

  public upsertHostedProject(project: Omit<HostedProject, 'status' | 'publicUrl'>): void {
    this.db
      .prepare(
        `INSERT INTO hosted_projects
          (id, name, path, type, type_name, port, backend_port, build_required, build_command, has_backend, backend_entry, package_scripts_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           name = excluded.name,
           type = excluded.type,
           type_name = excluded.type_name,
           build_required = excluded.build_required,
           build_command = excluded.build_command,
           has_backend = excluded.has_backend,
           backend_entry = excluded.backend_entry,
           package_scripts_json = excluded.package_scripts_json`
      )
      .run(
        project.id,
        project.name,
        project.projectPath,
        project.type,
        project.typeName,
        project.port,
        project.backendPort,
        project.buildRequired ? 1 : 0,
        project.buildCommand,
        project.hasBackend ? 1 : 0,
        project.backendEntry,
        JSON.stringify(project.packageScripts ?? {}),
        project.createdAt
      );
  }

  public deleteHostedProject(id: string): void {
    this.db.prepare('DELETE FROM hosted_projects WHERE id = ?').run(id);
  }

  // --- Quarantine ---
  public listQuarantineItems(): QuarantineItem[] {
    return this.db
      .prepare(
        `SELECT id, file_name as fileName, original_path as originalPath, vault_file_name as vaultFileName,
                threat_name as threatName, severity, description, sha256, file_size as fileSize,
                quarantined_at as quarantinedAt
         FROM quarantine_items ORDER BY quarantined_at DESC`
      )
      .all() as unknown as QuarantineItem[];
  }

  public insertQuarantineItem(item: QuarantineItem): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO quarantine_items
          (id, file_name, original_path, vault_file_name, threat_name, severity, description, sha256, file_size, quarantined_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        item.id,
        item.fileName,
        item.originalPath,
        item.vaultFileName,
        item.threatName,
        item.severity,
        item.description,
        item.sha256,
        item.fileSize,
        item.quarantinedAt
      );
  }

  public deleteQuarantineItem(id: string): void {
    this.db.prepare('DELETE FROM quarantine_items WHERE id = ?').run(id);
  }

  // --- Backups ---
  public insertBackup(entry: BackupEntry): void {
    this.db
      .prepare(
        'INSERT INTO backups (id, project_name, file_name, file_path, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(entry.id, entry.projectName, entry.fileName, entry.filePath, entry.sizeBytes, entry.createdAt);
  }

  public listBackups(): BackupEntry[] {
    return this.db
      .prepare(
        'SELECT id, project_name as projectName, file_name as fileName, file_path as filePath, size_bytes as sizeBytes, created_at as createdAt FROM backups ORDER BY created_at DESC'
      )
      .all() as unknown as BackupEntry[];
  }

  public deleteBackup(id: string): void {
    this.db.prepare('DELETE FROM backups WHERE id = ?').run(id);
  }

  // --- Tasks ---
  public upsertTask(task: TaskRecord): void {
    this.db
      .prepare(
        `INSERT INTO tasks (id, module_id, title, status, progress, message, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           progress = excluded.progress,
           message = excluded.message,
           updated_at = excluded.updated_at`
      )
      .run(task.id, task.moduleId, task.title, task.status, task.progress, task.message, task.createdAt, task.updatedAt);
  }

  public listRecentTasks(limit = 50): TaskRecord[] {
    return this.db
      .prepare(
        'SELECT id, module_id as moduleId, title, status, progress, message, created_at as createdAt, updated_at as updatedAt FROM tasks ORDER BY updated_at DESC LIMIT ?'
      )
      .all(limit) as unknown as TaskRecord[];
  }

  // --- Voice Generations (Fase 2) ---
  public insertVoiceGeneration(entry: VoiceGenerationRecord): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO voice_generations
          (id, engine, voice_name, text_preview, file_name, file_path, size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.engine,
        entry.voiceName,
        entry.textPreview,
        entry.fileName,
        entry.filePath,
        entry.sizeBytes,
        entry.createdAt
      );
  }

  public listVoiceGenerations(limit = 50): VoiceGenerationRecord[] {
    return this.db
      .prepare(
        `SELECT id, engine, voice_name as voiceName, text_preview as textPreview,
                file_name as fileName, file_path as filePath, size_bytes as sizeBytes,
                created_at as createdAt
         FROM voice_generations ORDER BY created_at DESC LIMIT ?`
      )
      .all(limit) as unknown as VoiceGenerationRecord[];
  }

  public deleteVoiceGeneration(id: string): void {
    this.db.prepare('DELETE FROM voice_generations WHERE id = ?').run(id);
  }

  // --- RadarInvest Runs (Fase 2) ---
  public insertInvestRun(report: RadarReport, id: string): RadarReport {
    const createdAt = report.createdAt ?? new Date().toISOString();
    const stored: RadarReport = { ...report, id, createdAt };
    this.db
      .prepare(
        'INSERT OR REPLACE INTO invest_runs (id, timestamp_label, provider_used, report_json, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(id, report.timestamp, report.providerUsed ?? 'imported', JSON.stringify(stored), createdAt);
    return stored;
  }

  public listInvestRuns(limit = 20): RadarReport[] {
    const rows = this.db
      .prepare('SELECT report_json as reportJson FROM invest_runs ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<{ reportJson: string }>;
    const results: RadarReport[] = [];
    for (const r of rows) {
      try {
        results.push(JSON.parse(r.reportJson) as RadarReport);
      } catch {
        // skip malformed
      }
    }
    return results;
  }

  // --- Scheduled Jobs (Fase 2) ---
  public upsertScheduledJob(job: ScheduledJob): void {
    this.db
      .prepare(
        `INSERT INTO scheduled_jobs (id, module_id, name, interval_minutes, enabled, last_run_at, last_status)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           enabled = excluded.enabled,
           interval_minutes = excluded.interval_minutes,
           last_run_at = excluded.last_run_at,
           last_status = excluded.last_status`
      )
      .run(job.id, job.moduleId, job.name, job.intervalMinutes, job.enabled ? 1 : 0, job.lastRunAt, job.lastStatus);
  }

  public listScheduledJobs(): ScheduledJob[] {
    const rows = this.db
      .prepare(
        'SELECT id, module_id as moduleId, name, interval_minutes as intervalMinutes, enabled, last_run_at as lastRunAt, last_status as lastStatus FROM scheduled_jobs ORDER BY name ASC'
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      moduleId: String(r.moduleId),
      name: String(r.name),
      intervalMinutes: Number(r.intervalMinutes),
      enabled: Boolean(r.enabled),
      lastRunAt: r.lastRunAt ? String(r.lastRunAt) : null,
      lastStatus: r.lastStatus ? String(r.lastStatus) : null,
    }));
  }

  // --- Media Captures (Fase 3) ---
  public insertMediaCapture(entry: MediaCaptureRecord): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO media_captures
          (id, source_url, author, destination_dir, image_count, video_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.sourceUrl,
        entry.author,
        entry.destinationDir,
        entry.imageCount,
        entry.videoCount,
        entry.createdAt
      );
  }

  public listMediaCaptures(limit = 50): MediaCaptureRecord[] {
    return this.db
      .prepare(
        `SELECT id, source_url as sourceUrl, author, destination_dir as destinationDir,
                image_count as imageCount, video_count as videoCount, created_at as createdAt
         FROM media_captures ORDER BY created_at DESC LIMIT ?`
      )
      .all(limit) as unknown as MediaCaptureRecord[];
  }

  public deleteMediaCapture(id: string): void {
    this.db.prepare('DELETE FROM media_captures WHERE id = ?').run(id);
  }

  public clearMediaCaptures(): void {
    this.db.prepare('DELETE FROM media_captures').run();
  }

  // --- Introspection SQLite Segura (AStriansBase) ---
  public getUnifiedReportsCounts(): {
    auditLogsCount: number;
    tasksCount: number;
    investRunsCount: number;
    mediaCapturesCount: number;
    backupsCount: number;
    quarantineCount: number;
    scheduledJobsCount: number;
  } {
    const count = (table: string) => {
      const row = this.db.prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as { c: number } | undefined;
      return Number(row?.c ?? 0);
    };
    return {
      auditLogsCount: count('audit_logs'),
      tasksCount: count('tasks'),
      investRunsCount: count('invest_runs'),
      mediaCapturesCount: count('media_captures'),
      backupsCount: count('backups'),
      quarantineCount: count('quarantine_items'),
      scheduledJobsCount: count('scheduled_jobs'),
    };
  }

  public listTables(): string[] {
    const rows = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as Array<{ name: string }>;
    return rows.map((r) => r.name);
  }

  public queryTable(tableName: string, limit = 50): { table: string; columns: string[]; rows: Array<Record<string, unknown>> } {
    const allowed = this.listTables();
    if (!allowed.includes(tableName)) {
      throw new Error(`Tabela não permitida: ${tableName}`);
    }
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
    const rows = this.db.prepare(`SELECT * FROM "${tableName}" LIMIT ?`).all(safeLimit) as Array<Record<string, unknown>>;
    const cols = rows.length > 0 ? Object.keys(rows[0]!) : (
      (this.db.prepare(`PRAGMA table_info("${tableName}")`).all() as Array<{ name: string }>).map((c) => c.name)
    );
    return { table: tableName, columns: cols, rows };
  }

  // --- Sync State (Fase 3) ---
  public getSyncStatus(): SyncStatus {
    const row = this.db
      .prepare('SELECT provider, remote_url as remoteUrl, last_sync_at as lastSyncAt, last_result as lastResult FROM sync_state WHERE id = ?')
      .get('default') as Record<string, unknown> | undefined;
    if (!row) {
      return { provider: 'none', remoteUrl: '', lastSyncAt: null, lastResult: null };
    }
    return {
      provider: (row.provider as SyncStatus['provider']) ?? 'none',
      remoteUrl: String(row.remoteUrl ?? ''),
      lastSyncAt: row.lastSyncAt ? String(row.lastSyncAt) : null,
      lastResult: row.lastResult ? String(row.lastResult) : null,
    };
  }

  public saveSyncStatus(status: SyncStatus): void {
    this.db
      .prepare(
        `INSERT INTO sync_state (id, provider, remote_url, last_sync_at, last_result)
         VALUES ('default', ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           provider = excluded.provider,
           remote_url = excluded.remote_url,
           last_sync_at = excluded.last_sync_at,
           last_result = excluded.last_result`
      )
      .run(status.provider, status.remoteUrl, status.lastSyncAt, status.lastResult);
  }

  /**
   * Política de retenção e otimização SQLite: mantém os últimos logs de auditoria
   * e limpa tarefas antigas concluídas/falhadas/canceladas.
   */
  public pruneOldRecords(options?: {
    keepAuditLogs?: number;
    keepTaskDays?: number;
  }): { deletedAuditLogs: number; deletedTasks: number } {
    const keepAuditLogs = Math.max(1, Math.min(50_000, Math.floor(options?.keepAuditLogs ?? 1000)));
    const keepTaskDays = Math.max(0, Math.min(3650, Math.floor(options?.keepTaskDays ?? 30)));

    const auditInfo = this.db
      .prepare('DELETE FROM audit_logs WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY id DESC LIMIT ?)')
      .run(keepAuditLogs);

    const cutoffIso =
      keepTaskDays === 0
        ? new Date(Date.now() + 1000).toISOString()
        : new Date(Date.now() - keepTaskDays * 86_400_000).toISOString();

    const taskInfo = this.db
      .prepare("DELETE FROM tasks WHERE status IN ('completed', 'failed', 'canceled') AND updated_at < ?")
      .run(cutoffIso);

    this.db.exec('PRAGMA optimize;');

    return {
      deletedAuditLogs: Number(auditInfo.changes ?? 0),
      deletedTasks: Number(taskInfo.changes ?? 0),
    };
  }
}

export * from './migration.js';

