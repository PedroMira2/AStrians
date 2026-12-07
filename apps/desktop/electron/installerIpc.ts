import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { BrowserWindow, app, dialog, ipcMain } from 'electron';
import { assertNotCriticalOsPath } from '@nexus/contracts';

const execFileAsync = promisify(execFile);

export interface InstallerSystemInfo {
  platform: NodeJS.Platform;
  osLabel: string;
  osDetail: string;
  arch: string;
  ramGb: number;
  freeDiskGb: number | null;
  compatible: boolean;
  compatibilityNotes: string[];
  sourceDir: string;
  defaultInstallDir: string;
  appVersion: string;
  hasFuse2: boolean;
}

export interface InstallerRunOptions {
  targetDir: string;
  desktopShortcut: boolean;
  startMenuShortcut: boolean;
  registerApp: boolean;
}

export interface InstallerRunResult {
  ok: boolean;
  installedDir: string;
  executablePath: string;
  message: string;
}

function detectLinuxFuse2(): boolean {
  if (process.platform !== 'linux') return true;
  return (
    fs.existsSync('/lib/x86_64-linux-gnu/libfuse.so.2') ||
    fs.existsSync('/usr/lib64/libfuse.so.2') ||
    fs.existsSync('/usr/lib/libfuse.so.2')
  );
}

function readLinuxDistroName(): string {
  try {
    const raw = fs.readFileSync('/etc/os-release', 'utf8');
    const match = raw.match(/^PRETTY_NAME="?(.*?)"?$/m);
    if (match?.[1]) return match[1];
  } catch {
    // ignore
  }
  return 'Linux';
}

export function detectOsLabel(platform: NodeJS.Platform = process.platform, release: string = os.release()): {
  osLabel: string;
  osDetail: string;
} {
  if (platform === 'win32') {
    const parts = release.split('.');
    const build = Number.parseInt(parts[2] ?? '0', 10) || 0;
    if (build >= 22000) {
      return { osLabel: 'Windows 11', osDetail: `Build ${build} (x64)` };
    }
    if (build >= 10240) {
      return { osLabel: 'Windows 10', osDetail: `Build ${build} (x64)` };
    }
    return { osLabel: `Windows (${release})`, osDetail: `Build ${build}` };
  }
  if (platform === 'linux') {
    return { osLabel: readLinuxDistroName(), osDetail: `Kernel ${release}` };
  }
  return { osLabel: platform, osDetail: release };
}

export function getFreeDiskGb(targetPath: string): number | null {
  try {
    let probe = path.resolve(targetPath);
    while (!fs.existsSync(probe)) {
      const parent = path.dirname(probe);
      if (parent === probe) break;
      probe = parent;
    }
    const stat = fs.statfsSync(probe);
    return Number(((Number(stat.bavail) * Number(stat.bsize)) / 1024 ** 3).toFixed(1));
  } catch {
    return null;
  }
}

export function inspectInstallerSystem(sourceDirOverride?: string): InstallerSystemInfo {
  const platform = process.platform;
  const { osLabel, osDetail } = detectOsLabel(platform, os.release());
  const arch = process.arch;
  const ramGb = Number((os.totalmem() / 1024 ** 3).toFixed(1));
  const hasFuse2 = detectLinuxFuse2();
  const appVersion = app.getVersion();

  const defaultInstallDir =
    platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'AStrians Nexus')
      : path.join(os.homedir(), '.local', 'share', 'AStriansNexus');

  const sourceDir = sourceDirOverride ?? path.dirname(app.getPath('exe'));
  const freeDiskGb = getFreeDiskGb(defaultInstallDir);

  const notes: string[] = [];
  let compatible = true;

  if (arch !== 'x64') {
    compatible = false;
    notes.push(`Arquitetura ${arch} não suportada (requer 64 bits / x64).`);
  } else {
    notes.push('Arquitetura 64 bits (x64) validada.');
  }

  if (freeDiskGb !== null && freeDiskGb < 0.45) {
    compatible = false;
    notes.push(`Espaço livre insuficiente (${freeDiskGb} GB). Mínimo recomendado: 0.5 GB.`);
  } else if (freeDiskGb !== null) {
    notes.push(`Espaço livre em disco: ${freeDiskGb} GB.`);
  }

  if (platform === 'linux' && !hasFuse2) {
    notes.push('FUSE2 ausente: o lançador aplicará APPIMAGE_EXTRACT_AND_RUN=1 automaticamente.');
  }

  if (platform === 'win32') {
    notes.push(`${osLabel} compatível com instalação nativa (sem privilégios de administrador necessários).`);
  }

  return {
    platform,
    osLabel,
    osDetail,
    arch,
    ramGb,
    freeDiskGb,
    compatible,
    compatibilityNotes: notes,
    sourceDir,
    defaultInstallDir,
    appVersion,
    hasFuse2,
  };
}

