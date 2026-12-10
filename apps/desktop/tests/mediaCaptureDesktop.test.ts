import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MediaCaptureRecord, TaskRecord } from '@nexus/contracts';
import { NexusDatabase } from '@nexus/database';
import { MediaCaptureCanceledError, MediaCaptureService } from '@nexus/media-capture';

type IpcHandler = (_event: unknown, ...args: unknown[]) => unknown;

const ipcHandlers = new Map<string, IpcHandler>();
const createdBrowserOptions: Array<Record<string, unknown>> = [];
const mockCookiesGet = vi.fn(async () => [{ name: 'c_user', value: '12345' }]);
const mockExecuteJavaScript = vi.fn();
const mockGetURL = vi.fn(() => 'https://www.facebook.com/post/1');
const mockBrowserClose = vi.fn();

vi.mock('electron', () => {
  class MockBrowserWindow {
    public readonly webContents = {
      executeJavaScript: mockExecuteJavaScript,
      getURL: mockGetURL,
    };
    private destroyed = false;
    private readonly listeners = new Map<string, Array<() => void>>();

    constructor(opts: Record<string, unknown>) {
      createdBrowserOptions.push(opts);
    }

    public isDestroyed() {
      return this.destroyed;
    }

    public focus() {}

    public async loadURL(_url: string) {}

    public on(ev: string, cb: () => void) {
      const list = this.listeners.get(ev) ?? [];
      list.push(cb);
      this.listeners.set(ev, list);
    }

    public close() {
      this.destroyed = true;
      mockBrowserClose();
      for (const cb of this.listeners.get('closed') ?? []) cb();
    }
  }

  return {
    app: {
      getPath: () => os.tmpdir(),
    },
    BrowserWindow: MockBrowserWindow,
    session: {
      fromPartition: () => ({
        cookies: {
          get: mockCookiesGet,
        },
      }),
    },
    ipcMain: {
      handle: (channel: string, handler: IpcHandler) => {
        ipcHandlers.set(channel, handler);
      },
    },
    dialog: {
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      showSaveDialog: async () => ({ canceled: true, filePath: undefined }),
    },
    shell: {
      openExternal: async () => {},
      openPath: async () => '',
    },
    safeStorage: {
      isEncryptionAvailable: () => false,
      encryptString: (s: string) => Buffer.from(s, 'utf8'),
      decryptString: (b: Buffer) => b.toString('utf8'),
    },
  };
});

import { CoreEventBus } from '../electron/kernel/eventBus.js';
import { ModuleRegistry } from '../electron/kernel/moduleRegistry.js';
import { TaskManager } from '../electron/kernel/taskManager.js';
import { registerIpcHandlers, type KernelContext } from '../electron/ipc.js';
import { CaptureBrowserManager } from '../electron/sidecars/captureWindow.js';
import { MediaCaptureView } from '../src/views/MediaCaptureView.js';
import { ToastProvider } from '../src/components/ui/ToastProvider.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-media-desktop-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  ipcHandlers.clear();
  createdBrowserOptions.length = 0;
  mockExecuteJavaScript.mockReset();
  mockCookiesGet.mockClear();
  mockGetURL.mockClear();
  mockBrowserClose.mockClear();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

interface MiniNode {
  nodeType: number;
  nodeName: string;
  tagName?: string;
  ownerDocument: unknown;
  parentNode: MiniNode | null;
  childNodes: MiniNode[];
  firstChild: MiniNode | null;
  nextSibling: MiniNode | null;
  previousSibling: MiniNode | null;
  nodeValue?: string;
  attributes?: Map<string, string>;
  style?: Record<string, string>;
  className?: string;
  id?: string;
  disabled?: boolean;
  value?: string;
  type?: string;
  readOnly?: boolean;
  htmlFor?: string;
  selected?: boolean;
  defaultSelected?: boolean;
  readonly options?: MiniNode[];
  textContent: string;
  setAttribute?: (k: string, v: string) => void;
  getAttribute?: (k: string) => string | null;
  removeAttribute?: (k: string) => void;
  appendChild?: (c: MiniNode) => MiniNode;
  insertBefore?: (c: MiniNode, ref: MiniNode | null) => MiniNode;
  removeChild?: (c: MiniNode) => MiniNode;
  addEventListener?: (type: string, fn: (ev: Record<string, unknown>) => void) => void;
  removeEventListener?: (type: string, fn: (ev: Record<string, unknown>) => void) => void;
  dispatchEvent?: (ev: Record<string, unknown>) => boolean;
}

