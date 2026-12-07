import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { BackupEntry } from '@nexus/contracts';
import type { NexusDatabase } from '@nexus/database';

const execFileAsync = promisify(execFile);

/**
 * Gestor de Backups multiplataforma (Windows 10/11 & Linux) via tar.gz nativo sem PowerShell.
 */
export class BackupManager {
  private readonly backupDir: string;

  constructor(
    userDataDir: string,
    private readonly db: NexusDatabase
  ) {
    this.backupDir = path.join(userDataDir, 'backups');
    fs.mkdirSync(this.backupDir, { recursive: true });
  }

  public async createBackup(projectPath: string, projectName: string): Promise<BackupEntry> {
    const resolved = path.resolve(projectPath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Diretório do projeto não existe: ${resolved}`);
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safeName = (projectName || 'projeto').replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = `backup_${safeName}_${timestamp}.tar.gz`;
    const filePath = path.join(this.backupDir, fileName);

    await execFileAsync(
      'tar',
      [
        '--exclude=node_modules',
        '--exclude=.git',
        '--exclude=dist',
        '-czf',
        filePath,
        '-C',
        path.dirname(resolved),
        path.basename(resolved),
      ],
      { timeout: 120_000, windowsHide: true }
    );

    const stat = fs.statSync(filePath);
    const entry: BackupEntry = {
      id: crypto.randomUUID(),
      projectName,
      fileName,
      filePath,
      sizeBytes: stat.size,
      createdAt: new Date().toISOString(),
    };
    this.db.insertBackup(entry);
    return entry;
  }

  public listBackups(): BackupEntry[] {
    return this.db.listBackups().filter((b) => fs.existsSync(b.filePath));
  }

  public deleteBackup(id: string): { success: boolean } {
    const found = this.db.listBackups().find((b) => b.id === id);
    if (found && fs.existsSync(found.filePath)) {
      fs.unlinkSync(found.filePath);
    }
    this.db.deleteBackup(id);
    return { success: true };
  }
}