function collectFilesRecursive(rootDir: string, currentDir = rootDir): Array<{ relPath: string; fullPath: string }> {
  const out: Array<{ relPath: string; fullPath: string }> = [];
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = path.join(currentDir, entry.name);
    const relPath = path.relative(rootDir, fullPath);
    // Omite o marcador installer.mode para a cópia instalada abrir a aplicação completa
    if (relPath.replace(/\\/g, '/') === 'resources/installer.mode' || relPath === 'installer.mode') {
      continue;
    }
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursive(rootDir, fullPath));
    } else if (entry.isFile()) {
      out.push({ relPath, fullPath });
    }
  }
  return out;
}

/**
 * Copia a árvore empacotada para o diretório de destino, convertendo o executável
 * de instalação (`Instalar AStrians Nexus.exe`) no executável principal (`AStrians Nexus.exe`)
 * e omitindo `resources/installer.mode`.
 */
export function copyInstallTree(
  sourceDir: string,
  targetDir: string,
  onProgress?: (percent: number, message: string) => void
): { copiedFiles: number; executablePath: string } {
  const resolvedSrc = path.resolve(sourceDir);
  const resolvedDest = path.resolve(targetDir);
  if (resolvedSrc === resolvedDest) {
    throw new Error('Escolha uma pasta de destino diferente da pasta do instalador.');
  }

  const files = collectFilesRecursive(resolvedSrc);
  if (files.length === 0) {
    throw new Error(`Nenhum ficheiro encontrado na origem: ${resolvedSrc}`);
  }

  fs.mkdirSync(resolvedDest, { recursive: true });
  let copiedFiles = 0;

  for (let i = 0; i < files.length; i += 1) {
    const item = files[i]!;
    let destRel = item.relPath;
    if (path.dirname(destRel) === '.' && path.basename(destRel).toLowerCase() === 'instalar astrians nexus.exe') {
      destRel = 'AStrians Nexus.exe';
    }
    const destFull = path.join(resolvedDest, destRel);
    fs.mkdirSync(path.dirname(destFull), { recursive: true });
    fs.copyFileSync(item.fullPath, destFull);
    copiedFiles += 1;

    if (onProgress && (i % 15 === 0 || i === files.length - 1)) {
      const pct = 15 + Math.round(((i + 1) / files.length) * 65);
      onProgress(pct, `A copiar ficheiros (${i + 1}/${files.length})...`);
    }
  }

  const executableName = process.platform === 'win32' ? 'AStrians Nexus.exe' : 'astrians-nexus';
  const executablePath = path.join(resolvedDest, executableName);
  return { copiedFiles, executablePath };
}

