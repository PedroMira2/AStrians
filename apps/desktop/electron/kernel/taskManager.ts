import crypto from 'node:crypto';
import type { TaskRecord } from '@nexus/contracts';
import type { NexusDatabase } from '@nexus/database';
import type { CoreEventBus } from './eventBus.js';

/**
 * Gestor central de tarefas assíncronas com rastreio em SQLite e notificações no EventBus.
 */
export class TaskManager {
  private readonly activeTasks = new Map<string, TaskRecord>();

  constructor(
    private readonly db: NexusDatabase,
    private readonly bus: CoreEventBus
  ) {}

  public async runTask<T>(
    moduleId: string,
    title: string,
    work: (report: (progress: number, message: string) => void) => Promise<T>
  ): Promise<T> {
    const now = new Date().toISOString();
    const task: TaskRecord = {
      id: crypto.randomUUID(),
      moduleId,
      title,
      status: 'running',
      progress: 0,
      message: 'A iniciar...',
      createdAt: now,
      updatedAt: now,
    };

    this.activeTasks.set(task.id, task);
    this.db.upsertTask(task);
    this.bus.emit('task:updated', { ...task });

    const report = (progress: number, message: string) => {
      task.progress = Math.max(0, Math.min(100, Math.round(progress)));
      task.message = message;
      task.updatedAt = new Date().toISOString();
      this.db.upsertTask(task);
      this.bus.emit('task:updated', { ...task });
    };

    try {
      const result = await work(report);
      task.status = 'completed';
      task.progress = 100;
      task.message = 'Concluído';
      task.updatedAt = new Date().toISOString();
      this.db.upsertTask(task);
      this.bus.emit('task:updated', { ...task });
      return result;
    } catch (err) {
      const rec = (err && typeof err === 'object' ? err : {}) as { name?: unknown; code?: unknown };
      const isCanceled =
        rec.name === 'MediaCaptureCanceledError' ||
        rec.code === 'MEDIA_CAPTURE_CANCELED' ||
        rec.name === 'AbortError' ||
        rec.code === 'ABORT_ERR';
      task.status = isCanceled ? 'canceled' : 'failed';
      task.message = err instanceof Error ? err.message : String(err);
      task.updatedAt = new Date().toISOString();
      this.db.upsertTask(task);
      this.bus.emit('task:updated', { ...task });
      throw err;
    } finally {
      this.activeTasks.delete(task.id);
    }
  }

  public listTasks(): TaskRecord[] {
    return this.db.listRecentTasks(50);
  }
}
