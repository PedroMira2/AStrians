import { BrowserWindow, session } from 'electron';
import type {
  ExtractedMediaPayload,
  MediaCaptureDownloadOptions,
  MediaCaptureRecord,
  MediaProgressEvent,
} from '@nexus/contracts';
import { isMediaCanceledError, type MediaCaptureService } from '@nexus/media-capture';

const FACEBOOK_VIEWER_EXTRACT_SCRIPT = `(() => {
  try {
    const images = [];
    let viewerImg = document.querySelector('div[data-visualcompletion="media-vc-image"] img')
      || document.querySelector('div[role="dialog"] img[src*="fbcdn.net"]');
    if (!viewerImg) {
      const imgs = Array.from(document.querySelectorAll('img')).filter(i => (i.src || '').includes('fbcdn.net'));
      imgs.sort((a, b) => (b.naturalWidth * b.naturalHeight) - (a.naturalWidth * a.naturalHeight));
      viewerImg = imgs[0];
    }
    if (viewerImg) {
      let bestUrl = viewerImg.currentSrc || viewerImg.src;
      let bestWidth = viewerImg.naturalWidth || 0;
      const srcset = viewerImg.getAttribute('srcset') || '';
      if (srcset) {
        const parts = srcset.split(',').map(s => {
          const p = s.trim().split(/\\s+/);
          const w = p[1] && p[1].endsWith('w') ? parseInt(p[1], 10) || 0 : 0;
          return { url: p[0], width: w };
        }).sort((a, b) => b.width - a.width);
        if (parts[0] && parts[0].width >= bestWidth) {
          bestUrl = parts[0].url;
          bestWidth = parts[0].width;
        }
      }
      if (bestUrl && !bestUrl.startsWith('blob:')) {
        images.push({ url: bestUrl, width: bestWidth, height: viewerImg.naturalHeight || 0 });
      }
    }

    const videoSet = new Set();
    const videos = [];
    for (const v of Array.from(document.querySelectorAll('video'))) {
      const candidates = [v.currentSrc, v.src];
      for (const s of Array.from(v.querySelectorAll('source'))) {
        if (s.src) candidates.push(s.src);
      }
      for (const candidate of candidates) {
        if (candidate && !candidate.startsWith('blob:') && !candidate.startsWith('data:') && !videoSet.has(candidate)) {
          videoSet.add(candidate);
          videos.push({ url: candidate });
          break;
        }
      }
    }

    if (images.length === 0 && videos.length === 0) {
      return { ok: false, error: 'Nenhuma imagem ou vídeo encontrado na página atual.' };
    }

    const authorEl = document.querySelector('div[role="dialog"] h2 strong, h2 strong');
    const textEl = document.querySelector('div[role="dialog"] div[dir="auto"], div[data-ad-preview="message"]');
    return {
      ok: true,
      payload: {
        postUrl: window.location.href,
        author: authorEl ? authorEl.innerText.trim() : 'Facebook_User',
        date: new Date().toLocaleDateString('pt-PT'),
        text: textEl ? textEl.innerText.trim() : '',
        images,
        videos
      }
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
})();`;

/**
 * Janela isolada para navegação e extração (isolamento de site e sandbox ativos).
 */
export class CaptureBrowserManager {
  private win: BrowserWindow | null = null;
  private readonly partition = 'persist:nexus_media_capture';

  constructor(private readonly captureService: MediaCaptureService) {}

  public openSessionWindow(initialUrl = 'https://www.facebook.com'): { opened: boolean } {
    if (this.win && !this.win.isDestroyed()) {
      this.win.focus();
      return { opened: true };
    }

    this.win = new BrowserWindow({
      width: 1180,
      height: 780,
      title: 'AStrians Nexus — Navegador Isolado de Captura',
      webPreferences: {
        partition: this.partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });

    this.win.webContents.setWindowOpenHandler?.(({ url }) => {
      if (url.startsWith('https://') && this.win && !this.win.isDestroyed()) {
        void this.win.loadURL(url);
      }
      return { action: 'deny' };
    });
    this.win.webContents.on?.('will-navigate', (event, targetUrl) => {
      if (!targetUrl.startsWith('https://') && !targetUrl.startsWith('http://127.0.0.1')) {
        event.preventDefault();
      }
    });

    void this.win.loadURL(initialUrl);
    this.win.on('closed', () => {
      this.win = null;
    });
    return { opened: true };
  }

  public async extractCurrentPage(): Promise<{
    ok: boolean;
    error?: string;
    payload?: ExtractedMediaPayload;
    cookieHeader?: string;
  }> {
    if (!this.win || this.win.isDestroyed()) {
      return { ok: false, error: 'Abra primeiro a janela isolada de captura.' };
    }

    const result = (await this.win.webContents.executeJavaScript(FACEBOOK_VIEWER_EXTRACT_SCRIPT, true)) as {
      ok: boolean;
      error?: string;
      payload?: ExtractedMediaPayload;
    };

    if (!result?.ok || !result.payload) {
      return { ok: false, error: result?.error ?? 'Falha na extração da página.' };
    }

    const fbSession = session.fromPartition(this.partition);
    const cookies = await fbSession.cookies.get({ url: this.win.webContents.getURL() });
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');

    return { ok: true, payload: result.payload, cookieHeader };
  }

  public async captureCurrentPage(
    onProgress?: (completed: number, total: number, detail?: MediaProgressEvent) => void,
    options?: MediaCaptureDownloadOptions
  ): Promise<{ ok: boolean; canceled?: boolean; error?: string; record?: MediaCaptureRecord }> {
    const extracted = await this.extractCurrentPage();
    if (!extracted.ok || !extracted.payload) {
      return { ok: false, error: extracted.error ?? 'Falha na extração da página.' };
    }

    try {
      const record = await this.captureService.downloadPublication(
        extracted.payload,
        extracted.cookieHeader ?? '',
        onProgress,
        options
      );
      return { ok: true, record };
    } catch (err) {
      if (isMediaCanceledError(err)) {
        return {
          ok: false,
          canceled: true,
          error: err instanceof Error ? err.message : 'Captura cancelada pelo utilizador.',
        };
      }
      throw err;
    }
  }

  public close(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.close();
    }
    this.win = null;
  }
}