function createMiniDomHarness(nexusApi: Record<string, unknown>) {
  const syncLinks = (parent: MiniNode) => {
    parent.firstChild = parent.childNodes[0] ?? null;
    for (let i = 0; i < parent.childNodes.length; i++) {
      const cur = parent.childNodes[i]!;
      cur.parentNode = parent;
      cur.previousSibling = i > 0 ? (parent.childNodes[i - 1] ?? null) : null;
      cur.nextSibling = i + 1 < parent.childNodes.length ? (parent.childNodes[i + 1] ?? null) : null;
    }
  };

  const makeText = (text: string, doc: unknown): MiniNode => ({
    nodeType: 3,
    nodeName: '#text',
    ownerDocument: doc,
    parentNode: null,
    childNodes: [],
    firstChild: null,
    nextSibling: null,
    previousSibling: null,
    nodeValue: String(text),
    get textContent() {
      return this.nodeValue ?? '';
    },
    set textContent(v: string) {
      this.nodeValue = String(v);
    },
  });

  const docListeners = new Map<string, Set<(ev: Record<string, unknown>) => void>>();

  const makeEl = (tag: string, doc: unknown): MiniNode => {
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Set<(ev: Record<string, unknown>) => void>>();
    const el: MiniNode = {
      nodeType: 1,
      nodeName: tag.toUpperCase(),
      tagName: tag.toUpperCase(),
      ownerDocument: doc,
      parentNode: null,
      childNodes: [],
      firstChild: null,
      nextSibling: null,
      previousSibling: null,
      attributes: attrs,
      style: new Proxy(
        {} as Record<string, string>,
        {
          set(target, prop, value) {
            target[String(prop)] = String(value);
            return true;
          },
          get(target, prop) {
            if (prop === 'setProperty') {
              return (k: string, v: string) => {
                target[k] = String(v);
              };
            }
            return target[String(prop)] ?? '';
          },
        }
      ),
      setAttribute(k: string, v: string) {
        attrs.set(k, String(v));
        if (k === 'id') el.id = String(v);
        if (k === 'disabled') el.disabled = true;
      },
      getAttribute(k: string) {
        if (k === 'id' && el.id !== undefined) return el.id;
        return attrs.get(k) ?? null;
      },
      removeAttribute(k: string) {
        attrs.delete(k);
        if (k === 'disabled') el.disabled = false;
      },
      appendChild(child: MiniNode) {
        if (child.nodeType === 11) {
          for (const c of [...child.childNodes]) el.appendChild!(c);
          child.childNodes = [];
          syncLinks(child);
          return child;
        }
        if (child.parentNode && child.parentNode !== el) {
          child.parentNode.removeChild?.(child);
        }
        if (!el.childNodes.includes(child)) el.childNodes.push(child);
        syncLinks(el);
        return child;
      },
      insertBefore(child: MiniNode, ref: MiniNode | null) {
        if (!ref) return el.appendChild!(child);
        if (child.nodeType === 11) {
          for (const c of [...child.childNodes]) el.insertBefore!(c, ref);
          child.childNodes = [];
          syncLinks(child);
          return child;
        }
        if (child.parentNode) child.parentNode.removeChild?.(child);
        const idx = el.childNodes.indexOf(ref);
        if (idx === -1) el.childNodes.push(child);
        else el.childNodes.splice(idx, 0, child);
        syncLinks(el);
        return child;
      },
      removeChild(child: MiniNode) {
        const idx = el.childNodes.indexOf(child);
        if (idx !== -1) el.childNodes.splice(idx, 1);
        child.parentNode = null;
        child.nextSibling = null;
        child.previousSibling = null;
        syncLinks(el);
        return child;
      },
      addEventListener(type: string, fn: (ev: Record<string, unknown>) => void) {
        const set = listeners.get(type) ?? new Set();
        set.add(fn);
        listeners.set(type, set);
      },
      removeEventListener(type: string, fn: (ev: Record<string, unknown>) => void) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev: Record<string, unknown>) {
        const type = String(ev.type ?? '');
        let stopped = false;
        const eventObj = {
          ...ev,
          target: el,
          currentTarget: el as unknown,
          bubbles: ev.bubbles ?? true,
          preventDefault() {},
          stopPropagation() {
            stopped = true;
          },
        };
        const pathNodes: MiniNode[] = [];
        let walker: MiniNode | null = el;
        while (walker) {
          pathNodes.push(walker);
          walker = walker.parentNode;
        }
        for (const node of pathNodes) {
          if (stopped) break;
          eventObj.currentTarget = node;
          if (node === el) {
            for (const fn of listeners.get(type) ?? []) fn(eventObj);
          } else {
            // Invoke via internal dispatch helper stored on element if any
            const internal = (node as unknown as { __miniListeners?: Map<string, Set<(e: Record<string, unknown>) => void>> })
              .__miniListeners;
            for (const fn of internal?.get(type) ?? []) fn(eventObj);
          }
        }
        if (!stopped) {
          eventObj.currentTarget = doc;
          for (const fn of docListeners.get(type) ?? []) fn(eventObj);
        }
        return true;
      },
      get options() {
        return el.childNodes.filter((c) => c.tagName === 'OPTION');
      },
      get textContent() {
        return el.childNodes.map((c) => c.textContent).join('');
      },
      set textContent(v: string) {
        el.childNodes = v ? [makeText(v, doc)] : [];
        syncLinks(el);
      },
    };
    (el as unknown as { __miniListeners: Map<string, Set<(e: Record<string, unknown>) => void>> }).__miniListeners =
      listeners;
    return el;
  };

  const doc: Record<string, unknown> = {
    nodeType: 9,
    nodeName: '#document',
    activeElement: null,
    addEventListener(type: string, fn: (ev: Record<string, unknown>) => void) {
      const set = docListeners.get(type) ?? new Set();
      set.add(fn);
      docListeners.set(type, set);
    },
    removeEventListener(type: string, fn: (ev: Record<string, unknown>) => void) {
      docListeners.get(type)?.delete(fn);
    },
  };
  doc.createElement = (tag: string) => makeEl(tag, doc);
  doc.createElementNS = (_ns: string, tag: string) => makeEl(tag, doc);
  doc.createTextNode = (txt: string) => makeText(txt, doc);
  doc.createComment = (txt: string) => ({ ...makeText(txt, doc), nodeType: 8, nodeName: '#comment' });
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.createDocumentFragment = () => {
    const frag = makeEl('#fragment', doc);
    frag.nodeType = 11;
    frag.nodeName = '#document-fragment';
    return frag;
  };

  const findElements = (root: MiniNode, pred: (el: MiniNode) => boolean): MiniNode[] => {
    const out: MiniNode[] = [];
    const walk = (n: MiniNode) => {
      if (n.nodeType === 1 && pred(n)) out.push(n);
      for (const c of n.childNodes) walk(c);
    };
    walk(root);
    return out;
  };

  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevDoc = (globalThis as { document?: unknown }).document;
  const prevActEnv = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: unknown }).IS_REACT_ACT_ENVIRONMENT;

  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as Record<string, unknown>).document = doc;
  (globalThis as Record<string, unknown>).window = {
    HTMLIFrameElement: function HTMLIFrameElement() {},
    HTMLElement: function HTMLElement() {},
    Node: function Node() {},
    addEventListener() {},
    removeEventListener() {},
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    nexus: nexusApi,
  };

  const container = makeEl('div', doc);
  (doc.body as MiniNode).appendChild!(container);

  const clickElement = (el: MiniNode) => {
    el.dispatchEvent?.({ type: 'click', bubbles: true });
  };

  const restore = () => {
    (globalThis as Record<string, unknown>).window = prevWindow;
    (globalThis as Record<string, unknown>).document = prevDoc;
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = prevActEnv;
  };

  return { container, body: doc.body as MiniNode, findElements, clickElement, restore };
}

