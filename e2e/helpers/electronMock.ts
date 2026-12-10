import { AsyncLocalStorage } from 'node:async_hooks';
import os from 'node:os';
import path from 'node:path';
import { vi } from 'vitest';

export interface MockCookieEntry {
  name: string;
  value: string;
  domain?: string;
  path?: string;
}

export interface MockDesktopNotification {
  title: string;
  body: string;
  shownAt: string;
}

export interface MockWebContentsMessage {
  channel: string;
  payload: unknown;
}

export interface MockDialogCall {
  kind: 'open' | 'save';
  options: Record<string, unknown>;
}

export interface MockPathsConfig {
  userDataDir?: string;
  downloadsDir?: string;
  appPath?: string;
  tempDir?: string;
  homeDir?: string;
  desktopDir?: string;
}

type IpcHandler = (event: { sender: unknown }, ...args: unknown[]) => unknown;
type ExecuteJsHandler = (script: string, userGesture?: boolean) => Promise<unknown> | unknown;

export interface MockElectronState {
  paths: {
    userData: string;
    downloads: string;
    appPath: string;
    temp: string;
    home: string;
    desktop: string;
  };
  isPackaged: boolean;
  version: string;
  safeStorageAvailable: boolean;
  notificationsSupported: boolean;
  handlers: Map<string, IpcHandler>;
  openDialogResult: { canceled: boolean; filePaths: string[] };
  saveDialogResult: { canceled: boolean; filePath?: string };
  dialogCalls: MockDialogCall[];
  openedExternalUrls: string[];
  openedPaths: string[];
  desktopNotifications: MockDesktopNotification[];
  webContentsMessages: MockWebContentsMessage[];
  partitionCookies: Map<string, MockCookieEntry[]>;
  executeJsHandler: ExecuteJsHandler;
  browserWindows: Array<{ destroy?: () => void }>;
  powerBlockerNextId: number;
  activePowerBlockers: Set<number>;
  currentUrlDefault: string;
  windowBackgrounds: string[];
  titleBarOverlays: Array<{ color: string; symbolColor?: string; height?: number }>;
}

export interface ElectronMockController {
  readonly state: MockElectronState;
  reset(): void;
  configurePaths(config: MockPathsConfig): void;
  setPackaged(val: boolean): void;
  setVersion(version: string): void;
  setSafeStorageAvailable(val: boolean): void;
  setNotificationsSupported(val: boolean): void;
  setOpenDialogResult(res: { canceled: boolean; filePaths: string[] }): void;
  setSaveDialogResult(res: { canceled: boolean; filePath?: string }): void;
  setExecuteJsHandler(fn: ExecuteJsHandler): void;
  setPartitionCookies(partition: string, cookies: MockCookieEntry[]): void;
  hasHandler(channel: string): boolean;
  listHandlers(): string[];
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>;
}

export interface ElectronMockScope {
  state: MockElectronState;
  api: ElectronMockController;
  run<T>(fn: () => T): T;
  dispose(): void;
}

