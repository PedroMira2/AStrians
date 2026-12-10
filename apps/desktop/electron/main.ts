import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, Menu, Tray, nativeImage, nativeTheme, powerSaveBlocker, session } from 'electron';
import { AIGatewayService } from '@nexus/ai-gateway';
import { CloudSyncService } from '@nexus/cloud-sync';
import { NexusDatabase } from '@nexus/database';
import {
  BackupManager,
  CloudflareTunnelManager,
  MultiHostEngine,
  PocketBaseManager,
} from '@nexus/host-engines';
import { RadarInvestService } from '@nexus/invest-core';
import { MediaCaptureService } from '@nexus/media-capture';
import { ReStudioService } from '@nexus/re-core';
import {
  QuarantineVault,
  RealtimeShieldManager,
  cleanSelectedTargets,
  cleanSystemOrphans,
  runDirectoryScan,
} from '@nexus/security-engines';
import { registerIpcHandlers } from './ipc.js';
import { CoreEventBus } from './kernel/eventBus.js';
import { ModuleRegistry } from './kernel/moduleRegistry.js';
import { NotificationService } from './kernel/notifier.js';
import { CoreScheduler } from './kernel/scheduler.js';
import { SecretsVault } from './kernel/secretsVault.js';
import { TaskManager } from './kernel/taskManager.js';
import { createPlatformAdapter } from './platform/index.js';
import { CaptureBrowserManager } from './sidecars/captureWindow.js';
import { VoiceSidecarManager } from './sidecars/voiceSidecar.js';
import { registerInstallerIpcHandlers } from './installerIpc.js';
import { checkAppUpdates } from './updater.js';
import { resolveEffectiveProjectsRoot } from './workspaceRoot.js';

let mainWindow: BrowserWindow | null = null;
let db: NexusDatabase | null = null;
let hostEngine: MultiHostEngine | null = null;
let voiceSidecar: VoiceSidecarManager | null = null;
let captureBrowser: CaptureBrowserManager | null = null;
let scheduler: CoreScheduler | null = null;
let shieldManager: RealtimeShieldManager | null = null;
let tunnelManager: CloudflareTunnelManager | null = null;
let pocketbaseManager: PocketBaseManager | null = null;
let tray: Tray | null = null;
let powerBlockerId: number | null = null;
let isQuitting = false;
let updateStartupTimer: ReturnType<typeof setTimeout> | null = null;
let updateIntervalTimer: ReturnType<typeof setInterval> | null = null;

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath ?? '', 'build', 'icon.png'),
    path.join(app.getAppPath(), 'build', 'icon.png'),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

function applyWindowTheme(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const { background, dark } = resolveWindowTheme();
  mainWindow.setBackgroundColor(background);
  if (process.platform === 'win32') {
    try {
      mainWindow.setTitleBarOverlay({
        color: background,
        symbolColor: dark ? '#f4f4f2' : '#141413',
        height: 48,
      });
    } catch {
      // Older Windows builds may not support runtime overlay updates.
    }
  }
}

function resolveWindowTheme(): { background: string; dark: boolean } {
  const theme = db?.getSettings().theme ?? 'system';
  const dark = theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors);
  return { background: dark ? '#0b0b0d' : '#f7f7f5', dark };
}