async function createWindowsShortcutsAndRegistry(
  targetDir: string,
  executablePath: string,
  options: InstallerRunOptions
): Promise<void> {
  const iconCandidate = path.join(targetDir, 'resources', 'build', 'icon.ico');
  const iconPath = fs.existsSync(iconCandidate) ? iconCandidate : executablePath;

  const psCommands: string[] = [];
  if (options.startMenuShortcut || options.desktopShortcut) {
    psCommands.push('$wsh = New-Object -ComObject WScript.Shell');
    const esc = (s: string) => s.replace(/'/g, "''");
    if (options.startMenuShortcut) {
      psCommands.push(
        `$lnk1 = Join-Path ([Environment]::GetFolderPath('Programs')) 'AStrians Nexus.lnk'; ` +
          `$s1 = $wsh.CreateShortcut($lnk1); $s1.TargetPath = '${esc(executablePath)}'; ` +
          `$s1.WorkingDirectory = '${esc(targetDir)}'; $s1.IconLocation = '${esc(iconPath)},0'; $s1.Save()`
      );
    }
    if (options.desktopShortcut) {
      psCommands.push(
        `$lnk2 = Join-Path ([Environment]::GetFolderPath('Desktop')) 'AStrians Nexus.lnk'; ` +
          `$s2 = $wsh.CreateShortcut($lnk2); $s2.TargetPath = '${esc(executablePath)}'; ` +
          `$s2.WorkingDirectory = '${esc(targetDir)}'; $s2.IconLocation = '${esc(iconPath)},0'; $s2.Save()`
      );
    }
  }

  if (psCommands.length > 0) {
    const encoded = Buffer.from(psCommands.join('; '), 'utf16le').toString('base64');
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { shell: false, windowsHide: true }
    );
  }

  if (options.registerApp) {
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AStriansNexus';
    const entries: Array<[string, string, string]> = [
      ['DisplayName', 'REG_SZ', 'AStrians Nexus'],
      ['DisplayVersion', 'REG_SZ', app.getVersion()],
      ['Publisher', 'REG_SZ', 'AStrians'],
      ['InstallLocation', 'REG_SZ', targetDir],
      ['DisplayIcon', 'REG_SZ', iconPath],
      ['UninstallString', 'REG_SZ', `"${executablePath}" --uninstall`],
      ['NoModify', 'REG_DWORD', '1'],
      ['NoRepair', 'REG_DWORD', '1'],
    ];
    for (const [name, type, data] of entries) {
      await execFileAsync('reg.exe', ['add', key, '/v', name, '/t', type, '/d', data, '/f'], {
        shell: false,
        windowsHide: true,
      });
    }
  }
}