const { state, electronModuleMock, MockBrowserWindow, setActiveStateResolver, createInitialState } = vi.hoisted(() => {
  const defaultBase = process.cwd();
  const createDefaultState = (baseDir: string): MockElectronState => ({
    paths: {
      userData: `${baseDir}/.e2e-userdata`,
      downloads: `${baseDir}/.e2e-downloads`,
      appPath: `${baseDir}/apps/desktop`,
      temp: `${baseDir}/.e2e-temp`,
      home: `${baseDir}/.e2e-home`,
      desktop: `${baseDir}/.e2e-desktop`,
    },
    isPackaged: false,
    version: '0.1.0-mvp',
    safeStorageAvailable: true,
    notificationsSupported: true,
    handlers: new Map<string, IpcHandler>(),
    openDialogResult: { canceled: false, filePaths: ['/tmp/selected-file'] },
    saveDialogResult: { canceled: false, filePath: '/tmp/saved-file' },
    dialogCalls: [],
    openedExternalUrls: [],
    openedPaths: [],
    desktopNotifications: [],
    webContentsMessages: [],
    partitionCookies: new Map<string, MockCookieEntry[]>(),
    executeJsHandler: async () => ({ ok: false, error: 'executeJsHandler not configured' }),
    browserWindows: [],
    powerBlockerNextId: 1,
    activePowerBlockers: new Set<number>(),
    currentUrlDefault: 'https://www.facebook.com/e2e-post',
    windowBackgrounds: [],
    titleBarOverlays: [],
  });

  const internalState = createDefaultState(defaultBase);
  let activeStateResolver: (() => MockElectronState) | null = null;
  const getActiveState = (): MockElectronState =>
    activeStateResolver ? activeStateResolver() : internalState;

  class HoistedBrowserWindow {
    public readonly options: Record<string, unknown>;
    private readonly ownerState: MockElectronState;
    private destroyed = false;
    private currentUrl: string;
    private readonly listeners = new Map<string, Set<(...args: unknown[]) => void>>();

    public readonly webContents = {
      send: (channel: string, payload: unknown): void => {
        this.ownerState.webContentsMessages.push({ channel, payload });
      },
      executeJavaScript: async (script: string, userGesture?: boolean): Promise<unknown> => {
        return this.ownerState.executeJsHandler(script, userGesture);
      },
      getURL: (): string => this.currentUrl,
    };

    constructor(options: Record<string, unknown> = {}) {
      this.options = options;
      this.ownerState = getActiveState();
      this.currentUrl = this.ownerState.currentUrlDefault;
      this.ownerState.browserWindows.push(this);
    }

    public async loadURL(url: string): Promise<void> {
      this.currentUrl = url;
    }

    public async loadFile(filePath: string): Promise<void> {
      this.currentUrl = `file://${filePath}`;
    }

    public setBackgroundColor(color: string): void {
      this.ownerState.windowBackgrounds.push(color);
    }

    public setTitleBarOverlay(options: { color: string; symbolColor?: string; height?: number }): void {
      this.ownerState.titleBarOverlays.push(options);
    }

    public focus(): void {}
    public show(): void {}
    public hide(): void {}

    public isDestroyed(): boolean {
      return this.destroyed;
    }

    public on(event: string, listener: (...args: unknown[]) => void): this {
      this.getOrCreateSet(event).add(listener);
      return this;
    }

    public once(event: string, listener: (...args: unknown[]) => void): this {
      const wrapped = (...args: unknown[]) => {
        this.getOrCreateSet(event).delete(wrapped);
        listener(...args);
      };
      return this.on(event, wrapped);
    }

    public emit(event: string, ...args: unknown[]): void {
      const set = this.listeners.get(event);
      if (!set) return;
      for (const fn of [...set]) {
        fn(...args);
      }
    }

    public close(): void {
      if (this.destroyed) return;
      this.destroyed = true;
      this.emit('closed');
    }

    public destroy(): void {
      this.close();
    }

    private getOrCreateSet(event: string): Set<(...args: unknown[]) => void> {
      let set = this.listeners.get(event);
      if (!set) {
        set = new Set();
        this.listeners.set(event, set);
      }
      return set;
    }
  }

  class HoistedNotification {
    private readonly title: string;
    private readonly body: string;
    private readonly ownerState: MockElectronState;

    public static isSupported(): boolean {
      return getActiveState().notificationsSupported;
    }

    constructor(opts: { title: string; body: string }) {
      this.title = opts.title;
      this.body = opts.body;
      this.ownerState = getActiveState();
    }

    public show(): void {
      this.ownerState.desktopNotifications.push({
        title: this.title,
        body: this.body,
        shownAt: new Date().toISOString(),
      });
    }
  }

  class HoistedTray {
    public setToolTip(_tip: string): void {}
    public setContextMenu(_menu: unknown): void {}
    public on(_event: string, _fn: (...args: unknown[]) => void): this {
      return this;
    }
    public destroy(): void {}
  }

  const hoistedElectronModuleMock = {
    app: {
      getPath(name: string): string {
        const s = getActiveState();
        if (name === 'userData' || name === 'appData') return s.paths.userData;
        if (name === 'downloads') return s.paths.downloads;
        if (name === 'temp') return s.paths.temp;
        if (name === 'home') return s.paths.home;
        if (name === 'desktop') return s.paths.desktop;
        return s.paths.userData;
      },
      getAppPath(): string {
        return getActiveState().paths.appPath;
      },
      getVersion(): string {
        return getActiveState().version;
      },
      get isPackaged(): boolean {
        return getActiveState().isPackaged;
      },
      whenReady(): Promise<void> {
        return Promise.resolve();
      },
      on(): void {},
      quit(): void {},
    },
    ipcMain: {
      handle(channel: string, listener: IpcHandler): void {
        getActiveState().handlers.set(channel, listener);
      },
      removeHandler(channel: string): void {
        getActiveState().handlers.delete(channel);
      },
    },
    dialog: {
      async showOpenDialog(_win: unknown, options: Record<string, unknown> = {}) {
        const s = getActiveState();
        s.dialogCalls.push({ kind: 'open', options });
        return {
          canceled: s.openDialogResult.canceled,
          filePaths: [...s.openDialogResult.filePaths],
        };
      },
      async showSaveDialog(_win: unknown, options: Record<string, unknown> = {}) {
        const s = getActiveState();
        s.dialogCalls.push({ kind: 'save', options });
        return {
          canceled: s.saveDialogResult.canceled,
          filePath: s.saveDialogResult.filePath,
        };
      },
    },
    shell: {
      async openExternal(url: string): Promise<void> {
        getActiveState().openedExternalUrls.push(url);
      },
      async openPath(targetPath: string): Promise<string> {
        getActiveState().openedPaths.push(targetPath);
        return '';
      },
    },
    safeStorage: {
      isEncryptionAvailable(): boolean {
        return getActiveState().safeStorageAvailable;
      },
      encryptString(plain: string): Buffer {
        return Buffer.from(`MOCKENC:${plain}`, 'utf8');
      },
      decryptString(buf: Buffer): string {
        const text = buf.toString('utf8');
        if (!text.startsWith('MOCKENC:')) {
          throw new Error('Invalid mock encrypted buffer');
        }
        return text.slice('MOCKENC:'.length);
      },
    },
    Notification: HoistedNotification,
    BrowserWindow: HoistedBrowserWindow,
    session: {
      fromPartition(partition: string) {
        return {
          cookies: {
            get: async (_filter?: Record<string, unknown>): Promise<MockCookieEntry[]> => {
              return [...(getActiveState().partitionCookies.get(partition) ?? [])];
            },
          },
        };
      },
    },
    Menu: {
      setApplicationMenu(_menu: unknown): void {},
      buildFromTemplate(template: unknown[]): unknown {
        return template;
      },
    },
    Tray: HoistedTray,
    nativeImage: {
      createEmpty: () => ({}),
    },
    powerSaveBlocker: {
      start(_type: string): number {
        const s = getActiveState();
        const id = s.powerBlockerNextId++;
        s.activePowerBlockers.add(id);
        return id;
      },
      isStarted(id: number): boolean {
        return getActiveState().activePowerBlockers.has(id);
      },
      stop(id: number): boolean {
        return getActiveState().activePowerBlockers.delete(id);
      },
    },
  };

  return {
    state: internalState,
    electronModuleMock: hoistedElectronModuleMock,
    MockBrowserWindow: HoistedBrowserWindow,
    setActiveStateResolver: (fn: () => MockElectronState) => {
      activeStateResolver = fn;
    },
    createInitialState: () => createDefaultState(defaultBase),
  };
});