describe('apps/desktop media-capture sidecar & IPC handlers', () => {
  it('CaptureBrowserManager enforces sandboxed webPreferences and handles progress + cancellation', async () => {
    const dir = makeTempDir();
    const png = Buffer.alloc(24, 0);
    png[0] = 0x89;
    png[1] = 0x50;
    png[2] = 0x4e;
    png[3] = 0x47;
    png.writeUInt32BE(320, 16);
    png.writeUInt32BE(240, 20);

    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    const server = http.createServer((req, res) => {
      if (req.url === '/ok.png') {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': String(png.length) });
        res.end(png);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'image/png' });
      stallTimer = setTimeout(() => {
        if (!res.writableEnded) res.end(png);
      }, 5000);
      req.on('close', () => {
        if (stallTimer) clearTimeout(stallTimer);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    const db = new NexusDatabase(path.join(dir, 'db'));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const service = new MediaCaptureService(path.join(dir, 'downloads'), db);
      const browser = new CaptureBrowserManager(service);

      // Before window opens
      const before = await browser.extractCurrentPage();
      expect(before.ok).toBe(false);

      expect(browser.openSessionWindow('https://www.facebook.com')).toEqual({ opened: true });
      const webPrefs = createdBrowserOptions[0]?.webPreferences as Record<string, unknown>;
      expect(webPrefs).toMatchObject({
        partition: 'persist:nexus_media_capture',
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      });

      mockExecuteJavaScript.mockResolvedValue({
        ok: true,
        payload: {
          postUrl: 'https://www.facebook.com/post/1',
          author: 'FbAuthor',
          date: '04/12/2026',
          text: 'Texto',
          images: [{ url: `http://127.0.0.1:${port}/ok.png`, width: 320, height: 240 }],
          videos: [],
        },
      });

      const progressCalls: number[] = [];
      const progressStages: string[] = [];
      const okRes = await browser.captureCurrentPage((done, _total, detail) => {
        progressCalls.push(done);
        if (detail) progressStages.push(detail.stage);
      });
      expect(okRes.ok).toBe(true);
      expect(progressCalls[progressCalls.length - 1]).toBe(1);
      expect(progressStages).toContain('downloading');
      expect(progressStages).toContain('completed');

      // Cancellation returns { ok: false, canceled: true }
      mockExecuteJavaScript.mockResolvedValue({
        ok: true,
        payload: {
          postUrl: 'https://www.facebook.com/post/2',
          author: 'FbAuthor2',
          date: '04/12/2026',
          text: 'Slow',
          images: [{ url: `http://127.0.0.1:${port}/slow.png`, width: 320, height: 240 }],
          videos: [],
        },
      });
      const pending = browser.captureCurrentPage();
      setTimeout(() => service.cancelActiveDownload(), 80);
      const canceledRes = await pending;
      expect(canceledRes).toMatchObject({ ok: false, canceled: true });

      browser.close();
      expect(mockBrowserClose).toHaveBeenCalledTimes(1);
    } finally {
      if (stallTimer) clearTimeout(stallTimer);
      db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('registers media:* IPC handlers with fs:write permission, task progress, cancellation, and FFmpeg validation', async () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(path.join(dir, 'db'));
    db.saveSettings({ enabledModules: { 'media-capture': true } });
    const bus = new CoreEventBus();
    const tasks = new TaskManager(db, bus);
    const modules = new ModuleRegistry(db);

    const fakeFfmpegPath = path.join(dir, 'fake-ffmpeg.mjs');
    fs.writeFileSync(
      fakeFfmpegPath,
      `
import fs from 'node:fs';
const args = process.argv.slice(2);
if (args.includes('-version')) { console.log('ffmpeg 6.1'); process.exit(0); }
const out = args[args.length - 1];
fs.writeFileSync(out, Buffer.from('AUDIO_OK'));
`,
      'utf8'
    );

    const mediaCapture = new MediaCaptureService(path.join(dir, 'downloads'), db, {
      ffmpegCommand: process.execPath,
      ffmpegPrefixArgs: [fakeFfmpegPath],
    });
    const captureBrowser = new CaptureBrowserManager(mediaCapture);

    const ctx = {
      db,
      bus,
      tasks,
      modules,
      mediaCapture,
      captureBrowser,
      getWindow: () => null,
      defaultProjectsRoot: dir,
    } as unknown as KernelContext;

    registerIpcHandlers(ctx);

    const taskStatuses: Array<{ status: string; progress: number }> = [];
    bus.on('task:updated', (t) => {
      if (t.moduleId === 'media-capture') {
        taskStatuses.push({ status: t.status, progress: t.progress });
      }
    });

    const png = Buffer.alloc(24, 0);
    png[0] = 0x89;
    png[1] = 0x50;
    png[2] = 0x4e;
    png[3] = 0x47;
    png.writeUInt32BE(100, 16);
    png.writeUInt32BE(100, 20);

    let hangTimer: ReturnType<typeof setTimeout> | null = null;
    const server = http.createServer((req, res) => {
      if (req.url === '/direct.png') {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': String(png.length) });
        res.end(png);
        return;
      }
      if (req.url === '/slow') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        hangTimer = setTimeout(() => {
          if (!res.writableEnded) res.end('<html></html>');
        }, 5000);
        req.on('close', () => {
          if (hangTimer) clearTimeout(hangTimer);
        });
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;

      // 1. media:download-url emits running -> completed
      const downloadUrlHandler = ipcHandlers.get('media:download-url')!;
      const capturePageHandler = ipcHandlers.get('media:capture-page')!;
      const cancelHandler = ipcHandlers.get('media:cancel')!;
      const extractHandler = ipcHandlers.get('media:extract-audio')!;
      const mergeHandler = ipcHandlers.get('media:merge-streams')!;

      const rec = (await downloadUrlHandler(null, `http://127.0.0.1:${port}/direct.png`)) as { imageCount: number };
      expect(rec.imageCount).toBe(1);
      expect(taskStatuses.some((s) => s.status === 'completed' && s.progress === 100)).toBe(true);

      // 1b. media:capture-page runs through TaskManager and returns { ok: true, record } or { ok: false, canceled: true }
      captureBrowser.openSessionWindow('https://www.facebook.com');
      mockExecuteJavaScript.mockResolvedValue({
        ok: true,
        payload: {
          postUrl: 'https://www.facebook.com/post/cap',
          author: 'IpcCapAuthor',
          date: '04/12/2026',
          text: 'Texto',
          images: [{ url: `http://127.0.0.1:${port}/direct.png`, width: 100, height: 100 }],
          videos: [],
        },
      });
      const capOk = (await capturePageHandler(null)) as { ok: boolean; record?: { imageCount: number } };
      expect(capOk.ok).toBe(true);
      expect(capOk.record?.imageCount).toBe(1);

      taskStatuses.length = 0;
      mockExecuteJavaScript.mockResolvedValue({
        ok: true,
        payload: {
          postUrl: 'https://www.facebook.com/post/cap-slow',
          author: 'IpcCapSlow',
          date: '04/12/2026',
          text: 'Slow',
          images: [{ url: `http://127.0.0.1:${port}/slow`, width: 100, height: 100 }],
          videos: [],
        },
      });
      const pendingCap = capturePageHandler(null) as Promise<{ ok: boolean; canceled?: boolean }>;
      setTimeout(() => {
        cancelHandler(null);
      }, 60);
      const capCanceled = await pendingCap;
      expect(capCanceled).toMatchObject({ ok: false, canceled: true });
      expect(taskStatuses.some((s) => s.status === 'canceled')).toBe(true);

      // 2. media:cancel aborts active download and TaskManager marks task canceled
      taskStatuses.length = 0;
      const pendingSlow = downloadUrlHandler(null, `http://127.0.0.1:${port}/slow`) as Promise<unknown>;
      setTimeout(() => {
        const res = cancelHandler(null) as { canceled: boolean };
        expect(res.canceled).toBe(true);
      }, 60);
      await expect(pendingSlow).rejects.toThrow(MediaCaptureCanceledError);
      expect(taskStatuses.some((s) => s.status === 'canceled')).toBe(true);

      // 3. media:extract-audio & media:merge-streams validate inputs and execute cleanly
      await expect(extractHandler(null, '', 'mp3')).rejects.toThrow();
      const sampleVideo = path.join(dir, 'sample.mp4');
      const sampleAudio = path.join(dir, 'sample.m4a');
      fs.writeFileSync(sampleVideo, Buffer.from('V'));
      fs.writeFileSync(sampleAudio, Buffer.from('A'));

      await expect(extractHandler(null, sampleVideo, 'ogg')).rejects.toThrow(/Formato de áudio/);
      const extracted = (await extractHandler(null, sampleVideo, 'mp3')) as { outputPath: string; format: string };
      expect(extracted.format).toBe('mp3');
      expect(fs.existsSync(extracted.outputPath)).toBe(true);

      const merged = (await mergeHandler(null, sampleVideo, sampleAudio)) as { outputPath: string };
      expect(fs.existsSync(merged.outputPath)).toBe(true);

      // 4. Permission check blocks media:cancel when module disabled
      db.saveSettings({ enabledModules: { 'media-capture': false } });
      expect(() => cancelHandler(null)).toThrow(/desativado/);
    } finally {
      if (hangTimer) clearTimeout(hangTimer);
      db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('validates media:download-payload structure and normalizes cancellation errors via isMediaCanceledError', async () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(path.join(dir, 'db'));
    db.saveSettings({ enabledModules: { 'media-capture': true } });
    const bus = new CoreEventBus();
    const tasks = new TaskManager(db, bus);
    const modules = new ModuleRegistry(db);
    const mediaCapture = new MediaCaptureService(path.join(dir, 'downloads'), db);
    const captureBrowser = new CaptureBrowserManager(mediaCapture);

    const ctx = {
      db,
      bus,
      tasks,
      modules,
      mediaCapture,
      captureBrowser,
      getWindow: () => null,
      defaultProjectsRoot: dir,
    } as unknown as KernelContext;

    registerIpcHandlers(ctx);

    const downloadPayloadHandler = ipcHandlers.get('media:download-payload')!;
    const cancelHandler = ipcHandlers.get('media:cancel')!;

    const png = Buffer.alloc(24, 0);
    png[0] = 0x89;
    png[1] = 0x50;
    png[2] = 0x4e;
    png[3] = 0x47;
    png.writeUInt32BE(120, 16);
    png.writeUInt32BE(120, 20);

    let hangTimer: ReturnType<typeof setTimeout> | null = null;
    const server = http.createServer((req, res) => {
      if (req.url === '/ok.png') {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': String(png.length) });
        res.end(png);
        return;
      }
      if (req.url === '/slow.png') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        hangTimer = setTimeout(() => {
          if (!res.writableEnded) res.end(png);
        }, 5000);
        req.on('close', () => {
          if (hangTimer) clearTimeout(hangTimer);
        });
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;

      // Invalid payloads must reject before spawning a task
      await expect(downloadPayloadHandler(null, null)).rejects.toThrow(/Payload de captura inválido/);
      await expect(downloadPayloadHandler(null, undefined)).rejects.toThrow(/Payload de captura inválido/);
      await expect(downloadPayloadHandler(null, [])).rejects.toThrow(/Payload de captura inválido/);
      await expect(
        downloadPayloadHandler(null, { postUrl: 'https://example.com/p', author: 'A' })
      ).rejects.toThrow(/images.*videos/);
      await expect(
        downloadPayloadHandler(null, { postUrl: '', author: 'A', images: [], videos: [] })
      ).rejects.toThrow(/postUrl/);
      await expect(
        downloadPayloadHandler(null, {
          postUrl: 'https://example.com/p',
          author: 'A',
          images: [{ url: '' }],
          videos: [],
        })
      ).rejects.toThrow(/images\[0\]\.url/);
      await expect(
        downloadPayloadHandler(null, {
          postUrl: 'https://example.com/p',
          author: 'A',
          images: [],
          videos: [{ url: 123 }],
        })
      ).rejects.toThrow(/videos\[0\]\.url/);
      expect(tasks.listTasks()).toHaveLength(0);

      // Valid payload completes cleanly
      const rec = (await downloadPayloadHandler(null, {
        postUrl: 'https://www.facebook.com/post/payload-ok',
        author: 'PayloadAuthor',
        date: '04/12/2026',
        text: 'Texto válido',
        images: [{ url: `http://127.0.0.1:${port}/ok.png`, width: 120, height: 120 }],
        videos: [],
      })) as MediaCaptureRecord;
      expect(rec.imageCount).toBe(1);
      expect(rec.author).toBe('PayloadAuthor');

      // Real cancellation via media:cancel marks task canceled and rejects with MediaCaptureCanceledError
      const taskEvents: string[] = [];
      const unsub = bus.on('task:updated', (t) => {
        if (t.moduleId === 'media-capture') taskEvents.push(t.status);
      });
      const pendingCancel = downloadPayloadHandler(null, {
        postUrl: 'https://www.facebook.com/post/payload-slow',
        author: 'SlowPayload',
        date: '04/12/2026',
        text: 'Slow',
        images: [{ url: `http://127.0.0.1:${port}/slow.png`, width: 120, height: 120 }],
        videos: [],
      });
      setTimeout(() => {
        cancelHandler(null);
      }, 60);
      await expect(pendingCancel).rejects.toThrow(MediaCaptureCanceledError);
      expect(taskEvents).toContain('canceled');

      // Generic AbortError thrown by downloadPublication is also normalized to MediaCaptureCanceledError
      taskEvents.length = 0;
      const spy = vi
        .spyOn(mediaCapture, 'downloadPublication')
        .mockRejectedValueOnce(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      await expect(
        downloadPayloadHandler(null, {
          postUrl: 'https://www.facebook.com/post/abort-err',
          author: 'AbortAuthor',
          date: '04/12/2026',
          text: '',
          images: [],
          videos: [],
        })
      ).rejects.toThrow(MediaCaptureCanceledError);
      expect(taskEvents).toContain('canceled');
      spy.mockRestore();
      unsub();
    } finally {
      if (hangTimer) clearTimeout(hangTimer);
      db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('MediaCaptureView hydrates running tasks across remount, clears isBusy on completion/cancellation, and refreshes mediaList on completed', async () => {
    const dir = makeTempDir();
    interface MiniNode {
      nodeType: number;
      nodeName: string;
      tagName?: string;
      ownerDocument: unknown;
      parentNode: MiniNode | null;
      childNodes: MiniNode[];
      firstChild: MiniNode | null;
      nextSibling: MiniNode | null;
      previousSibling: MiniNode | null;
      nodeValue?: string;
      attributes?: Map<string, string>;
      style?: Record<string, string>;
      className?: string;
      id?: string;
      disabled?: boolean;
      value?: string;
      type?: string;
      readOnly?: boolean;
      htmlFor?: string;
      selected?: boolean;
      defaultSelected?: boolean;
      readonly options?: MiniNode[];
      textContent: string;
      setAttribute?: (k: string, v: string) => void;
      getAttribute?: (k: string) => string | null;
      removeAttribute?: (k: string) => void;
      appendChild?: (c: MiniNode) => MiniNode;
      insertBefore?: (c: MiniNode, ref: MiniNode | null) => MiniNode;
      removeChild?: (c: MiniNode) => MiniNode;
      addEventListener?: () => void;
      removeEventListener?: () => void;
    }

    const syncLinks = (parent: MiniNode) => {
      parent.firstChild = parent.childNodes[0] ?? null;
      for (let i = 0; i < parent.childNodes.length; i++) {
        const cur = parent.childNodes[i]!;
        cur.parentNode = parent;
        cur.previousSibling = i > 0 ? (parent.childNodes[i - 1] ?? null) : null;
        cur.nextSibling = i + 1 < parent.childNodes.length ? (parent.childNodes[i + 1] ?? null) : null;
      }
    };

    const makeText = (text: string, doc: unknown): MiniNode => ({
      nodeType: 3,
      nodeName: '#text',
      ownerDocument: doc,
      parentNode: null,
      childNodes: [],
      firstChild: null,
      nextSibling: null,
      previousSibling: null,
      nodeValue: String(text),
      get textContent() {
        return this.nodeValue ?? '';
      },
      set textContent(v: string) {
        this.nodeValue = String(v);
      },
    });

    const makeEl = (tag: string, doc: unknown): MiniNode => {
      const attrs = new Map<string, string>();
      const el: MiniNode = {
        nodeType: 1,
        nodeName: tag.toUpperCase(),
        tagName: tag.toUpperCase(),
        ownerDocument: doc,
        parentNode: null,
        childNodes: [],
        firstChild: null,
        nextSibling: null,
        previousSibling: null,
        attributes: attrs,
        style: new Proxy(
          {} as Record<string, string>,
          {
            set(target, prop, value) {
              target[String(prop)] = String(value);
              return true;
            },
            get(target, prop) {
              if (prop === 'setProperty') {
                return (k: string, v: string) => {
                  target[k] = String(v);
                };
              }
              return target[String(prop)] ?? '';
            },
          }
        ),
        setAttribute(k: string, v: string) {
          attrs.set(k, String(v));
          if (k === 'id') el.id = String(v);
          if (k === 'disabled') el.disabled = true;
        },
        getAttribute(k: string) {
          if (k === 'id' && el.id !== undefined) return el.id;
          return attrs.get(k) ?? null;
        },
        removeAttribute(k: string) {
          attrs.delete(k);
          if (k === 'disabled') el.disabled = false;
        },
        appendChild(child: MiniNode) {
          if (child.nodeType === 11) {
            for (const c of [...child.childNodes]) el.appendChild!(c);
            child.childNodes = [];
            syncLinks(child);
            return child;
          }
          if (child.parentNode && child.parentNode !== el) {
            child.parentNode.removeChild?.(child);
          }
          if (!el.childNodes.includes(child)) el.childNodes.push(child);
          syncLinks(el);
          return child;
        },
        insertBefore(child: MiniNode, ref: MiniNode | null) {
          if (!ref) return el.appendChild!(child);
          if (child.nodeType === 11) {
            for (const c of [...child.childNodes]) el.insertBefore!(c, ref);
            child.childNodes = [];
            syncLinks(child);
            return child;
          }
          if (child.parentNode) child.parentNode.removeChild?.(child);
          const idx = el.childNodes.indexOf(ref);
          if (idx === -1) el.childNodes.push(child);
          else el.childNodes.splice(idx, 0, child);
          syncLinks(el);
          return child;
        },
        removeChild(child: MiniNode) {
          const idx = el.childNodes.indexOf(child);
          if (idx !== -1) el.childNodes.splice(idx, 1);
          child.parentNode = null;
          child.nextSibling = null;
          child.previousSibling = null;
          syncLinks(el);
          return child;
        },
        addEventListener() {},
        removeEventListener() {},
        get options() {
          return el.childNodes.filter((c) => c.tagName === 'OPTION');
        },
        get textContent() {
          return el.childNodes.map((c) => c.textContent).join('');
        },
        set textContent(v: string) {
          el.childNodes = v ? [makeText(v, doc)] : [];
          syncLinks(el);
        },
      };
      return el;
    };

    const doc: Record<string, unknown> = {
      nodeType: 9,
      nodeName: '#document',
      activeElement: null,
      addEventListener() {},
      removeEventListener() {},
    };
    doc.createElement = (tag: string) => makeEl(tag, doc);
    doc.createElementNS = (_ns: string, tag: string) => makeEl(tag, doc);
    doc.createTextNode = (txt: string) => makeText(txt, doc);
    doc.createComment = (txt: string) => ({ ...makeText(txt, doc), nodeType: 8, nodeName: '#comment' });
    doc.head = makeEl('head', doc);
    doc.body = makeEl('body', doc);
    doc.createDocumentFragment = () => {
      const frag = makeEl('#fragment', doc);
      frag.nodeType = 11;
      frag.nodeName = '#document-fragment';
      return frag;
    };

    const findElements = (root: MiniNode, pred: (el: MiniNode) => boolean): MiniNode[] => {
      const out: MiniNode[] = [];
      const walk = (n: MiniNode) => {
        if (n.nodeType === 1 && pred(n)) out.push(n);
        for (const c of n.childNodes) walk(c);
      };
      walk(root);
      return out;
    };

    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevActEnv = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: unknown }).IS_REACT_ACT_ENVIRONMENT;

    let taskListener: ((task: TaskRecord) => void) | null = null;
    const capturesRef: MediaCaptureRecord[] = [];
    const runningTask: TaskRecord = {
      id: 'task-hydrated-1',
      moduleId: 'media-capture',
      title: 'Captura de página (HydratedAuthor)',
      status: 'running',
      progress: 45,
      message: 'A descarregar imagem 1/1...',
      createdAt: '2026-12-04T14:00:00.000Z',
      updatedAt: '2026-12-04T14:00:05.000Z',
    };
    let tasksSnapshot: TaskRecord[] = [runningTask];

    const mediaListMock = vi.fn(async () => [...capturesRef]);
    const getTasksMock = vi.fn(async () => tasksSnapshot);
    const mediaFfmpegStatusMock = vi.fn(async () => true);
    const onTaskUpdatedMock = vi.fn((cb: (task: TaskRecord) => void) => {
      taskListener = cb;
      return () => {
        if (taskListener === cb) taskListener = null;
      };
    });

    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as Record<string, unknown>).document = doc;
    (globalThis as Record<string, unknown>).window = {
      HTMLIFrameElement: function HTMLIFrameElement() {},
      HTMLElement: function HTMLElement() {},
      Node: function Node() {},
      addEventListener() {},
      removeEventListener() {},
      nexus: {
        mediaList: mediaListMock,
        mediaFfmpegStatus: mediaFfmpegStatusMock,
        getTasks: getTasksMock,
        onTaskUpdated: onTaskUpdatedMock,
        mediaCancel: vi.fn(async () => ({ canceled: true })),
        mediaCapturePage: vi.fn(),
        mediaDownloadUrl: vi.fn(),
        mediaExtractAudio: vi.fn(),
        mediaMergeStreams: vi.fn(),
        mediaOpenBrowser: vi.fn(),
        mediaDelete: vi.fn(),
        mediaClear: vi.fn(),
        mediaOpenFolder: vi.fn(),
        mediaExportReport: vi.fn(),
        selectFile: vi.fn(),
      },
    };

    const container = makeEl('div', doc);
    try {
      // Mount 1: hydrate running task after tab switch
      const root1 = createRoot(container as unknown as Element);
      await act(async () => {
        root1.render(React.createElement(ToastProvider, null, React.createElement(MediaCaptureView)));
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mediaListMock).toHaveBeenCalledTimes(1);
      expect(getTasksMock).toHaveBeenCalledTimes(1);
      expect(
        findElements(container, (el) => el.tagName === 'BUTTON' && el.getAttribute?.('aria-label') === 'Cancelar captura de media em curso')
      ).toHaveLength(1);
      const ffmpegSelectBusy = findElements(container, (el) => el.id === 'nx-media-ffmpeg-mode')[0]!;
      expect(ffmpegSelectBusy.disabled).toBe(true);
      expect(container.textContent).toContain('A extrair...');

      // Background task completes -> must clear isBusy AND refresh mediaList
      capturesRef.push({
        id: 'cap-hydrated-1',
        sourceUrl: 'https://www.facebook.com/post/hydrated',
        author: 'HydratedAuthor',
        destinationDir: path.join(dir, 'hydrated'),
        imageCount: 2,
        videoCount: 0,
        createdAt: '2026-12-04T14:00:10.000Z',
      });
      await act(async () => {
        taskListener?.({
          ...runningTask,
          status: 'completed',
          progress: 100,
          message: 'Concluído',
        });
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mediaListMock).toHaveBeenCalledTimes(2);
      expect(
        findElements(container, (el) => el.tagName === 'BUTTON' && el.getAttribute?.('aria-label') === 'Cancelar captura de media em curso')
      ).toHaveLength(0);
      expect(findElements(container, (el) => el.id === 'nx-media-ffmpeg-mode')[0]!.disabled).toBeFalsy();
      expect(container.textContent).toContain('Capturar Publicação Aberta');
      expect(container.textContent).toContain('HydratedAuthor');

      await act(async () => {
        root1.unmount();
      });
      expect(taskListener).toBeNull();

      // Mount 2: hydrate another running task, then emit 'canceled' -> must clear isBusy without refreshing mediaList
      mediaListMock.mockClear();
      tasksSnapshot = [
        {
          ...runningTask,
          id: 'task-hydrated-2',
          status: 'running',
        },
      ];
      const root2 = createRoot(container as unknown as Element);
      await act(async () => {
        root2.render(React.createElement(ToastProvider, null, React.createElement(MediaCaptureView)));
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(
        findElements(container, (el) => el.tagName === 'BUTTON' && el.getAttribute?.('aria-label') === 'Cancelar captura de media em curso')
      ).toHaveLength(1);

      await act(async () => {
        taskListener?.({
          ...runningTask,
          id: 'task-hydrated-2',
          status: 'canceled',
          message: 'Captura cancelada pelo utilizador.',
        });
        await Promise.resolve();
      });

      expect(mediaListMock).toHaveBeenCalledTimes(1);
      expect(
        findElements(container, (el) => el.tagName === 'BUTTON' && el.getAttribute?.('aria-label') === 'Cancelar captura de media em curso')
      ).toHaveLength(0);
      expect(findElements(container, (el) => el.id === 'nx-media-ffmpeg-mode')[0]!.disabled).toBeFalsy();
      expect(container.textContent).toContain('Capturar Publicação Aberta');

      await act(async () => {
        root2.unmount();
      });
    } finally {
      (globalThis as Record<string, unknown>).window = prevWindow;
      (globalThis as Record<string, unknown>).document = prevDoc;
      (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    }
  });

  it('rejects non-HTTP(S) URLs and sparse arrays pre-task in media:download-payload and media:download-url', async () => {
    const dir = makeTempDir();
    const db = new NexusDatabase(path.join(dir, 'db'));
    db.saveSettings({ enabledModules: { 'media-capture': true } });
    const bus = new CoreEventBus();
    const tasks = new TaskManager(db, bus);
    const modules = new ModuleRegistry(db);
    const mediaCapture = new MediaCaptureService(path.join(dir, 'downloads'), db);
    const captureBrowser = new CaptureBrowserManager(mediaCapture);

    const ctx = {
      db,
      bus,
      tasks,
      modules,
      mediaCapture,
      captureBrowser,
      getWindow: () => null,
      defaultProjectsRoot: dir,
    } as unknown as KernelContext;

    registerIpcHandlers(ctx);

    const downloadPayloadHandler = ipcHandlers.get('media:download-payload')!;
    const downloadUrlHandler = ipcHandlers.get('media:download-url')!;

    try {
      const beforeCount = tasks.listTasks().length;

      // Dangerous URL schemes in postUrl, images[].url, videos[].url, videos[].audioUrl
      await expect(
        downloadPayloadHandler(null, {
          postUrl: 'javascript:alert(1)',
          author: 'XSS',
          images: [],
          videos: [],
        })
      ).rejects.toThrow(/http/i);

      await expect(
        downloadPayloadHandler(null, {
          postUrl: 'https://example.com/post',
          author: 'Data',
          images: [{ url: 'data:image/png;base64,iVBORw0KGgo=' }],
          videos: [],
        })
      ).rejects.toThrow(/http/i);

      await expect(
        downloadPayloadHandler(null, {
          postUrl: 'https://example.com/post',
          author: 'File',
          images: [],
          videos: [{ url: 'file:///etc/passwd' }],
        })
      ).rejects.toThrow(/http/i);

      await expect(
        downloadPayloadHandler(null, {
          postUrl: 'https://example.com/post',
          author: 'AudioJs',
          images: [],
          videos: [{ url: 'https://example.com/v.mp4', audioUrl: 'javascript:alert(1)' }],
        })
      ).rejects.toThrow(/http/i);

      // Sparse arrays must be rejected pre-task before runTask is invoked
      await expect(
        downloadPayloadHandler(null, {
          postUrl: 'https://example.com/post',
          author: 'SparseImg',
          images: new Array(2),
          videos: [],
        })
      ).rejects.toThrow(/images\[0\]/);

      await expect(
        downloadPayloadHandler(null, {
          postUrl: 'https://example.com/post',
          author: 'SparseVid',
          images: [],
          videos: new Array(2),
        })
      ).rejects.toThrow(/videos\[0\]/);

      // media:download-url must reject non-HTTP(S) schemes pre-task
      await expect(downloadUrlHandler(null, 'file:///etc/passwd')).rejects.toThrow(/http/i);
      await expect(downloadUrlHandler(null, 'javascript:alert(1)')).rejects.toThrow(/http/i);
      await expect(downloadUrlHandler(null, 'data:text/html,<h1>x</h1>')).rejects.toThrow(/http/i);

      expect(tasks.listTasks().length - beforeCount).toBe(0);
    } finally {
      db.close();
    }
  });

  it('MediaCaptureView prevents cross-task getTasks() vs onTaskUpdated race, ignores orphaned running tasks, and clears stale running state on cancel false', async () => {
    let taskListener: ((task: TaskRecord) => void) | null = null;
    let resolveDeferredTasks: ((tasks: TaskRecord[]) => void) | null = null;

    const getTasksMock = vi.fn(
      () =>
        new Promise<TaskRecord[]>((resolve) => {
          resolveDeferredTasks = resolve;
        })
    );
    const mediaCancelMock = vi.fn(async () => ({ canceled: false }));

    const harness = createMiniDomHarness({
      mediaList: vi.fn(async () => []),
      mediaFfmpegStatus: vi.fn(async () => true),
      getTasks: getTasksMock,
      onTaskUpdated: vi.fn((cb: (task: TaskRecord) => void) => {
        taskListener = cb;
        return () => {
          if (taskListener === cb) taskListener = null;
        };
      }),
      mediaCancel: mediaCancelMock,
      mediaCapturePage: vi.fn(),
      mediaDownloadUrl: vi.fn(),
      mediaExtractAudio: vi.fn(),
      mediaMergeStreams: vi.fn(),
      mediaOpenBrowser: vi.fn(),
      mediaDelete: vi.fn(),
      mediaClear: vi.fn(),
      mediaOpenFolder: vi.fn(),
      mediaExportReport: vi.fn(),
      selectFile: vi.fn(),
    });

    try {
      // 1. Cross-task race: task-1 completes, task-2 starts & completes BEFORE deferred getTasks() resolves with [task-1 running]
      const root1 = createRoot(harness.container as unknown as Element);
      await act(async () => {
        root1.render(React.createElement(ToastProvider, null, React.createElement(MediaCaptureView)));
        await Promise.resolve();
      });

      await act(async () => {
        taskListener?.({
          id: 'task-1',
          moduleId: 'media-capture',
          title: 'Task 1',
          status: 'completed',
          progress: 100,
          message: 'Concluído',
          createdAt: '2026-12-04T14:00:00.000Z',
          updatedAt: '2026-12-04T14:00:02.000Z',
        });
        taskListener?.({
          id: 'task-2',
          moduleId: 'media-capture',
          title: 'Task 2',
          status: 'running',
          progress: 50,
          message: 'A descarregar...',
          createdAt: '2026-12-04T14:00:03.000Z',
          updatedAt: '2026-12-04T14:00:04.000Z',
        });
        taskListener?.({
          id: 'task-2',
          moduleId: 'media-capture',
          title: 'Task 2',
          status: 'completed',
          progress: 100,
          message: 'Concluído',
          createdAt: '2026-12-04T14:00:03.000Z',
          updatedAt: '2026-12-04T14:00:05.000Z',
        });
      });

      await act(async () => {
        resolveDeferredTasks?.([
          {
            id: 'task-1',
            moduleId: 'media-capture',
            title: 'Task 1',
            status: 'running',
            progress: 25,
            message: 'Stale running snapshot',
            createdAt: '2026-12-04T14:00:00.000Z',
            updatedAt: '2026-12-04T14:00:01.000Z',
          },
        ]);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(
        harness.findElements(
          harness.container,
          (el) => el.tagName === 'BUTTON' && el.getAttribute?.('aria-label') === 'Cancelar captura de media em curso'
        )
      ).toHaveLength(0);
      expect(harness.findElements(harness.container, (el) => el.id === 'nx-media-ffmpeg-mode')[0]!.disabled).toBeFalsy();
      expect(harness.container.textContent).toContain('Capturar Publicação Aberta');

      await act(async () => {
        root1.unmount();
      });

      // 2. Orphaned older 'running' task behind newer 'completed' task must not wedge isBusy
      getTasksMock.mockResolvedValueOnce([
        {
          id: 'task-newer-completed',
          moduleId: 'media-capture',
          title: 'Newer Completed',
          status: 'completed',
          progress: 100,
          message: 'Concluído',
          createdAt: '2026-12-04T14:10:00.000Z',
          updatedAt: '2026-12-04T14:10:05.000Z',
        },
        {
          id: 'task-older-orphan',
          moduleId: 'media-capture',
          title: 'Orphan Running Task',
          status: 'running',
          progress: 40,
          message: 'Preso',
          createdAt: '2026-12-04T14:05:00.000Z',
          updatedAt: '2026-12-04T14:05:05.000Z',
        },
      ]);

      const root2 = createRoot(harness.container as unknown as Element);
      await act(async () => {
        root2.render(React.createElement(ToastProvider, null, React.createElement(MediaCaptureView)));
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(
        harness.findElements(
          harness.container,
          (el) => el.tagName === 'BUTTON' && el.getAttribute?.('aria-label') === 'Cancelar captura de media em curso'
        )
      ).toHaveLength(0);
      expect(harness.findElements(harness.container, (el) => el.id === 'nx-media-ffmpeg-mode')[0]!.disabled).toBeFalsy();

      await act(async () => {
        root2.unmount();
      });

      // 3. Hydrated running task where mediaCancel() returns { canceled: false } clears stale running state
      getTasksMock.mockResolvedValueOnce([
        {
          id: 'task-stale-running',
          moduleId: 'media-capture',
          title: 'Stale Running',
          status: 'running',
          progress: 50,
          message: 'Em curso',
          createdAt: '2026-12-04T14:20:00.000Z',
          updatedAt: '2026-12-04T14:20:05.000Z',
        },
      ]);

      const root3 = createRoot(harness.container as unknown as Element);
      await act(async () => {
        root3.render(React.createElement(ToastProvider, null, React.createElement(MediaCaptureView)));
        await Promise.resolve();
        await Promise.resolve();
      });

      const cancelBtns = harness.findElements(
        harness.container,
        (el) => el.tagName === 'BUTTON' && el.getAttribute?.('aria-label') === 'Cancelar captura de media em curso'
      );
      expect(cancelBtns).toHaveLength(1);

      await act(async () => {
        harness.clickElement(cancelBtns[0]!);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mediaCancelMock).toHaveBeenCalledTimes(1);
      expect(
        harness.findElements(
          harness.container,
          (el) => el.tagName === 'BUTTON' && el.getAttribute?.('aria-label') === 'Cancelar captura de media em curso'
        )
      ).toHaveLength(0);
      expect(harness.findElements(harness.container, (el) => el.id === 'nx-media-ffmpeg-mode')[0]!.disabled).toBeFalsy();

      await act(async () => {
        root3.unmount();
      });
    } finally {
      harness.restore();
    }
  });

  it('MediaCaptureView isolates mediaList() rejections on mount, preserves post-success notice, and catches delete rejections', async () => {
    const dir = makeTempDir();
    const unhandledErrors: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledErrors.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    const mediaListMock = vi.fn(async () => {
      throw new Error('DB read failed on mount');
    });
    const mediaCapturePageMock = vi.fn(async () => ({
      ok: true,
      record: {
        id: 'cap-ok-1',
        sourceUrl: 'https://www.facebook.com/post/ok',
        author: 'OkAuthor',
        destinationDir: path.join(dir, 'ok'),
        imageCount: 1,
        videoCount: 0,
        createdAt: '2026-12-04T14:30:00.000Z',
      },
    }));
    const mediaDeleteMock = vi.fn(async () => {
      throw new Error('Delete failed cleanly');
    });

    const harness = createMiniDomHarness({
      mediaList: mediaListMock,
      mediaFfmpegStatus: vi.fn(async () => true),
      getTasks: vi.fn(async () => []),
      onTaskUpdated: vi.fn(() => () => {}),
      mediaCancel: vi.fn(async () => ({ canceled: false })),
      mediaCapturePage: mediaCapturePageMock,
      mediaDownloadUrl: vi.fn(),
      mediaExtractAudio: vi.fn(),
      mediaMergeStreams: vi.fn(),
      mediaOpenBrowser: vi.fn(),
      mediaDelete: mediaDeleteMock,
      mediaClear: vi.fn(),
      mediaOpenFolder: vi.fn(),
      mediaExportReport: vi.fn(),
      selectFile: vi.fn(),
    });

    try {
      const root1 = createRoot(harness.container as unknown as Element);
      await act(async () => {
        root1.render(React.createElement(ToastProvider, null, React.createElement(MediaCaptureView)));
        await Promise.resolve();
        await Promise.resolve();
      });

      // Settled mediaFfmpegStatus still applies despite mediaList rejection, with 0 unhandled rejections
      expect(harness.container.textContent).toContain('FFmpeg no sistema: Disponível');

      // Capture succeeds -> post-success refresh fails -> success notice must remain intact
      const captureBtn = harness.findElements(
        harness.container,
        (el) => el.tagName === 'BUTTON' && el.textContent.includes('Capturar Publicação Aberta')
      )[0]!;
      await act(async () => {
        harness.clickElement(captureBtn);
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mediaCapturePageMock).toHaveBeenCalledTimes(1);
      expect(harness.body.textContent).toContain('Publicação capturada em resolução máxima e registada no SQLite.');
      // The post-capture refresh keeps the success toast and does not raise a second read error.
      expect(harness.body.textContent.split('DB read failed on mount').length - 1).toBe(1);

      await act(async () => {
        root1.unmount();
      });

      // Delete rejection is caught in UI state without unhandledRejection
      mediaListMock.mockResolvedValueOnce([
        {
          id: 'cap-del-1',
          sourceUrl: 'https://www.facebook.com/post/del',
          author: 'DeleteTargetAuthor',
          destinationDir: path.join(dir, 'del'),
          imageCount: 1,
          videoCount: 0,
          createdAt: '2026-12-04T14:35:00.000Z',
        },
      ]);

      const root2 = createRoot(harness.container as unknown as Element);
      await act(async () => {
        root2.render(React.createElement(ToastProvider, null, React.createElement(MediaCaptureView)));
        await Promise.resolve();
        await Promise.resolve();
      });

      const delBtn = harness.findElements(
        harness.container,
        (el) => el.tagName === 'BUTTON' && el.getAttribute?.('aria-label') === 'Remover registo DeleteTargetAuthor'
      )[0]!;
      await act(async () => {
        harness.clickElement(delBtn);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mediaDeleteMock).toHaveBeenCalledWith('cap-del-1');
      expect(harness.body.textContent).toContain('Delete failed cleanly');

      await act(async () => {
        root2.unmount();
      });

      await new Promise((r) => setTimeout(r, 20));
      expect(unhandledErrors).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
      harness.restore();
    }
  });
});
