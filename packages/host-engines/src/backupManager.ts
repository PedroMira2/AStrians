import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { extract, list, type ReadEntry } from 'tar';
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

  public async verifyBackup(id: string): Promise<{ success: true; entryCount: number }> {
    const archive = this.getIndexedBackup(id);
    const inspected = await this.inspectArchive(archive.filePath);
    return { success: true, entryCount: inspected.entries.length };
  }

  public async restoreBackup(
    id: string,
    destinationParent: string
  ): Promise<{ success: true; restorePath: string; entryCount: number }> {
    const archive = this.getIndexedBackup(id);
    const parent = path.resolve(destinationParent);
    if (!fs.statSync(parent).isDirectory()) {
      throw new Error('A pasta de destino selecionada não é válida.');
    }

    const inspected = await this.inspectArchive(archive.filePath);
    const safeName = archive.projectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'projeto';
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const restorePath = path.join(parent, `${safeName}-restaurado-${timestamp}-${crypto.randomUUID().slice(0, 8)}`);
    const stagingPath = fs.mkdtempSync(path.join(parent, '.nexus-restore-'));
    fs.chmodSync(stagingPath, 0o700);
    let restored = false;

    try {
      await extract({
        file: archive.filePath,
        cwd: stagingPath,
        strip: 1,
        strict: true,
        keep: true,
        preserveOwner: false,
        noMtime: true,
        maxDecompressionRatio: 1000,
        platform: process.platform === 'win32' ? 'win32' : 'posix',
        filter: (_entryPath, entry) => entry.type === 'File' || entry.type === 'Directory',
      });

      const pendingHardLinks = inspected.entries.filter((entry) => entry.type === 'Link');
      while (pendingHardLinks.length > 0) {
        let linkedCount = 0;
        for (let index = pendingHardLinks.length - 1; index >= 0; index--) {
          const entry = pendingHardLinks[index]!;
          const relative = entry.normalizedPath.slice(inspected.rootName.length + 1);
          const targetRelative = this.normalizeHardLinkTarget(entry.linkpath!, inspected.rootName);
          const sourcePath = path.join(stagingPath, ...targetRelative.split('/'));
          if (!fs.existsSync(sourcePath)) continue;
          if (!fs.lstatSync(sourcePath).isFile()) {
            throw new Error('O backup contém um hard link que não aponta para um arquivo regular.');
          }
          fs.linkSync(sourcePath, path.join(stagingPath, ...relative.split('/')));
          pendingHardLinks.splice(index, 1);
          linkedCount++;
        }
        if (linkedCount === 0) {
          throw new Error('O backup contém hard links inválidos ou circulares.');
        }
      }

      for (const entry of inspected.entries) {
        if (entry.type !== 'SymbolicLink') continue;
        const relative = entry.normalizedPath.slice(inspected.rootName.length + 1);
        const linkPath = path.join(stagingPath, ...relative.split('/'));
        const target = path.resolve(path.dirname(linkPath), entry.linkpath!);
        const targetIsDirectory = fs.existsSync(target) && fs.statSync(target).isDirectory();
        const targetType = process.platform === 'win32' ? (targetIsDirectory ? 'junction' : 'file') : undefined;
        fs.symlinkSync(process.platform === 'win32' && targetIsDirectory ? target : entry.linkpath!, linkPath, targetType);
      }

      fs.renameSync(stagingPath, restorePath);
      restored = true;
      return { success: true, restorePath, entryCount: inspected.entries.length };
    } finally {
      if (!restored && fs.existsSync(stagingPath)) {
        fs.rmSync(stagingPath, { recursive: true, force: true });
      }
    }
  }

  public deleteBackup(id: string): { success: boolean } {
    const found = this.db.listBackups().find((b) => b.id === id);
    if (found && fs.existsSync(found.filePath)) {
      fs.unlinkSync(found.filePath);
    }
    this.db.deleteBackup(id);
    return { success: true };
  }

  private getIndexedBackup(id: string): BackupEntry {
    const backup = this.db.listBackups().find((entry) => entry.id === id);
    if (!backup || !fs.existsSync(backup.filePath)) {
      throw new Error('Backup não encontrado no índice local.');
    }
    const archivePath = path.resolve(backup.filePath);
    if (path.dirname(archivePath) !== path.resolve(this.backupDir)) {
      throw new Error('O caminho do backup está fora da pasta de backups da aplicação.');
    }
    return { ...backup, filePath: archivePath };
  }

  private async inspectArchive(
    archivePath: string
  ): Promise<{ rootName: string; entries: Array<ReadEntry & { normalizedPath: string }> }> {
    const entries: Array<ReadEntry & { normalizedPath: string }> = [];
    const paths = new Map<string, ReadEntry['type']>();
    let rootName: string | null = null;
    let rootDirectoryFound = false;

    await list({
      file: archivePath,
      strict: true,
      maxDecompressionRatio: 1000,
      platform: process.platform === 'win32' ? 'win32' : 'posix',
      onEntry: (entry) => {
        if (entry.path.includes('\\')) {
          throw new Error('O backup contém um caminho não portável entre sistemas.');
        }
        const normalizedPath = entry.path;
        const parts = normalizedPath.split('/').filter(Boolean);
        if (
          !normalizedPath ||
          normalizedPath.includes('\\') ||
          path.posix.isAbsolute(normalizedPath) ||
          path.win32.parse(normalizedPath).root !== '' ||
          parts.some((part) => part === '..' || part === '.') ||
          parts.length === 0
        ) {
          throw new Error('O backup contém um caminho absoluto ou inválido.');
        }
        if (process.platform === 'win32' && parts.some((part) => this.isInvalidWindowsPathPart(part))) {
          throw new Error('O backup contém um nome de arquivo incompatível com o Windows.');
        }

        if (rootName === null) rootName = parts[0]!;
        if (this.archivePathKey(parts[0]!) !== this.archivePathKey(rootName)) {
          throw new Error('O backup deve conter um único diretório de projeto na raiz.');
        }
        if (parts.length === 1 && entry.type === 'Directory') rootDirectoryFound = true;

        const key = parts.join('/');
        const comparableKey = this.archivePathKey(key);
        const existingType = paths.get(comparableKey);
        if (existingType && !(existingType === 'Directory' && entry.type === 'Directory')) {
          throw new Error(`O backup contém entradas duplicadas: ${key}`);
        }
        paths.set(comparableKey, entry.type);

        if (!['File', 'Directory', 'SymbolicLink', 'Link'].includes(entry.type)) {
          throw new Error(`O backup contém um tipo de arquivo não permitido: ${entry.type}`);
        }
        if (entry.type === 'SymbolicLink' || entry.type === 'Link') {
          const linkTarget = entry.linkpath ?? '';
          const targetParts = linkTarget.split('/').filter((part) => part && part !== '.' && part !== '..');
          if (
            !linkTarget ||
            linkTarget.includes('\\') ||
            path.posix.isAbsolute(linkTarget) ||
            path.win32.parse(linkTarget).root !== '' ||
            (entry.type === 'Link' && linkTarget.split('/').includes('..')) ||
            (process.platform === 'win32' && targetParts.some((part) => this.isInvalidWindowsPathPart(part)))
          ) {
            throw new Error('O backup contém um link com destino absoluto ou inválido.');
          }
        }
        entries.push(Object.assign(entry, { normalizedPath: key }));
      },
    });

    if (entries.length === 0 || !rootName || !rootDirectoryFound) {
      throw new Error('O backup está vazio ou não contém a raiz do projeto.');
    }
    this.validateLinks(entries, rootName);
    return { rootName, entries };
  }

  private validateLinks(entries: Array<ReadEntry & { normalizedPath: string }>, rootName: string): void {
    const relativePath = (entry: ReadEntry & { normalizedPath: string }) =>
      entry.normalizedPath.slice(rootName.length + 1);
    const symlinkPaths = entries
      .filter((entry) => entry.type === 'SymbolicLink')
      .map(relativePath)
      .map((entryPath) => this.archivePathKey(entryPath));
    for (const linkPath of symlinkPaths) {
      if (entries.some((entry) => this.archivePathKey(relativePath(entry)).startsWith(`${linkPath}/`))) {
        throw new Error('O backup contém arquivos dentro de um link simbólico.');
      }
    }

    for (const entry of entries) {
      if (entry.type === 'Link') {
        const target = this.normalizeHardLinkTarget(entry.linkpath!, rootName);
        const comparableTarget = this.archivePathKey(target);
        const targetEntry = entries.find(
          (candidate) => this.archivePathKey(relativePath(candidate)) === comparableTarget
        );
        if (!targetEntry || !['File', 'Link'].includes(targetEntry.type)) {
          throw new Error('O backup contém um hard link que não aponta para um arquivo do projeto.');
        }
        if (symlinkPaths.some((linkPath) => comparableTarget.startsWith(`${linkPath}/`))) {
          throw new Error('O backup contém um hard link que atravessa um link simbólico.');
        }
        continue;
      }

      if (entry.type !== 'SymbolicLink') continue;
      const entryRelativePath = relativePath(entry);
      const resolvedTarget = path.posix.normalize(
        path.posix.join(path.posix.dirname(entryRelativePath), entry.linkpath!)
      );
      if (resolvedTarget === '..' || resolvedTarget.startsWith('../') || path.posix.isAbsolute(resolvedTarget)) {
        throw new Error('O backup contém um link simbólico que sai da pasta do projeto.');
      }
      const targetParts = resolvedTarget.split('/').filter(Boolean);
      for (let length = 1; length <= targetParts.length; length++) {
        if (symlinkPaths.includes(this.archivePathKey(targetParts.slice(0, length).join('/')))) {
          throw new Error('O backup contém links simbólicos encadeados; a restauração foi cancelada por segurança.');
        }
      }
    }
  }

  private normalizeHardLinkTarget(target: string, rootName: string): string {
    const parts = target.split('/').filter((part) => part && part !== '.');
    if (parts[0] && this.archivePathKey(parts[0]) === this.archivePathKey(rootName)) parts.shift();
    if (parts.length === 0 || parts.some((part) => part === '..')) {
      throw new Error('O backup contém um hard link com destino inválido.');
    }
    return parts.join('/');
  }

  private archivePathKey(value: string): string {
    return process.platform === 'win32' ? value.toLowerCase() : value;
  }

  private isInvalidWindowsPathPart(value: string): boolean {
    return (
      /[<>:"|?*]/.test(value) ||
      /[. ]$/.test(value) ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)
    );
  }
}