function createMainWindow(): BrowserWindow {
  const appRoot = app.getAppPath();
  const iconPath = resolveAppIconPath();
  const { background, dark } = resolveWindowTheme();
  // Only Windows gets the integrated title bar for now: Linux WCO depends on the
  // desktop environment and would need its own window-control implementation.
  const useTitleBarOverlay = process.platform === 'win32';
  const win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: 'AStrians Nexus',
    icon: iconPath,
    backgroundColor: background,
    ...(useTitleBarOverlay
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: background,
            symbolColor: dark ? '#f4f4f2' : '#141413',
            height: 48,
          },
        }
      : {}),
    show: false,
    webPreferences: {
      preload: path.join(appRoot, 'dist-electron', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  Menu.setApplicationMenu(null);

  // Bloqueia abertura de popups e navegação para origens externas no renderer principal
  win.webContents.setWindowOpenHandler?.(() => ({ action: 'deny' }));
  const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
  win.webContents.on?.('will-navigate', (event, targetUrl) => {
    const allowedDev = !app.isPackaged && targetUrl.startsWith(devUrl);
    if (!targetUrl.startsWith('file://') && !allowedDev) {
      event.preventDefault();
    }
  });
  const prodHtml = path.join(appRoot, 'dist', 'index.html');

  if (!app.isPackaged && process.env.NODE_ENV !== 'production') {
    win.loadURL(devUrl).catch(() => win.loadFile(prodHtml));
  } else {
    win.loadFile(prodHtml);
  }

  win.once('ready-to-show', () => win.show());
  win.on('close', (event) => {
    const minimizeToTray = db?.getSettings().minimizeToTray ?? false;
    if (!isQuitting && minimizeToTray && tray) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => {
    mainWindow = null;
  });

  return win;
}

function applyPowerSettings(antiSleep: boolean): void {
  if (antiSleep && powerBlockerId === null) {
    powerBlockerId = powerSaveBlocker.start('prevent-app-suspension');
  } else if (!antiSleep && powerBlockerId !== null) {
    if (powerSaveBlocker.isStarted(powerBlockerId)) {
      powerSaveBlocker.stop(powerBlockerId);
    }
    powerBlockerId = null;
  }
}

function setupTray(): void {
  try {
    const iconPath = resolveAppIconPath();
    const trayImage = iconPath
      ? nativeImage.createFromPath(iconPath).resize({ width: 22, height: 22 })
      : nativeImage.createEmpty();
    tray = new Tray(trayImage);
    tray.setToolTip('AStrians Nexus');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Abrir AStrians Nexus', click: () => mainWindow?.show() },
        { type: 'separator' },
        {
          label: 'Sair Completamente',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ])
    );
    tray.on('double-click', () => mainWindow?.show());
  } catch {
    // Alguns ambientes Linux/Wayland sem AppIndicator não suportam tray
    tray = null;
  }
}