vi.mock('electron', () => electronModuleMock);

export { electronModuleMock, MockBrowserWindow };
export type MockBrowserWindowInstance = InstanceType<typeof MockBrowserWindow>;

const scopeStorage = new AsyncLocalStorage<MockElectronState>();
const activeScopes = new Set<MockElectronState>();

const resolveActiveState = (): MockElectronState => {
  const store = scopeStorage.getStore();
  if (store) return store;
  if (activeScopes.size === 1) {
    return activeScopes.values().next().value!;
  }
  return state;
};

setActiveStateResolver(resolveActiveState);

function resetState(target: MockElectronState): void {
  const tmp = os.tmpdir();
  target.paths.userData = path.join(tmp, 'nexus-e2e-userdata');
  target.paths.downloads = path.join(tmp, 'nexus-e2e-downloads');
  target.paths.appPath = path.resolve(process.cwd(), 'apps/desktop');
  target.paths.temp = tmp;
  target.paths.home = path.join(tmp, 'nexus-e2e-home');
  target.paths.desktop = path.join(tmp, 'nexus-e2e-desktop');
  target.isPackaged = false;
  target.version = '0.1.0-mvp';
  target.safeStorageAvailable = true;
  target.notificationsSupported = true;
  target.handlers.clear();
  target.openDialogResult = { canceled: false, filePaths: [path.join(tmp, 'selected-file')] };
  target.saveDialogResult = { canceled: false, filePath: path.join(tmp, 'saved-file') };
  target.dialogCalls.length = 0;
  target.openedExternalUrls.length = 0;
  target.openedPaths.length = 0;
  target.desktopNotifications.length = 0;
  target.webContentsMessages.length = 0;
  target.partitionCookies.clear();
  target.executeJsHandler = async () => ({ ok: false, error: 'executeJsHandler not configured' });
  for (const win of target.browserWindows) {
    win.destroy?.();
  }
  target.browserWindows.length = 0;
  target.activePowerBlockers.clear();
  target.powerBlockerNextId = 1;
  target.currentUrlDefault = 'https://www.facebook.com/e2e-post';
}

