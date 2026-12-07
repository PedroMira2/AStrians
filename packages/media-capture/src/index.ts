import { execFile, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  ExtractedMediaPayload,
  MediaAudioFormat,
  MediaCaptureDownloadOptions,
  MediaCaptureRecord,
  MediaExtractAudioResult,
  MediaMergeStreamsResult,
  MediaProgressEvent,
} from '@nexus/contracts';
import type { NexusDatabase } from '@nexus/database';

const execFileAsync = promisify(execFile);

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface ImageDimensions {
  width: number;
  height: number;
  type: 'png' | 'gif' | 'webp' | 'jpg';
}

export function getBestUrlFromSrcset(srcset: string): string | null {
  if (!srcset || typeof srcset !== 'string') return null;
  const candidates = srcset
    .split(',')
    .map((item) => {
      const parts = item.trim().split(/\s+/);
      const url = parts[0] ?? '';
      let width = 0;
      if (parts[1]?.endsWith('w')) {
        width = parseInt(parts[1].slice(0, -1), 10) || 0;
      } else if (parts[1]?.endsWith('x')) {
        width = (parseFloat(parts[1].slice(0, -1)) || 1) * 1000;
      }
      return { url, width };
    })
    .filter((c) => Boolean(c.url));

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.width - a.width);
  return candidates[0]?.url ?? null;
}

export function getImageDimensions(buffer: Buffer): ImageDimensions | null {
  if (!buffer || buffer.length < 24) return null;

  // PNG
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), type: 'png' };
  }

  // GIF
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8), type: 'gif' };
  }

  // WebP
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buffer.toString('ascii', 12, 16);
    if (chunk === 'VP8 ' && buffer.length >= 30) {
      return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff, type: 'webp' };
    }
    if (chunk === 'VP8L' && buffer.length >= 25) {
      const b0 = buffer[21]!, b1 = buffer[22]!, b2 = buffer[23]!, b3 = buffer[24]!;
      return {
        width: 1 + (((b1 & 0x3f) << 8) | b0),
        height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
        type: 'webp',
      };
    }
    if (chunk === 'VP8X' && buffer.length >= 30) {
      return {
        width: 1 + buffer.readUIntLE(24, 3),
        height: 1 + buffer.readUIntLE(27, 3),
        type: 'webp',
      };
    }
  }

  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 8 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = buffer[offset + 1]!;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        return {
          height: buffer.readUInt16BE(offset + 5),
          width: buffer.readUInt16BE(offset + 7),
          type: 'jpg',
        };
      }
      const length = buffer.readUInt16BE(offset + 2);
      if (length < 2) break;
      offset += 2 + length;
    }
  }

  return null;
}

export function sanitizeFolderName(name: string): string {
  return (name || 'desconhecido')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50) || 'desconhecido';
}

export class MediaCaptureCanceledError extends Error {
  public readonly code = 'MEDIA_CAPTURE_CANCELED';
  constructor(message = 'Captura cancelada pelo utilizador.') {
    super(message);
    this.name = 'MediaCaptureCanceledError';
  }
}

export function isMediaCanceledError(err: unknown): boolean {
  if (err instanceof MediaCaptureCanceledError) return true;
  if (!err || typeof err !== 'object') return false;
  const rec = err as { name?: unknown; code?: unknown };
  return (
    rec.name === 'AbortError' ||
    rec.name === 'MediaCaptureCanceledError' ||
    rec.code === 'ABORT_ERR' ||
    rec.code === 'MEDIA_CAPTURE_CANCELED'
  );
}

export interface MediaCaptureServiceOptions {
  ffmpegCommand?: string;
  ffmpegPrefixArgs?: string[];
}

const VALID_AUDIO_FORMATS: ReadonlySet<MediaAudioFormat> = new Set(['mp3', 'm4a', 'wav']);
const VIDEO_FILE_EXTENSIONS = new Set(['.mp4', '.webm', '.mkv', '.mov', '.ts', '.m4v']);

