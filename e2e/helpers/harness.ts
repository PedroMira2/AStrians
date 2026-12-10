import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserWindow } from 'electron';
import { AIGatewayService } from '@nexus/ai-gateway';
import { CloudSyncService } from '@nexus/cloud-sync';
import type { AppSettings, NexusEventMap, PlatformAdapter } from '@nexus/contracts';
import { NexusDatabase } from '@nexus/database';
import {
  BackupManager,
  CloudflareTunnelManager,
  MultiHostEngine,
  PocketBaseManager,
} from '@nexus/host-engines';
import { RadarInvestService } from '@nexus/invest-core';
import { MediaCaptureService, type MediaCaptureServiceOptions } from '@nexus/media-capture';
import { ReStudioService } from '@nexus/re-core';
import { QuarantineVault, RealtimeShieldManager } from '@nexus/security-engines';
import { registerIpcHandlers, type KernelContext } from '../../apps/desktop/electron/ipc.js';
import { CoreEventBus } from '../../apps/desktop/electron/kernel/eventBus.js';
import { ModuleRegistry } from '../../apps/desktop/electron/kernel/moduleRegistry.js';
import { NotificationService } from '../../apps/desktop/electron/kernel/notifier.js';
import { CoreScheduler } from '../../apps/desktop/electron/kernel/scheduler.js';
import { SecretsVault } from '../../apps/desktop/electron/kernel/secretsVault.js';
import { TaskManager } from '../../apps/desktop/electron/kernel/taskManager.js';
import { createPlatformAdapter } from '../../apps/desktop/electron/platform/index.js';
import { CaptureBrowserManager } from '../../apps/desktop/electron/sidecars/captureWindow.js';
import { VoiceSidecarManager } from '../../apps/desktop/electron/sidecars/voiceSidecar.js';
import {
  electronMock,
  MockBrowserWindow,
  type ElectronMockController,
  type MockDesktopNotification,
} from './electronMock.js';
import { BASELINE_FETCH_REF, FETCH_STUB_MARKER, popFetchLayer, pushFetchLayer } from './fetchStub.js';

export interface CapturedNexusEvent<K extends keyof NexusEventMap = keyof NexusEventMap> {
  channel: K;
  payload: NexusEventMap[K];
  timestamp: string;
}

export interface NexusHarnessOptions {
  adapter?: PlatformAdapter;
  projectsRootDir?: string;
  startRealtimeShields?: boolean;
  installOfflineFetchGuard?: boolean;
  safeStorageAvailable?: boolean;
  notificationsSupported?: boolean;
  mediaCaptureOptions?: MediaCaptureServiceOptions;
  preconfigureSettings?: Partial<AppSettings>;
}

export interface NexusHarness {
  tempRoot: string;
  userDataDir: string;
  downloadsDir: string;
  projectsDir: string;
  db: NexusDatabase;
  bus: CoreEventBus;
  vault: SecretsVault;
  modules: ModuleRegistry;
  tasks: TaskManager;
  adapter: PlatformAdapter;
  aiGateway: AIGatewayService;
  quarantine: QuarantineVault;
  multiHost: MultiHostEngine;
  backupManager: BackupManager;
  reStudio: ReStudioService;
  voiceSidecar: VoiceSidecarManager;
  radarInvest: RadarInvestService;
  mediaCapture: MediaCaptureService;
  captureBrowser: CaptureBrowserManager;
  cloudSync: CloudSyncService;
  notifier: NotificationService;
  scheduler: CoreScheduler;
  shieldManager: RealtimeShieldManager;
  tunnelManager: CloudflareTunnelManager;
  pocketbaseManager: PocketBaseManager;
  events: CapturedNexusEvent[];
  discordPayloads: Array<{ content: string; [k: string]: unknown }>;
  desktopNotifications: MockDesktopNotification[];
  electronMock: ElectronMockController;
  mainWindow: InstanceType<typeof MockBrowserWindow>;
  powerBlockerState: { active: boolean };
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>;
  hasHandler(channel: string): boolean;
  listHandlers(): string[];
  dispose(): Promise<void>;
}

const HARNESS_GUARD_MARKER = Symbol.for('nexus.e2e.harnessFetchGuard');
const activeDiscordPayloads = new AsyncLocalStorage<Array<{ content: string; [k: string]: unknown }>>();

type MarkedFetch = typeof fetch & {
  [FETCH_STUB_MARKER]?: boolean;
  [HARNESS_GUARD_MARKER]?: boolean;
  [BASELINE_FETCH_REF]?: typeof fetch;
};

