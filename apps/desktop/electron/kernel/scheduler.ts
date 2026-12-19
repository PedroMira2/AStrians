import type { ScheduledJob } from '@nexus/contracts';
import type { NexusDatabase } from '@nexus/database';

export type JobHandler = () => Promise<void>;

/**
 * Agendador central para tarefas recorrentes (ex.: monitorização de saúde, limpeza automática).
 */
export class CoreScheduler {
  private readonly handlers = new Map<string, JobHandler>();
  private readonly timers = new Map<string, ReturnType<typeof setInterval>>();

  constructor(private readonly db: NexusDatabase) {}

  public registerJob(job: Omit<ScheduledJob, 'lastRunAt' | 'lastStatus'>, handler: JobHandler): void {
    const existing = this.db.listScheduledJobs().find((j) => j.id === job.id);
    const merged: ScheduledJob = existing ?? {
      ...job,
      lastRunAt: null,
      lastStatus: null,
    };
    this.db.upsertScheduledJob(merged);
    this.handlers.set(job.id, handler);
    if (merged.enabled) {
      this.startTimer(merged);
    }
  }

  public setJobEnabled(id: string, enabled: boolean): ScheduledJob | null {
    return this.updateJobConfig(id, { enabled });
  }

  public updateJobConfig(
    id: string,
    patch: { intervalMinutes?: number; enabled?: boolean }
  ): ScheduledJob | null {
    const job = this.db.listScheduledJobs().find((j) => j.id === id);
    if (!job) return null;
    const intervalMinutes =
      typeof patch.intervalMinutes === 'number' && Number.isFinite(patch.intervalMinutes)
        ? Math.max(1, Math.min(43_200, Math.round(patch.intervalMinutes)))
        : job.intervalMinutes;
    const enabled = typeof patch.enabled === 'boolean' ? patch.enabled : job.enabled;
    const updated: ScheduledJob = { ...job, intervalMinutes, enabled };
    this.db.upsertScheduledJob(updated);
    this.stopTimer(id);
    if (enabled) this.startTimer(updated);
    return updated;
  }

  public async runJobNow(id: string): Promise<{ ok: boolean; error?: string }> {
    const handler = this.handlers.get(id);
    const job = this.db.listScheduledJobs().find((j) => j.id === id);
    if (!handler || !job) {
      return { ok: false, error: `Tarefa agendada '${id}' não registada.` };
    }
    const now = new Date().toISOString();
    try {
      await handler();
      this.db.upsertScheduledJob({ ...job, lastRunAt: now, lastStatus: 'ok' });
      return { ok: true };
    } catch (err) {
      this.db.upsertScheduledJob({ ...job, lastRunAt: now, lastStatus: `erro: ${(err as Error).message}` });
      return { ok: false, error: (err as Error).message };
    }
  }

  public listJobs(): ScheduledJob[] {
    return this.db.listScheduledJobs();
  }

  public stopAll(): void {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    this.timers.clear();
  }

  private startTimer(job: ScheduledJob): void {
    this.stopTimer(job.id);
    const ms = Math.max(1, job.intervalMinutes) * 60_000;
    const timer = setInterval(() => {
      void this.runJobNow(job.id);
    }, ms);
    timer.unref?.();
    this.timers.set(job.id, timer);
  }

  private stopTimer(id: string): void {
    const existing = this.timers.get(id);
    if (existing) {
      clearInterval(existing);
      this.timers.delete(id);
    }
  }
}