function createInstallerWindow(mode: 'installer' | 'uninstall'): BrowserWindow {
  const appRoot = app.getAppPath();
  const win = new BrowserWindow({
    width: 660,
    height: 540,
    resizable: false,
    title: mode === 'uninstall' ? 'Desinstalar AStrians Nexus' : 'Instalador AStrians Nexus',
    icon: resolveAppIconPath(),
    backgroundColor: '#131316',
    show: false,
    webPreferences: {
      preload: path.join(appRoot, 'dist-electron', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  Menu.setApplicationMenu(null);
  win.webContents.setWindowOpenHandler?.(() => ({ action: 'deny' }));
  const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
  const prodHtml = path.join(appRoot, 'dist', 'index.html');
  if (!app.isPackaged && process.env.NODE_ENV !== 'production') {
    win.loadURL(`${devUrl}?mode=${mode}`).catch(() => win.loadFile(prodHtml, { query: { mode } }));
  } else {
    win.loadFile(prodHtml, { query: { mode } });
  }
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    mainWindow = null;
  });
  return win;
}

app.whenReady().then(() => {
  // Permissões mínimas explícitas na sessão principal (apenas microfone local para Vocalis)
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'media');
  });

  const isUninstallMode = process.argv.includes('--uninstall');
  const isInstallerMode =
    process.argv.includes('--installer') ||
    (Boolean(process.resourcesPath) && fs.existsSync(path.join(process.resourcesPath, 'installer.mode')));

  if (isUninstallMode || isInstallerMode) {
    registerInstallerIpcHandlers(() => mainWindow);
    mainWindow = createInstallerWindow(isUninstallMode ? 'uninstall' : 'installer');
    return;
  }

  const userDataDir = app.getPath('userData');
  const bus = new CoreEventBus();
  db = new NexusDatabase(userDataDir);
  const vault = new SecretsVault(userDataDir);
  const tasks = new TaskManager(db, bus);
  const modules = new ModuleRegistry(db);
  const adapter = createPlatformAdapter();

  const ai = new AIGatewayService({
    getGeminiKey: () => vault.getSecret('GEMINI_API_KEY'),
    getOllamaUrl: () => db!.getSettings().ollamaUrl,
    getDefaultGeminiModel: () => db!.getSettings().geminiModel,
    getDefaultOllamaModel: () => db!.getSettings().ollamaModel,
  });

  const quarantine = new QuarantineVault(userDataDir, db, () => vault.getOrCreateQuarantineKey());

  hostEngine = new MultiHostEngine(db, adapter, ({ projectId, category, message }) => {
    bus.emit('host:log', {
      projectId,
      time: new Date().toLocaleTimeString(),
      category,
      message,
    });
  });

  const backupManager = new BackupManager(userDataDir, db);
  const savedSettings = db.getSettings();
  const defaultProjectsRoot = path.resolve(app.getAppPath(), '..', '..', '..');
  const effectiveProjectsRoot = resolveEffectiveProjectsRoot(
    defaultProjectsRoot,
    savedSettings.customWorkspaceRoot
  );
  const reStudio = new ReStudioService({ projectsRootDir: effectiveProjectsRoot });
  voiceSidecar = new VoiceSidecarManager(userDataDir, effectiveProjectsRoot, db, vault);
  const radarInvest = new RadarInvestService(db, ai);
  const mediaCapture = new MediaCaptureService(path.join(app.getPath('downloads'), 'Nexus_Media_Captures'), db);
  captureBrowser = new CaptureBrowserManager(mediaCapture);
  const cloudSync = new CloudSyncService(db);
  const notifier = new NotificationService(db, bus);
  scheduler = new CoreScheduler(db);
  shieldManager = new RealtimeShieldManager((shield, threat) => {
    const entry = db!.addAuditLog({
      moduleId: 'system-guard',
      action: `${shield}: ameaça bloqueada`,
      severity: 'critical',
      details: `${threat.threatName ?? 'Suspeito'} em ${threat.filePath}`,
    });
    bus.emit('audit:logged', entry);
    bus.emit('security:threat', { shield, threat, quarantined: false });
    void notifier.notify(shield, `${threat.fileName}: ${threat.threatName ?? 'Ameaça detetada'}`, 'warning');
  });
  shieldManager.configure(savedSettings.shields);
  shieldManager.start();
  tunnelManager = new CloudflareTunnelManager(userDataDir);
  pocketbaseManager = new PocketBaseManager(userDataDir);

  applyPowerSettings(db.getSettings().antiSleep);
  setupTray();

  scheduler.registerJob(
    {
      id: 'daily_radar_invest',
      moduleId: 'radar-invest',
      name: 'RadarInvest — Atualização Periódica',
      intervalMinutes: 1440,
      enabled: false,
    },
    async () => {
      const settings = db!.getSettings();
      if (!settings.enabledModules['radar-invest']) return;
      const res = await radarInvest.runScan();
      if (res.ok && res.report) {
        await notifier.notify('RadarInvest Agendado', `${res.report.opportunities.length} oportunidades atualizadas.`, 'info');
      }
    }
  );

  scheduler.registerJob(
    {
      id: 'host_health_monitor',
      moduleId: 'cloud-host',
      name: 'Cloud Host — Monitorização 24/7 & Auto-Restart',
      intervalMinutes: 1,
      enabled: false,
    },
    async () => {
      const settings = db!.getSettings();
      if (!settings.enabledModules['cloud-host']) return;
      await hostEngine!.checkAllRunningHealth({
        autoRestart: Boolean(settings.hostAutoRestart),
        onAlert: async (ev) => {
          const title = ev.restarted ? 'Cloud Host: Auto-Restart Efetuado' : 'Cloud Host: Projeto Offline';
          const body = `${ev.name ?? ev.projectId} (:${ev.port ?? '?'}) — ${ev.error ?? 'Falha HTTP'}${ev.restarted ? ' • Reiniciado automaticamente.' : ''}`;
          const entry = db!.addAuditLog({
            moduleId: 'cloud-host',
            action: title,
            severity: ev.restarted ? 'warning' : 'error',
            details: body,
          });
          bus.emit('audit:logged', entry);
          await notifier.notify(title, body, ev.restarted ? 'warning' : 'error');
        },
      });
    }
  );

  scheduler.registerJob(
    {
      id: 'system_cache_cleanup',
      moduleId: 'system-guard',
      name: 'System Guard — Limpeza Segura de Caches & Órfãos',
      intervalMinutes: 10080,
      enabled: false,
    },
    async () => {
      const settings = db!.getSettings();
      if (!settings.enabledModules['system-guard']) return;
      const ids = [...adapter.getBrowserCacheTargets(), ...adapter.getSystemJunkTargets()].map((t) => t.id);
      const res = cleanSelectedTargets(adapter, ids);
      cleanSystemOrphans([]);
      const pruned = db!.pruneOldRecords({ keepAuditLogs: 1000, keepTaskDays: 30 });
      const msg = `${res.cleanedFiles} ficheiros removidos (${(res.cleanedBytes / 1048576).toFixed(2)} MB); retenção SQLite: -${pruned.deletedAuditLogs} logs, -${pruned.deletedTasks} tarefas.`;
      const entry = db!.addAuditLog({
        moduleId: 'system-guard',
        action: 'Limpeza Agendada Executada',
        severity: 'info',
        details: msg,
      });
      bus.emit('audit:logged', entry);
      await notifier.notify('Limpeza Agendada', msg, 'info');
    }
  );

  scheduler.registerJob(
    {
      id: 'downloads_security_audit',
      moduleId: 'system-guard',
      name: 'System Guard — Verificação Rápida em Downloads',
      intervalMinutes: 1440,
      enabled: false,
    },
    async () => {
      const settings = db!.getSettings();
      if (!settings.enabledModules['system-guard']) return;
      const dlDir = path.join(os.homedir(), 'Downloads');
      if (!fs.existsSync(dlDir)) return;
      const summary = await runDirectoryScan([dlDir], 500);
      const msg = `${summary.scannedFiles} ficheiros verificados; ${summary.threats.length} ameaça(s).`;
      const entry = db!.addAuditLog({
        moduleId: 'system-guard',
        action: 'Auditoria Agendada Downloads',
        severity: summary.threats.length > 0 ? 'warning' : 'info',
        details: msg,
      });
      bus.emit('audit:logged', entry);
      if (summary.threats.length > 0) {
        await notifier.notify('Alerta em Downloads', msg, 'warning');
      }
    }
  );

  registerIpcHandlers({
    db,
    bus,
    vault,
    tasks,
    modules,
    adapter,
    ai,
    quarantine,
    hostEngine,
    backupManager,
    reStudio,
    voiceSidecar,
    radarInvest,
    mediaCapture,
    captureBrowser,
    cloudSync,
    scheduler,
    notifier,
    shieldManager,
    tunnelManager,
    pocketbaseManager,
    applyPowerSettings,
    applyWindowTheme,
    getWindow: () => mainWindow,
    defaultProjectsRoot,
    userDataDir,
  });

  // Encaminhar eventos do núcleo para o renderer de forma segura
  bus.on('task:updated', (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('task:updated', payload);
    }
  });
  bus.on('host:log', (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('host:log', payload);
    }
  });
  bus.on('audit:logged', (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('audit:logged', payload);
    }
  });
  bus.on('security:threat', (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('security:threat', payload);
    }
  });

  mainWindow = createMainWindow();

  const runSilentUpdateCheck = async () => {
    try {
      const cfg = db?.getSettings();
      if (!cfg || cfg.autoCheckUpdates === false) return;
      const res = await checkAppUpdates({
        feedUrl: cfg.updateFeedUrl || undefined,
        token: vault.getSecret('GITHUB_UPDATE_TOKEN') ?? undefined,
      });
      if (res.updateAvailable) {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('app:update-status', res);
        }
        await notifier.notify(
          `Atualização v${res.latestVersion ?? ''} Disponível`,
          'Nova versão do AStrians Nexus pronta para instalar em 1 clique.',
          'info'
        );
      }
    } catch {
      // Silencioso offline
    }
  };

  updateStartupTimer = setTimeout(() => {
    void runSilentUpdateCheck();
  }, 4000);
  updateIntervalTimer = setInterval(() => {
    void runSilentUpdateCheck();
  }, 6 * 60 * 60 * 1000);
});

app.on('before-quit', async () => {
  isQuitting = true;
  if (updateStartupTimer) clearTimeout(updateStartupTimer);
  if (updateIntervalTimer) clearInterval(updateIntervalTimer);
  applyPowerSettings(false);
  scheduler?.stopAll();
  shieldManager?.stop();
  tunnelManager?.stopTunnel();
  await pocketbaseManager?.stop();
  captureBrowser?.close();
  voiceSidecar?.stop();
  await hostEngine?.stopAll();
  db?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