function buildElectronMockApi(getTarget: () => MockElectronState): ElectronMockController {
  return {
    get state(): MockElectronState {
      return getTarget();
    },

    reset(): void {
      resetState(getTarget());
    },

    configurePaths(config: MockPathsConfig): void {
      const target = getTarget();
      if (config.userDataDir !== undefined) target.paths.userData = config.userDataDir;
      if (config.downloadsDir !== undefined) target.paths.downloads = config.downloadsDir;
      if (config.appPath !== undefined) target.paths.appPath = config.appPath;
      if (config.tempDir !== undefined) target.paths.temp = config.tempDir;
      if (config.homeDir !== undefined) target.paths.home = config.homeDir;
      if (config.desktopDir !== undefined) target.paths.desktop = config.desktopDir;
    },

    setPackaged(val: boolean): void {
      getTarget().isPackaged = val;
    },

    setVersion(version: string): void {
      getTarget().version = version;
    },

    setSafeStorageAvailable(val: boolean): void {
      getTarget().safeStorageAvailable = val;
    },

    setNotificationsSupported(val: boolean): void {
      getTarget().notificationsSupported = val;
    },

    setOpenDialogResult(res: { canceled: boolean; filePaths: string[] }): void {
      getTarget().openDialogResult = { canceled: res.canceled, filePaths: [...res.filePaths] };
    },

    setSaveDialogResult(res: { canceled: boolean; filePath?: string }): void {
      getTarget().saveDialogResult = { canceled: res.canceled, filePath: res.filePath };
    },

    setExecuteJsHandler(fn: ExecuteJsHandler): void {
      getTarget().executeJsHandler = fn;
    },

    setPartitionCookies(partition: string, cookies: MockCookieEntry[]): void {
      getTarget().partitionCookies.set(partition, [...cookies]);
    },

    hasHandler(channel: string): boolean {
      return getTarget().handlers.has(channel);
    },

    listHandlers(): string[] {
      return Array.from(getTarget().handlers.keys()).sort();
    },

    async invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
      const handler = getTarget().handlers.get(channel);
      if (!handler) {
        throw new Error(`No IPC handler registered for channel '${channel}'`);
      }
      return (await handler({ sender: null }, ...args)) as T;
    },
  };
}

const rootApi = buildElectronMockApi(resolveActiveState);

export const electronMock: ElectronMockController & {
  createScope(): ElectronMockScope;
  getActiveScopeCount(): number;
} = Object.defineProperties(
  {} as ElectronMockController & {
    createScope(): ElectronMockScope;
    getActiveScopeCount(): number;
  },
  {
    ...Object.getOwnPropertyDescriptors(rootApi),
    getActiveScopeCount: {
      value: (): number => activeScopes.size,
      enumerable: true,
      configurable: true,
    },
    createScope: {
      value: (): ElectronMockScope => {
        const scopedState = createInitialState();
        resetState(scopedState);
        activeScopes.add(scopedState);
        const api = buildElectronMockApi(() => scopedState);
        let disposed = false;
        return {
          state: scopedState,
          api,
          run<T>(fn: () => T): T {
            return scopeStorage.run(scopedState, fn);
          },
          dispose(): void {
            if (disposed) return;
            disposed = true;
            activeScopes.delete(scopedState);
            scopedState.handlers.clear();
            for (const win of scopedState.browserWindows) {
              win.destroy?.();
            }
            scopedState.browserWindows.length = 0;
            scopedState.activePowerBlockers.clear();
          },
        };
      },
      enumerable: true,
      configurable: true,
    },
  }
);