export function registerInstallerIpcHandlers(getWindow: () => BrowserWindow | null): void {
  const sendProgress = (percent: number, message: string) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('installer:progress', { percent, message });
    }
  };

  ipcMain.handle('installer:inspect', () => inspectInstallerSystem());

  ipcMain.handle('installer:choose-dir', async (_e, currentDir?: unknown) => {
    const win = getWindow();
    if (!win) return null;
    const res = await dialog.showOpenDialog(win, {
      title: 'Escolher pasta de instalação — AStrians Nexus',
      defaultPath: typeof currentDir === 'string' && currentDir.trim() ? currentDir : undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const chosen = res.filePaths[0];
    return path.basename(chosen).toLowerCase() === 'astrians nexus'
      ? chosen
      : path.join(chosen, 'AStrians Nexus');
  });

  ipcMain.handle('installer:run', async (_e, rawOptions: unknown): Promise<InstallerRunResult> => {
    const opts = (typeof rawOptions === 'object' && rawOptions !== null ? rawOptions : {}) as Partial<InstallerRunOptions>;
    const info = inspectInstallerSystem();
    const targetDir = assertNotCriticalOsPath(opts.targetDir || info.defaultInstallDir);

    const normalized: InstallerRunOptions = {
      targetDir,
      desktopShortcut: opts.desktopShortcut !== false,
      startMenuShortcut: opts.startMenuShortcut !== false,
      registerApp: opts.registerApp !== false,
    };

    sendProgress(5, 'A preparar pasta de destino...');

    if (process.platform === 'win32') {
      try {
        await execFileAsync('taskkill.exe', ['/F', '/IM', 'AStrians Nexus.exe'], {
          shell: false,
          windowsHide: true,
        });
      } catch {
        // Aplicação não estava em execução
      }

      const { copiedFiles, executablePath } = copyInstallTree(info.sourceDir, targetDir, sendProgress);
      sendProgress(85, 'A criar atalhos e registo do Windows...');
      await createWindowsShortcutsAndRegistry(targetDir, executablePath, normalized);
      sendProgress(100, `Instalação concluída (${copiedFiles} ficheiros).`);

      return {
        ok: true,
        installedDir: targetDir,
        executablePath,
        message: `AStrians Nexus instalado com sucesso em ${targetDir}.`,
      };
    }

    // Fallback gráfico multiplataforma quando corrido em Linux com --installer
    const { copiedFiles, executablePath } = copyInstallTree(info.sourceDir, targetDir, sendProgress);
    const iconCandidate = path.join(targetDir, 'resources', 'build', 'icon.png');
    const appsDir = path.join(os.homedir(), '.local', 'share', 'applications');
    fs.mkdirSync(appsDir, { recursive: true });
    if (normalized.startMenuShortcut) {
      const desktopContent = [
        '[Desktop Entry]',
        'Version=1.0',
        'Type=Application',
        'Name=AStrians Nexus',
        `Exec="${executablePath}" %U`,
        `Icon=${fs.existsSync(iconCandidate) ? iconCandidate : 'system-software-install'}`,
        'Terminal=false',
        'Categories=Utility;Development;Security;',
      ].join('\n');
      fs.writeFileSync(path.join(appsDir, 'astrians-nexus.desktop'), desktopContent, 'utf8');
    }
    sendProgress(100, `Instalação concluída (${copiedFiles} ficheiros).`);
    return {
      ok: true,
      installedDir: targetDir,
      executablePath,
      message: `AStrians Nexus instalado com sucesso em ${targetDir}.`,
    };
  });

  ipcMain.handle('installer:uninstall', async () => {
    const info = inspectInstallerSystem();
    const installDir = path.dirname(app.getPath('exe'));

    if (process.platform === 'win32') {
      const ps = [
        "$d = Join-Path ([Environment]::GetFolderPath('Desktop')) 'AStrians Nexus.lnk'",
        "$p = Join-Path ([Environment]::GetFolderPath('Programs')) 'AStrians Nexus.lnk'",
        'if (Test-Path $d) { Remove-Item -Force $d }',
        'if (Test-Path $p) { Remove-Item -Force $p }',
      ].join('; ');
      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
        { shell: false, windowsHide: true }
      ).catch(() => {});

      await execFileAsync(
        'reg.exe',
        ['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AStriansNexus', '/f'],
        { shell: false, windowsHide: true }
      ).catch(() => {});

      // Agenda eliminação da pasta instalada após encerrar este processo
      if (path.basename(installDir).toLowerCase().includes('astrians')) {
        spawn('cmd.exe', ['/c', `ping 127.0.0.1 -n 3 >nul & rmdir /s /q "${installDir}"`], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
          shell: false,
        }).unref();
      }
      return { ok: true, message: `Atalhos e registo removidos (${info.osLabel}).` };
    }

    const desktopEntry = path.join(os.homedir(), '.local', 'share', 'applications', 'astrians-nexus.desktop');
    if (fs.existsSync(desktopEntry)) fs.rmSync(desktopEntry, { force: true });
    return { ok: true, message: 'Atalhos removidos com sucesso.' };
  });

  ipcMain.handle('installer:launch-installed', (_e, executablePath: unknown) => {
    if (typeof executablePath === 'string' && fs.existsSync(executablePath)) {
      spawn(executablePath, [], {
        cwd: path.dirname(executablePath),
        detached: true,
        stdio: 'ignore',
        shell: false,
      }).unref();
    }
    setTimeout(() => app.quit(), 200);
    return true;
  });

  ipcMain.handle('installer:close', () => {
    app.quit();
    return true;
  });
}