function normalizeVideoExt(rawUrl: string, mimeType?: string): string {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.includes('webm')) return '.webm';
  if (mime.includes('mp2t')) return '.ts';
  if (mime.includes('matroska')) return '.mkv';
  if (mime.includes('quicktime')) return '.mov';
  if (mime.includes('mp4')) return '.mp4';
  try {
    const ext = path.extname(new URL(rawUrl).pathname).toLowerCase();
    if (VIDEO_FILE_EXTENSIONS.has(ext)) return ext;
  } catch {
    // ignore invalid URL
  }
  return '.mp4';
}

function resolveVideoFileFromTarget(targetPath: string): string {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Caminho não encontrado: ${targetPath}`);
  }
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    return targetPath;
  }
  if (!stat.isDirectory()) {
    throw new Error(`Caminho inválido para extração de áudio: ${targetPath}`);
  }
  const videosSubdir = path.join(targetPath, 'videos');
  const searchDirs = fs.existsSync(videosSubdir) && fs.statSync(videosSubdir).isDirectory()
    ? [videosSubdir, targetPath]
    : [targetPath];

  for (const dir of searchDirs) {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (VIDEO_FILE_EXTENSIONS.has(ext)) {
        return path.join(dir, entry.name);
      }
    }
  }
  throw new Error(`Nenhum ficheiro de vídeo compatível encontrado em ${targetPath}.`);
}

export class MediaCaptureService {
  private activeAbort: AbortController | null = null;
  private activeChild: ChildProcess | null = null;
  private readonly ffmpegCommand: string;
  private readonly ffmpegPrefixArgs: string[];

  constructor(
    private readonly baseDownloadDir: string,
    private readonly db: NexusDatabase,
    options?: MediaCaptureServiceOptions
  ) {
    this.ffmpegCommand = options?.ffmpegCommand ?? 'ffmpeg';
    this.ffmpegPrefixArgs = options?.ffmpegPrefixArgs ?? [];
    fs.mkdirSync(this.baseDownloadDir, { recursive: true });
  }

  public cancelActiveDownload(): boolean {
    const hadActive = Boolean(this.activeAbort || this.activeChild);
    if (this.activeAbort && !this.activeAbort.signal.aborted) {
      this.activeAbort.abort(new MediaCaptureCanceledError());
    }
    const child = this.activeChild;
    if (child && child.exitCode === null && child.signalCode === null) {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore if already exited
      }
      const killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
        }
      }, 1500);
      killTimer.unref();
      child.once('close', () => clearTimeout(killTimer));
    }
    return hadActive;
  }

  public listCaptures(limit = 50): MediaCaptureRecord[] {
    return this.db.listMediaCaptures(limit);
  }

  public async isFfmpegAvailable(): Promise<boolean> {
    try {
      await execFileAsync(this.ffmpegCommand, [...this.ffmpegPrefixArgs, '-version'], {
        timeout: 3000,
        windowsHide: true,
      });
      return true;
    } catch {
      return false;
    }
  }

  private beginOperation(): AbortController {
    if (this.activeAbort) {
      throw new Error('Já existe uma operação de captura em curso.');
    }
    const controller = new AbortController();
    this.activeAbort = controller;
    return controller;
  }

  private async fetchToBufferWithProgress(
    url: string,
    headers: Record<string, string>,
    signal: AbortSignal,
    onByteProgress?: (bytesDownloaded: number, totalBytes?: number) => void
  ): Promise<{ ok: boolean; status: number; buffer: Buffer; contentType: string }> {
    if (signal.aborted) {
      throw new MediaCaptureCanceledError();
    }
    let resp: Response;
    try {
      resp = await fetch(url, { headers, signal });
    } catch (err) {
      if (signal.aborted || isMediaCanceledError(err)) {
        throw new MediaCaptureCanceledError();
      }
      throw err;
    }

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    const rawLen = resp.headers.get('content-length');
    const parsedLen = rawLen ? Number.parseInt(rawLen, 10) : Number.NaN;
    const totalBytes = Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : undefined;

    if (!resp.body) {
      try {
        const buf = Buffer.from(await resp.arrayBuffer());
        if (signal.aborted) throw new MediaCaptureCanceledError();
        onByteProgress?.(buf.length, totalBytes ?? buf.length);
        return { ok: resp.ok, status: resp.status, buffer: buf, contentType };
      } catch (err) {
        if (signal.aborted || isMediaCanceledError(err)) {
          throw new MediaCaptureCanceledError();
        }
        throw err;
      }
    }

    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytesDownloaded = 0;
    let lastEmitAt = 0;

    try {
      while (true) {
        if (signal.aborted) {
          await reader.cancel().catch(() => {});
          throw new MediaCaptureCanceledError();
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (signal.aborted) {
          await reader.cancel().catch(() => {});
          throw new MediaCaptureCanceledError();
        }
        if (value && value.byteLength > 0) {
          chunks.push(value);
          bytesDownloaded += value.byteLength;
          const now = Date.now();
          if (now - lastEmitAt >= 120) {
            lastEmitAt = now;
            onByteProgress?.(bytesDownloaded, totalBytes);
          }
        }
      }
    } catch (err) {
      await reader.cancel().catch(() => {});
      if (signal.aborted || isMediaCanceledError(err)) {
        throw new MediaCaptureCanceledError();
      }
      throw err;
    }

    onByteProgress?.(bytesDownloaded, totalBytes ?? bytesDownloaded);
    const buffer = Buffer.concat(chunks);
    return { ok: resp.ok, status: resp.status, buffer, contentType };
  }

  private runFfmpeg(
    args: string[],
    signal: AbortSignal,
    onProgressMsg?: (msg: string) => void
  ): Promise<void> {
    if (signal.aborted) {
      return Promise.reject(new MediaCaptureCanceledError());
    }
    return new Promise((resolve, reject) => {
      const child = spawn(this.ffmpegCommand, [...this.ffmpegPrefixArgs, ...args], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.activeChild = child;

      let stderrTail = '';
      let lastProgressAt = 0;
      let killTimer: ReturnType<typeof setTimeout> | null = null;
      let settled = false;

      const cleanup = () => {
        signal.removeEventListener('abort', onAbort);
        if (killTimer) {
          clearTimeout(killTimer);
          killTimer = null;
        }
        if (this.activeChild === child) {
          this.activeChild = null;
        }
      };

      const onAbort = () => {
        if (child.exitCode === null && child.signalCode === null) {
          try {
            child.kill('SIGTERM');
          } catch {
            // ignore
          }
          killTimer = setTimeout(() => {
            if (child.exitCode === null && child.signalCode === null) {
              try {
                child.kill('SIGKILL');
              } catch {
                // ignore
              }
            }
          }, 1500);
          killTimer.unref();
        }
      };

      signal.addEventListener('abort', onAbort, { once: true });

      child.stderr?.on('data', (chunk: Buffer | string) => {
        const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
        stderrTail = (stderrTail + text).slice(-1024);
        const now = Date.now();
        if (onProgressMsg && now - lastProgressAt >= 200) {
          const timeMatch = text.match(/time=(\d{2}:\d{2}:\d{2}(?:\.\d+)?)/);
          if (timeMatch?.[1]) {
            lastProgressAt = now;
            onProgressMsg(`FFmpeg a processar (${timeMatch[1]})...`);
          }
        }
      });

      child.once('error', (err: NodeJS.ErrnoException) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (signal.aborted) {
          reject(new MediaCaptureCanceledError());
          return;
        }
        if (err.code === 'ENOENT') {
          reject(new Error('FFmpeg não encontrado no sistema. Instale o ffmpeg e garanta que está no PATH.'));
          return;
        }
        reject(new Error(`Falha ao iniciar FFmpeg: ${err.message}`));
      });

      child.once('close', (code) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (signal.aborted) {
          reject(new MediaCaptureCanceledError());
          return;
        }
        if (code !== 0) {
          const detail = stderrTail.trim().split(/\r?\n/).slice(-3).join(' | ');
          reject(new Error(`FFmpeg terminou com código ${code ?? 'desconhecido'}${detail ? `: ${detail}` : ''}`));
          return;
        }
        resolve();
      });
    });
  }

  private async _extractAudioFromFile(
    videoFile: string,
    format: MediaAudioFormat,
    signal: AbortSignal,
    onProgressMsg?: (msg: string) => void
  ): Promise<MediaExtractAudioResult> {
    if (!VALID_AUDIO_FORMATS.has(format)) {
      throw new Error(`Formato de áudio não suportado: ${String(format)}`);
    }
    const parsedPath = path.parse(videoFile);
    const candidatePath = path.join(parsedPath.dir, `${parsedPath.name}.${format}`);
    const outPath =
      path.resolve(candidatePath) === path.resolve(videoFile)
        ? path.join(parsedPath.dir, `${parsedPath.name}_audio.${format}`)
        : candidatePath;

    const codecArgs =
      format === 'mp3'
        ? ['-vn', '-acodec', 'libmp3lame', '-q:a', '2']
        : format === 'm4a'
          ? ['-vn', '-c:a', 'aac', '-b:a', '192k']
          : ['-vn', '-acodec', 'pcm_s16le'];

    try {
      await this.runFfmpeg(['-y', '-i', videoFile, ...codecArgs, outPath], signal, onProgressMsg);
      if (signal.aborted) {
        throw new MediaCaptureCanceledError();
      }
      const stat = fs.statSync(outPath);
      return { outputPath: outPath, format, sizeBytes: stat.size };
    } catch (err) {
      if (fs.existsSync(outPath)) {
        fs.rmSync(outPath, { force: true });
      }
      if (signal.aborted || isMediaCanceledError(err)) {
        throw err instanceof MediaCaptureCanceledError ? err : new MediaCaptureCanceledError();
      }
      throw err;
    }
  }

  public async extractAudio(
    targetPath: string,
    options?: { format?: MediaAudioFormat; onProgress?: (ev: MediaProgressEvent) => void }
  ): Promise<MediaExtractAudioResult> {
    const format: MediaAudioFormat = options?.format ?? 'mp3';
    if (!VALID_AUDIO_FORMATS.has(format)) {
      throw new Error(`Formato de áudio inválido: ${String(format)}. Use mp3, m4a ou wav.`);
    }
    const videoFile = resolveVideoFileFromTarget(targetPath);
    const controller = this.beginOperation();
    try {
      options?.onProgress?.({
        stage: 'ffmpeg',
        percent: 15,
        completedItems: 0,
        totalItems: 1,
        message: `A extrair áudio (${format.toUpperCase()}) de ${path.basename(videoFile)}...`,
      });
      const result = await this._extractAudioFromFile(videoFile, format, controller.signal, (msg) => {
        options?.onProgress?.({
          stage: 'ffmpeg',
          percent: 60,
          completedItems: 0,
          totalItems: 1,
          message: msg,
        });
      });
      options?.onProgress?.({
        stage: 'completed',
        percent: 100,
        completedItems: 1,
        totalItems: 1,
        message: `Áudio extraído: ${path.basename(result.outputPath)}`,
      });
      return result;
    } finally {
      this.activeAbort = null;
    }
  }

  public async mergeVideoAndAudio(
    videoPath: string,
    audioPath: string,
    options?: { outputPath?: string; onProgress?: (ev: MediaProgressEvent) => void }
  ): Promise<MediaMergeStreamsResult> {
    if (!fs.existsSync(videoPath) || !fs.statSync(videoPath).isFile()) {
      throw new Error(`Ficheiro de vídeo não encontrado: ${videoPath}`);
    }
    if (!fs.existsSync(audioPath) || !fs.statSync(audioPath).isFile()) {
      throw new Error(`Ficheiro de áudio não encontrado: ${audioPath}`);
    }
    const parsedVideo = path.parse(videoPath);
    const outPath =
      options?.outputPath ?? path.join(parsedVideo.dir, `${parsedVideo.name}_merged.mp4`);

    const controller = this.beginOperation();
    try {
      options?.onProgress?.({
        stage: 'ffmpeg',
        percent: 15,
        completedItems: 0,
        totalItems: 1,
        message: `A fundir ${parsedVideo.base} + ${path.basename(audioPath)} via FFmpeg...`,
      });
      try {
        await this.runFfmpeg(
          ['-y', '-i', videoPath, '-i', audioPath, '-c:v', 'copy', '-c:a', 'aac', '-shortest', outPath],
          controller.signal,
          (msg) => {
            options?.onProgress?.({
              stage: 'ffmpeg',
              percent: 60,
              completedItems: 0,
              totalItems: 1,
              message: msg,
            });
          }
        );
        if (controller.signal.aborted) {
          throw new MediaCaptureCanceledError();
        }
        const stat = fs.statSync(outPath);
        options?.onProgress?.({
          stage: 'completed',
          percent: 100,
          completedItems: 1,
          totalItems: 1,
          message: `Fusão concluída: ${path.basename(outPath)}`,
        });
        return { outputPath: outPath, sizeBytes: stat.size };
      } catch (err) {
        if (fs.existsSync(outPath)) {
          fs.rmSync(outPath, { force: true });
        }
        if (controller.signal.aborted || isMediaCanceledError(err)) {
          throw err instanceof MediaCaptureCanceledError ? err : new MediaCaptureCanceledError();
        }
        throw err;
      }
    } finally {
      this.activeAbort = null;
    }
  }

  public async downloadPublication(
    payload: ExtractedMediaPayload,
    cookieHeader = '',
    onProgress?: (completed: number, total: number, detail?: MediaProgressEvent) => void,
    options?: MediaCaptureDownloadOptions
  ): Promise<MediaCaptureRecord> {
    const controller = this.beginOperation();
    try {
      return await this._downloadPublication(payload, cookieHeader, onProgress, options, controller);
    } finally {
      this.activeAbort = null;
    }
  }

  private async _downloadPublication(
    payload: ExtractedMediaPayload,
    cookieHeader: string,
    onProgress: ((completed: number, total: number, detail?: MediaProgressEvent) => void) | undefined,
    options: MediaCaptureDownloadOptions | undefined,
    controller: AbortController
  ): Promise<MediaCaptureRecord> {
    const { signal } = controller;
    if (signal.aborted) {
      throw new MediaCaptureCanceledError();
    }

    const datePrefix = new Date()
      .toISOString()
      .replace(/T/, '_')
      .replace(/:/g, '-')
      .replace(/\./g, '-')
      .replace(/Z$/, '');
    const uniqueSuffix = crypto.randomUUID().slice(0, 6);
    const safeAuthor = sanitizeFolderName(payload.author);
    const destDir = path.join(this.baseDownloadDir, `[${datePrefix}_${uniqueSuffix}] ${safeAuthor}`);
    const destDirPreExisted = fs.existsSync(destDir);
    const imagesDir = path.join(destDir, 'imagens');
    const videosDir = path.join(destDir, 'videos');

    const ensureImagesDir = () => fs.mkdirSync(imagesDir, { recursive: true });
    const ensureVideosDir = () => fs.mkdirSync(videosDir, { recursive: true });

    const total = payload.images.length + payload.videos.length;
    let completed = 0;

    const headers: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    };
    if (cookieHeader) headers.Cookie = cookieHeader;

    const partFiles = new Set<string>();
    const cleanupParts = () => {
      for (const pf of partFiles) {
        try {
          if (fs.existsSync(pf)) fs.rmSync(pf, { force: true });
        } catch {
          // ignore
        }
      }
      partFiles.clear();
    };

    const emitStage = (
      stage: MediaProgressEvent['stage'],
      percent: number,
      message: string,
      bytesDownloaded?: number,
      totalBytes?: number
    ) => {
      onProgress?.(completed, total, {
        stage,
        percent: Math.max(0, Math.min(100, Math.round(percent))),
        completedItems: completed,
        totalItems: total,
        bytesDownloaded,
        totalBytes,
        message,
      });
    };

    try {
      const savedImages: Array<{ file: string; width: number; height: number }> = [];
      for (let i = 0; i < payload.images.length; i++) {
        if (signal.aborted) throw new MediaCaptureCanceledError();
        const img = payload.images[i]!;
        const resp = await this.fetchToBufferWithProgress(img.url, headers, signal, (bytes, totalBytes) => {
          const itemFrac = totalBytes ? Math.min(0.95, bytes / totalBytes) : 0.5;
          const pct = total > 0 ? ((completed + itemFrac) / total) * 90 : 50;
          emitStage(
            'downloading',
            pct,
            `A descarregar imagem ${i + 1}/${payload.images.length}...`,
            bytes,
            totalBytes
          );
        });
        if (signal.aborted) throw new MediaCaptureCanceledError();
        if (resp.ok) {
          ensureImagesDir();
          const buf = resp.buffer;
          const dims = getImageDimensions(buf);
          const ext = dims?.type ?? 'jpg';
          const w = dims?.width ?? img.width ?? 0;
          const h = dims?.height ?? img.height ?? 0;
          const dimSuffix = w > 0 && h > 0 ? `_${w}x${h}` : '';
          const fileName = `foto_${String(i + 1).padStart(2, '0')}${dimSuffix}.${ext}`;
          fs.writeFileSync(path.join(imagesDir, fileName), buf);
          savedImages.push({ file: fileName, width: w, height: h });
        }
        completed++;
        emitStage(
          'downloading',
          total > 0 ? (completed / total) * 90 : 90,
          `Descarregados ${completed}/${total} ficheiros`
        );
      }

      const savedVideos: string[] = [];
      for (let i = 0; i < payload.videos.length; i++) {
        if (signal.aborted) throw new MediaCaptureCanceledError();
        const vid = payload.videos[i]!;
        const baseName = `video_${String(i + 1).padStart(2, '0')}`;
        const rawExt = normalizeVideoExt(vid.url, vid.mimeType);

        if (vid.audioUrl) {
          const vResp = await this.fetchToBufferWithProgress(vid.url, headers, signal, (bytes, totalBytes) => {
            const itemFrac = totalBytes ? Math.min(0.45, (bytes / totalBytes) * 0.45) : 0.25;
            const pct = total > 0 ? ((completed + itemFrac) / total) * 90 : 40;
            emitStage(
              'downloading',
              pct,
              `A descarregar faixa de vídeo ${i + 1}/${payload.videos.length}...`,
              bytes,
              totalBytes
            );
          });
          if (signal.aborted) throw new MediaCaptureCanceledError();

          const aResp = await this.fetchToBufferWithProgress(vid.audioUrl, headers, signal, (bytes, totalBytes) => {
            const itemFrac = 0.45 + (totalBytes ? Math.min(0.45, (bytes / totalBytes) * 0.45) : 0.25);
            const pct = total > 0 ? ((completed + itemFrac) / total) * 90 : 70;
            emitStage(
              'downloading',
              pct,
              `A descarregar faixa de áudio ${i + 1}/${payload.videos.length}...`,
              bytes,
              totalBytes
            );
          });
          if (signal.aborted) throw new MediaCaptureCanceledError();

          if (vResp.ok && aResp.ok) {
            ensureVideosDir();
            const vPart = path.join(videosDir, `${baseName}.video.part`);
            const aPart = path.join(videosDir, `${baseName}.audio.part`);
            partFiles.add(vPart);
            partFiles.add(aPart);
            fs.writeFileSync(vPart, vResp.buffer);
            fs.writeFileSync(aPart, aResp.buffer);

            if (await this.isFfmpegAvailable()) {
              const finalName = `${baseName}.mp4`;
              const finalPath = path.join(videosDir, finalName);
              partFiles.add(finalPath);
              emitStage('ffmpeg', total > 0 ? ((completed + 0.9) / total) * 90 : 85, `A fundir vídeo e áudio (${finalName})...`);
              await this.runFfmpeg(
                ['-y', '-i', vPart, '-i', aPart, '-c:v', 'copy', '-c:a', 'aac', '-shortest', finalPath],
                signal,
                (msg) => emitStage('ffmpeg', total > 0 ? ((completed + 0.92) / total) * 90 : 88, msg)
              );
              partFiles.delete(finalPath);
              cleanupParts();
              savedVideos.push(finalName);
            } else {
              const fallbackVideo = `${baseName}${rawExt}`;
              const fallbackAudio = `${baseName}_audio.m4a`;
              fs.renameSync(vPart, path.join(videosDir, fallbackVideo));
              fs.renameSync(aPart, path.join(videosDir, fallbackAudio));
              partFiles.delete(vPart);
              partFiles.delete(aPart);
              savedVideos.push(fallbackVideo);
            }
          } else if (vResp.ok) {
            ensureVideosDir();
            const fileName = `${baseName}${rawExt}`;
            fs.writeFileSync(path.join(videosDir, fileName), vResp.buffer);
            savedVideos.push(fileName);
          }
        } else {
          const resp = await this.fetchToBufferWithProgress(vid.url, headers, signal, (bytes, totalBytes) => {
            const itemFrac = totalBytes ? Math.min(0.9, bytes / totalBytes) : 0.5;
            const pct = total > 0 ? ((completed + itemFrac) / total) * 90 : 50;
            emitStage(
              'downloading',
              pct,
              `A descarregar vídeo ${i + 1}/${payload.videos.length}...`,
              bytes,
              totalBytes
            );
          });
          if (signal.aborted) throw new MediaCaptureCanceledError();

          if (resp.ok) {
            ensureVideosDir();
            const shouldRemux =
              (options?.remuxToMp4 || rawExt === '.ts' || rawExt === '.webm' || rawExt === '.mkv') &&
              (await this.isFfmpegAvailable());
            if (shouldRemux) {
              const rawPart = path.join(videosDir, `${baseName}.raw${rawExt}.part`);
              const finalName = `${baseName}.mp4`;
              const finalPath = path.join(videosDir, finalName);
              partFiles.add(rawPart);
              partFiles.add(finalPath);
              fs.writeFileSync(rawPart, resp.buffer);
              emitStage('ffmpeg', total > 0 ? ((completed + 0.9) / total) * 90 : 85, `A converter para MP4 (${finalName})...`);
              await this.runFfmpeg(
                ['-y', '-i', rawPart, '-c', 'copy', '-movflags', '+faststart', finalPath],
                signal,
                (msg) => emitStage('ffmpeg', total > 0 ? ((completed + 0.92) / total) * 90 : 88, msg)
              );
              partFiles.delete(finalPath);
              cleanupParts();
              savedVideos.push(finalName);
            } else {
              const fileName = `${baseName}${rawExt}`;
              fs.writeFileSync(path.join(videosDir, fileName), resp.buffer);
              savedVideos.push(fileName);
            }
          }
        }
        completed++;
        emitStage(
          'downloading',
          total > 0 ? (completed / total) * 90 : 90,
          `Descarregados ${completed}/${total} ficheiros`
        );
      }

      if (options?.extractAudio && savedVideos.length > 0) {
        if (signal.aborted) throw new MediaCaptureCanceledError();
        for (const vf of savedVideos) {
          emitStage('ffmpeg', 92, `A extrair áudio (${options.extractAudio.toUpperCase()}) de ${vf}...`);
          await this._extractAudioFromFile(path.join(videosDir, vf), options.extractAudio, signal, (msg) =>
            emitStage('ffmpeg', 94, msg)
          );
        }
      }

      if (signal.aborted) throw new MediaCaptureCanceledError();

      emitStage('saving', 96, 'A gravar metadados e registo no SQLite...');
      fs.mkdirSync(destDir, { recursive: true });
      fs.writeFileSync(
        path.join(destDir, 'info_post.txt'),
        `Autor: ${payload.author}\nData: ${payload.date}\nURL: ${payload.postUrl}\n\n${payload.text}\n`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(destDir, 'metadata.json'),
        JSON.stringify({ ...payload, savedImages, savedVideos }, null, 2),
        'utf8'
      );

      const record: MediaCaptureRecord = {
        id: `cap_${crypto.randomUUID().slice(0, 8)}`,
        sourceUrl: payload.postUrl,
        author: payload.author,
        destinationDir: destDir,
        imageCount: savedImages.length,
        videoCount: savedVideos.length,
        createdAt: new Date().toISOString(),
      };
      this.db.insertMediaCapture(record);
      emitStage('completed', 100, 'Captura concluída.');
      return record;
    } catch (err) {
      cleanupParts();
      if (signal.aborted || isMediaCanceledError(err)) {
        if (!destDirPreExisted && fs.existsSync(destDir)) {
          fs.rmSync(destDir, { recursive: true, force: true });
        }
        emitStage('canceled', total > 0 ? (completed / total) * 100 : 0, 'Captura cancelada pelo utilizador.');
        throw err instanceof MediaCaptureCanceledError ? err : new MediaCaptureCanceledError();
      }
      throw err;
    }
  }

  public async downloadDirectUrl(
    sourceUrl: string,
    onProgress?: (completed: number, total: number, detail?: MediaProgressEvent) => void,
    options?: MediaCaptureDownloadOptions
  ): Promise<MediaCaptureRecord> {
    const parsed = new URL(sourceUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Apenas URLs http:// ou https:// são suportadas.');
    }

    const controller = this.beginOperation();
    const reqSignal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);

    try {
      onProgress?.(0, 0, {
        stage: 'analyzing',
        percent: 5,
        completedItems: 0,
        totalItems: 0,
        message: `A analisar URL direta (${parsed.hostname})...`,
      });

      let resp: Response;
      try {
        resp = await fetch(parsed.toString(), {
          headers: {
            'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
          },
          signal: reqSignal,
        });
      } catch (err) {
        if (controller.signal.aborted || isMediaCanceledError(err)) {
          throw new MediaCaptureCanceledError();
        }
        throw err;
      }

      if (!resp.ok) {
        throw new Error(`Servidor respondeu com HTTP ${resp.status}.`);
      }

      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      const payload: ExtractedMediaPayload = {
        postUrl: parsed.toString(),
        author: parsed.hostname,
        date: new Date().toISOString(),
        text: `Extração direta de ${parsed.toString()}`,
        images: [],
        videos: [],
      };

      if (contentType.startsWith('image/')) {
        payload.images.push({ url: parsed.toString(), width: 0, height: 0 });
      } else if (contentType.startsWith('video/')) {
        payload.videos.push({ url: parsed.toString(), mimeType: contentType.split(';')[0]?.trim() });
      } else {
        let html: string;
        try {
          html = await resp.text();
        } catch (err) {
          if (controller.signal.aborted || isMediaCanceledError(err)) {
            throw new MediaCaptureCanceledError();
          }
          throw err;
        }
        if (controller.signal.aborted) {
          throw new MediaCaptureCanceledError();
        }
        for (const m of html.matchAll(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/gi)) {
          if (m[1]) payload.images.push({ url: new URL(m[1], parsed).toString(), width: 0, height: 0 });
        }
        for (const m of html.matchAll(/<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/gi)) {
          if (m[1]) payload.videos.push({ url: new URL(m[1], parsed).toString() });
        }
        for (const m of html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) {
          if (m[1] && !m[1].startsWith('data:') && payload.images.length < 12) {
            try {
              payload.images.push({ url: new URL(m[1], parsed).toString(), width: 0, height: 0 });
            } catch {
              // ignore bad URL
            }
          }
        }
      }

      if (payload.images.length === 0 && payload.videos.length === 0) {
        throw new Error('Nenhuma imagem ou vídeo público detetado diretamente nesta URL (use o Navegador Isolado se exigir sessão).');
      }

      return await this._downloadPublication(payload, '', onProgress, options, controller);
    } finally {
      this.activeAbort = null;
    }
  }

  public deleteCapture(id: string): void {
    this.db.deleteMediaCapture(id);
  }

  public clearCaptures(): void {
    this.db.clearMediaCaptures();
  }

  public exportForensicReportHtml(): string {
    const list = this.listCaptures(200);
    fs.mkdirSync(this.baseDownloadDir, { recursive: true });
    const filePath = path.join(this.baseDownloadDir, `relatorio_forense_${Date.now()}.html`);
    const html = `<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><title>Relatório CAPFACE — AStrians Nexus</title><style>body{font-family:system-ui,sans-serif;max-width:960px;margin:2rem auto;padding:0 1rem;background:#f7f7f5;color:#141413}table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #ddd}th,td{padding:8px;border-bottom:1px solid #eee;text-align:left;font-size:13px}</style></head><body><h1>Relatório de Capturas — Media Capture</h1><p>Gerado em ${escapeHtml(new Date().toLocaleString())} • ${list.length} registo(s)</p><table><tr><th>Data</th><th>Origem / Autor</th><th>Imagens</th><th>Vídeos</th><th>Diretório Local</th></tr>${list.map((c) => `<tr><td>${escapeHtml(new Date(c.createdAt).toLocaleString())}</td><td>${escapeHtml(c.author)} (${escapeHtml(c.sourceUrl)})</td><td>${c.imageCount}</td><td>${c.videoCount}</td><td>${escapeHtml(c.destinationDir)}</td></tr>`).join('')}</table></body></html>`;
    fs.writeFileSync(filePath, html, 'utf8');
    return filePath;
  }
}