function isLoopbackHost(hostname: string): boolean {
  const clean = hostname.toLowerCase();
  return clean === '127.0.0.1' || clean === 'localhost' || clean === '::1' || clean === '[::1]';
}

export function createTempScopedAdapter(baseAdapter: PlatformAdapter, tempRoot: string): PlatformAdapter {
  const browserCacheDir = path.join(tempRoot, 'mock-browser-cache');
  const systemJunkDir = path.join(tempRoot, 'mock-system-junk');
  const trashDir = path.join(tempRoot, 'mock-trash');
  const autostartDir = path.join(tempRoot, 'mock-autostart');
  fs.mkdirSync(browserCacheDir, { recursive: true });
  fs.mkdirSync(systemJunkDir, { recursive: true });
  fs.mkdirSync(trashDir, { recursive: true });
  fs.mkdirSync(autostartDir, { recursive: true });

  return {
    platform: baseAdapter.platform,
    getBrowserCacheTargets: () => [
      { id: 'e2e_browser_cache', name: 'E2E Browser Cache', path: browserCacheDir, category: 'Navegadores' },
    ],
    getSystemJunkTargets: () => [
      { id: 'e2e_system_junk', name: 'E2E System Junk', path: systemJunkDir, category: 'Sistema' },
    ],
    getDefaultGateway: async () => '127.0.0.1',
    getActiveProcesses: () => baseAdapter.getActiveProcesses(),
    getAutostartEntries: async () => [],
    removeAutostartEntry: async () => ({ success: false, error: 'Blocked in E2E safe adapter' }),
    emptyTrash: async () => {
      fs.rmSync(trashDir, { recursive: true, force: true });
      fs.mkdirSync(trashDir, { recursive: true });
      return { success: true };
    },
    killProcessTree: (pid) => baseAdapter.killProcessTree(pid),
    getBinaryAssetConfig: (tool) => baseAdapter.getBinaryAssetConfig(tool),
  };
}

export async function createNexusHarness(options: NexusHarnessOptions = {}): Promise<NexusHarness> {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-e2e-'));
  const userDataDir = path.join(tempRoot, 'userdata');
  const downloadsDir = path.join(tempRoot, 'downloads');
  const projectsDir = path.join(tempRoot, 'projects');
  const homeDir = path.join(tempRoot, 'home');
  const desktopDir = path.join(tempRoot, 'desktop');

  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(downloadsDir, { recursive: true });
  fs.mkdirSync(projectsDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(desktopDir, { recursive: true });

  if (electronMock.getActiveScopeCount() === 0) {
    electronMock.reset();
  }
  const mockScope = electronMock.createScope();

  let db: NexusDatabase | null = null;
  let shieldManager: RealtimeShieldManager | null = null;
  let scheduler: CoreScheduler | null = null;
  const unsubscribers: Array<() => void> = [];

  try {
    const initialized = mockScope.run(() => {
      mockScope.api.configurePaths({
        userDataDir,
        downloadsDir,
        appPath: path.resolve(repoRoot, 'apps/desktop'),
        tempDir: tempRoot,
        homeDir,
        desktopDir,
      });
      mockScope.api.setSafeStorageAvailable(options.safeStorageAvailable ?? true);
      mockScope.api.setNotificationsSupported(options.notificationsSupported ?? true);

      const mainWindow = new MockBrowserWindow({ title: 'AStrians Nexus E2E' });
      const bus = new CoreEventBus();
      const localDb = new NexusDatabase(userDataDir);
      db = localDb;
      localDb.saveSettings({
        ...options.preconfigureSettings,
        enabledModules: {
          're-studio': true,
          'voice-studio': true,
          'radar-invest': true,
          'media-capture': true,
          vocalis: true,
          ...(options.preconfigureSettings?.enabledModules ?? {}),
        },
      });

      const vault = new SecretsVault(userDataDir);
      const tasks = new TaskManager(localDb, bus);
      const modules = new ModuleRegistry(localDb);
      const adapter = options.adapter ?? createPlatformAdapter();

      const aiGateway = new AIGatewayService({
        getGeminiKey: () => vault.getSecret('GEMINI_API_KEY'),
        getOllamaUrl: () => localDb.getSettings().ollamaUrl,
        getDefaultGeminiModel: () => localDb.getSettings().geminiModel,
        getDefaultOllamaModel: () => localDb.getSettings().ollamaModel,
      });

      const quarantine = new QuarantineVault(userDataDir, localDb, () => vault.getOrCreateQuarantineKey());
      const multiHost = new MultiHostEngine(localDb, adapter, ({ projectId, category, message }) => {
        bus.emit('host:log', {
          projectId,
          time: new Date().toLocaleTimeString(),
          category,
          message,
        });
      });

      const backupManager = new BackupManager(userDataDir, localDb);
      const effectiveProjectsRoot = options.projectsRootDir ?? projectsDir;
      const reStudio = new ReStudioService({ projectsRootDir: effectiveProjectsRoot });
      const voiceSidecar = new VoiceSidecarManager(userDataDir, effectiveProjectsRoot, localDb, vault);
      const radarInvest = new RadarInvestService(localDb, aiGateway);
      const mediaCapture = new MediaCaptureService(
        path.join(downloadsDir, 'Nexus_Media_Captures'),
        localDb,
        options.mediaCaptureOptions
      );
      const captureBrowser = new CaptureBrowserManager(mediaCapture);
      const cloudSync = new CloudSyncService(localDb);
      const notifier = new NotificationService(localDb, bus);
      const localScheduler = new CoreScheduler(localDb);
      scheduler = localScheduler;

      const localShieldManager = new RealtimeShieldManager((shield, threat) => {
        const entry = localDb.addAuditLog({
          moduleId: 'system-guard',
          action: `${shield}: ameaça bloqueada`,
          severity: 'critical',
          details: `${threat.threatName ?? 'Suspeito'} em ${threat.filePath}`,
        });
        bus.emit('audit:logged', entry);
        bus.emit('security:threat', { shield, threat, quarantined: false });
        void notifier.notify(shield, `${threat.fileName}: ${threat.threatName ?? 'Ameaça detetada'}`, 'warning');
      });
      shieldManager = localShieldManager;
      localShieldManager.configure(localDb.getSettings().shields);
      if (options.startRealtimeShields === true) {
        localShieldManager.start();
      }

      const tunnelManager = new CloudflareTunnelManager();
      const pocketbaseManager = new PocketBaseManager(userDataDir);
      const powerBlockerState = { active: false };
      const applyPowerSettings = (antiSleep: boolean) => {
        powerBlockerState.active = antiSleep;
      };
      const applyWindowTheme = () => {
        if (mainWindow.isDestroyed()) return;
        const theme = localDb.getSettings().theme;
        const dark = theme === 'dark';
        const background = dark ? '#0b0b0d' : '#f7f7f5';
        mainWindow.setBackgroundColor(background);
        if (process.platform === 'win32') {
          mainWindow.setTitleBarOverlay({
            color: background,
            symbolColor: dark ? '#f4f4f2' : '#141413',
            height: 48,
          });
        }
      };

      const events: CapturedNexusEvent[] = [];
      const discordPayloads: Array<{ content: string; [k: string]: unknown }> = [];

      const channels: Array<keyof NexusEventMap> = [
        'task:updated',
        'security:threat',
        'host:log',
        'host:status',
        'audit:logged',
        'notification:toast',
      ];
      for (const ch of channels) {
        unsubscribers.push(
          bus.on(ch, (payload) => {
            events.push({ channel: ch, payload, timestamp: new Date().toISOString() });
            if (!mainWindow.isDestroyed()) {
              mainWindow.webContents.send(ch, payload);
            }
          })
        );
      }

      const ctx: KernelContext = {
        db: localDb,
        bus,
        vault,
        tasks,
        modules,
        adapter,
        ai: aiGateway,
        quarantine,
        hostEngine: multiHost,
        backupManager,
        reStudio,
        voiceSidecar,
        radarInvest,
        mediaCapture,
        captureBrowser,
        cloudSync,
        scheduler: localScheduler,
        notifier,
        shieldManager: localShieldManager,
        tunnelManager,
        pocketbaseManager,
        applyPowerSettings,
        applyWindowTheme,
        getWindow: () => mainWindow as unknown as BrowserWindow,
        defaultProjectsRoot: effectiveProjectsRoot,
      };

      registerIpcHandlers(ctx);

      return {
        mainWindow,
        bus,
        db: localDb,
        vault,
        tasks,
        modules,
        adapter,
        aiGateway,
        quarantine,
        multiHost,
        backupManager,
        reStudio,
        voiceSidecar,
        radarInvest,
        mediaCapture,
        captureBrowser,
        cloudSync,
        notifier,
        scheduler: localScheduler,
        shieldManager: localShieldManager,
        tunnelManager,
        pocketbaseManager,
        powerBlockerState,
        events,
        discordPayloads,
      };
    });

    const {
      mainWindow,
      bus,
      db: activeDb,
      vault,
      tasks,
      modules,
      adapter,
      aiGateway,
      quarantine,
      multiHost,
      backupManager,
      reStudio,
      voiceSidecar,
      radarInvest,
      mediaCapture,
      captureBrowser,
      cloudSync,
      notifier,
      scheduler: activeScheduler,
      shieldManager: activeShieldManager,
      tunnelManager,
      pocketbaseManager,
      powerBlockerState,
      events,
      discordPayloads,
    } = initialized;

    let guardFetch: MarkedFetch | null = null;
    const currentFetch = globalThis.fetch as MarkedFetch;
    const shouldInstallGuard =
      options.installOfflineFetchGuard !== false &&
      !currentFetch[FETCH_STUB_MARKER];

    if (shouldInstallGuard) {
      const baselineFetch = (currentFetch[BASELINE_FETCH_REF] ?? globalThis.fetch).bind(globalThis);
      guardFetch = Object.assign(
        async (...args: Parameters<typeof fetch>): Promise<Response> => {
          const [input, init] = args;
          const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
          const parsed = new URL(rawUrl);

          if (isLoopbackHost(parsed.hostname)) {
            return baselineFetch(input, init);
          }

          if (parsed.hostname === 'discord.com' && parsed.pathname.startsWith('/api/webhooks/')) {
            let parsedBody: { content: string; [k: string]: unknown } = { content: '' };
            if (typeof init?.body === 'string') {
              try {
                parsedBody = JSON.parse(init.body) as { content: string; [k: string]: unknown };
              } catch {
                parsedBody = { content: init.body };
              }
            }
            (activeDiscordPayloads.getStore() ?? discordPayloads).push(parsedBody);
            return new Response(null, { status: 204 });
          }

          throw new Error(`[E2E Offline Guard] Unexpected external fetch blocked: ${parsed.toString()}`);
        },
        {
          [HARNESS_GUARD_MARKER]: true,
          [BASELINE_FETCH_REF]: baselineFetch,
        }
      );
      pushFetchLayer(guardFetch);
    }

    let disposed = false;

    return {
      tempRoot,
      userDataDir,
      downloadsDir,
      projectsDir,
      db: activeDb,
      bus,
      vault,
      modules,
      tasks,
      adapter,
      aiGateway,
      quarantine,
      multiHost,
      backupManager,
      reStudio,
      voiceSidecar,
      radarInvest,
      mediaCapture,
      captureBrowser,
      cloudSync,
      notifier,
      scheduler: activeScheduler,
      shieldManager: activeShieldManager,
      tunnelManager,
      pocketbaseManager,
      events,
      discordPayloads,
      desktopNotifications: mockScope.state.desktopNotifications,
      electronMock: mockScope.api,
      mainWindow,
      powerBlockerState,
      invoke: <T = unknown>(channel: string, ...args: unknown[]) =>
        mockScope.run(() =>
          activeDiscordPayloads.run(discordPayloads, () => mockScope.api.invoke<T>(channel, ...args))
        ),
      hasHandler: (channel: string) => mockScope.api.hasHandler(channel),
      listHandlers: () => mockScope.api.listHandlers(),
      async dispose(): Promise<void> {
        if (disposed) return;
        disposed = true;

        for (const unsub of unsubscribers) {
          unsub();
        }
        unsubscribers.length = 0;

        activeScheduler.stopAll();
        activeShieldManager.stop();
        tunnelManager.stopTunnel();
        await pocketbaseManager.stop();
        captureBrowser.close();
        voiceSidecar.stop();
        await multiHost.stopAll();
        activeDb.close();

        if (guardFetch) {
          popFetchLayer(guardFetch);
        }

        mockScope.dispose();
        if (electronMock.getActiveScopeCount() === 0) {
          electronMock.reset();
        }
        fs.rmSync(tempRoot, { recursive: true, force: true });
      },
    };
  } catch (err) {
    for (const unsub of unsubscribers) {
      unsub();
    }
    unsubscribers.length = 0;
    try {
      (scheduler as CoreScheduler | null)?.stopAll();
    } catch {
      // ignore cleanup error
    }
    try {
      (shieldManager as RealtimeShieldManager | null)?.stop();
    } catch {
      // ignore cleanup error
    }
    try {
      (db as NexusDatabase | null)?.close();
    } catch {
      // ignore cleanup error
    }
    mockScope.dispose();
    if (electronMock.getActiveScopeCount() === 0) {
      electronMock.reset();
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
    throw err;
  }
}
