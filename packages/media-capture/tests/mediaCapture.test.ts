import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MediaProgressEvent } from '@nexus/contracts';
import { NexusDatabase } from '@nexus/database';
import {
  MediaCaptureCanceledError,
  MediaCaptureService,
  getBestUrlFromSrcset,
  getImageDimensions,
  isMediaCanceledError,
  sanitizeFolderName,
} from '@nexus/media-capture';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-media-test-'));
  tempDirs.push(dir);
  return dir;
}

function createFakeFfmpegScript(dir: string, options?: { sleepMs?: number; ignoreSigterm?: boolean }): string {
  const scriptPath = path.join(dir, 'fake-ffmpeg.mjs');
  const sleepMs = options?.sleepMs ?? 0;
  const ignoreSigterm = options?.ignoreSigterm ?? false;
  const code = `
import fs from 'node:fs';
if (${ignoreSigterm ? 'true' : 'false'}) {
  process.on('SIGTERM', () => {});
}
const args = process.argv.slice(2);
if (args.includes('-version')) {
  console.log('ffmpeg version 6.1-fake');
  process.exit(0);
}
const outPath = args[args.length - 1];
const inputs = [];
for (let i = 0; i < args.length - 1; i++) {
  if (args[i] === '-i' && args[i + 1]) inputs.push(args[i + 1]);
}
if (inputs.length === 0) {
  console.error('Missing -i input');
  process.exit(2);
}
for (const inp of inputs) {
  if (!fs.existsSync(inp)) {
    console.error('Input not found: ' + inp);
    process.exit(3);
  }
}
const delay = ${sleepMs};
if (delay > 0) {
  fs.writeFileSync(outPath, Buffer.from('PARTIAL'));
  process.stderr.write('frame=   10 time=00:00:01.20 bitrate= 500kbits/s\\n');
  setTimeout(() => {
    fs.writeFileSync(outPath, Buffer.from('FAKE_FFMPEG_OUT:' + inputs.length));
    process.exit(0);
  }, delay);
} else {
  process.stderr.write('frame=   25 time=00:00:02.50 bitrate= 500kbits/s\\n');
  fs.writeFileSync(outPath, Buffer.from('FAKE_FFMPEG_OUT:' + inputs.length));
  process.exit(0);
}
`;
  fs.writeFileSync(scriptPath, code, 'utf8');
  return scriptPath;
}

function makePngBuffer(width = 800, height = 600): Buffer {
  const png = Buffer.alloc(24, 0);
  png[0] = 0x89;
  png[1] = 0x50;
  png[2] = 0x4e;
  png[3] = 0x47;
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  return png;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('@nexus/media-capture', () => {
  it('extracts highest resolution URL from srcset and sanitizes folder names', () => {
    const best = getBestUrlFromSrcset(
      'https://cdn.example/small.jpg 480w, https://cdn.example/full.jpg 2048w, https://cdn.example/mid.jpg 1080w'
    );
    expect(best).toBe('https://cdn.example/full.jpg');
    expect(sanitizeFolderName('Autor/Inválido:*?')).toBe('Autor_Inválido___');
  });

  it('parses PNG and GIF dimensions directly from binary buffers', () => {
    const png = Buffer.alloc(24, 0);
    png[0] = 0x89;
    png[1] = 0x50;
    png[2] = 0x4e;
    png[3] = 0x47;
    png.writeUInt32BE(1920, 16);
    png.writeUInt32BE(1080, 20);
    expect(getImageDimensions(png)).toEqual({ width: 1920, height: 1080, type: 'png' });

    const gif = Buffer.alloc(24, 0);
    gif[0] = 0x47;
    gif[1] = 0x49;
    gif[2] = 0x46;
    gif.writeUInt16LE(640, 6);
    gif.writeUInt16LE(480, 8);
    expect(getImageDimensions(gif)).toEqual({ width: 640, height: 480, type: 'gif' });
  });

  it('downloads publication from local HTTP server and persists metadata in SQLite', async () => {
    const dir = makeTempDir();
    const png = Buffer.alloc(24, 0);
    png[0] = 0x89;
    png[1] = 0x50;
    png[2] = 0x4e;
    png[3] = 0x47;
    png.writeUInt32BE(800, 16);
    png.writeUInt32BE(600, 20);

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(png);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    const db = new NexusDatabase(path.join(dir, 'db'));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const service = new MediaCaptureService(path.join(dir, 'downloads'), db);

      const record = await service.downloadPublication({
        postUrl: 'https://example.com/post/1',
        author: 'Autor Teste',
        date: '02/12/2026',
        text: 'Legenda de teste',
        images: [{ url: `http://127.0.0.1:${port}/img.png`, width: 800, height: 600 }],
        videos: [],
      });

      expect(record.imageCount).toBe(1);
      expect(fs.existsSync(path.join(record.destinationDir, 'imagens', 'foto_01_800x600.png'))).toBe(true);
      expect(fs.existsSync(path.join(record.destinationDir, 'metadata.json'))).toBe(true);
      expect(service.listCaptures()).toHaveLength(1);
    } finally {
      db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('aborts mid-publication cleanly, rolls back folders/DB, and resets activeAbort for next capture', async () => {
    const dir = makeTempDir();
    const downloadsDir = path.join(dir, 'downloads');
    const png = makePngBuffer(640, 480);

    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    const server = http.createServer((req, res) => {
      if (req.url === '/img1.png') {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': String(png.length) });
        res.end(png);
        return;
      }
      if (req.url === '/img2.png') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        stallTimer = setTimeout(() => {
          if (!res.writableEnded) res.end(png);
        }, 5000);
        req.on('close', () => {
          if (stallTimer) clearTimeout(stallTimer);
        });
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    const db = new NexusDatabase(path.join(dir, 'db'));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const service = new MediaCaptureService(downloadsDir, db);

      let canceledCalled = false;
      const promise = service.downloadPublication(
        {
          postUrl: 'https://example.com/post/abort',
          author: 'Autor Abortado',
          date: '04/12/2026',
          text: 'Teste abort',
          images: [
            { url: `http://127.0.0.1:${port}/img1.png`, width: 640, height: 480 },
            { url: `http://127.0.0.1:${port}/img2.png`, width: 640, height: 480 },
          ],
          videos: [],
        },
        '',
        (done) => {
          if (done === 1 && !canceledCalled) {
            canceledCalled = true;
            expect(service.cancelActiveDownload()).toBe(true);
          }
        }
      );

      let caught: unknown = null;
      try {
        await promise;
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(MediaCaptureCanceledError);
      expect(isMediaCanceledError(caught)).toBe(true);
      expect(service.listCaptures()).toHaveLength(0);
      expect(fs.readdirSync(downloadsDir)).toEqual([]);
      expect(service.cancelActiveDownload()).toBe(false);

      // Subsequent download must succeed without stale activeAbort lock
      const okRec = await service.downloadPublication({
        postUrl: 'https://example.com/post/after',
        author: 'Autor Seguinte',
        date: '04/12/2026',
        text: 'OK',
        images: [{ url: `http://127.0.0.1:${port}/img1.png`, width: 640, height: 480 }],
        videos: [],
      });
      expect(okRec.imageCount).toBe(1);
      expect(service.listCaptures()).toHaveLength(1);
    } finally {
      if (stallTimer) clearTimeout(stallTimer);
      db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('aborts on 0 saved files without leaving empty folders, info_post.txt, or DB rows', async () => {
    const dir = makeTempDir();
    const downloadsDir = path.join(dir, 'downloads');
    let stallTimer: ReturnType<typeof setTimeout> | null = null;

    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      stallTimer = setTimeout(() => {
        if (!res.writableEnded) res.end(makePngBuffer());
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
      const service = new MediaCaptureService(downloadsDir, db);

      const pending = service.downloadPublication({
        postUrl: 'https://example.com/post/0',
        author: 'Zero Files',
        date: '04/12/2026',
        text: 'Teste 0',
        images: [{ url: `http://127.0.0.1:${port}/slow.png`, width: 10, height: 10 }],
        videos: [],
      });

      setTimeout(() => {
        expect(service.cancelActiveDownload()).toBe(true);
      }, 60);

      await expect(pending).rejects.toThrow(MediaCaptureCanceledError);
      expect(service.listCaptures()).toHaveLength(0);
      expect(fs.readdirSync(downloadsDir)).toEqual([]);
    } finally {
      if (stallTimer) clearTimeout(stallTimer);
      db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('aborts downloadDirectUrl mid-analysis before timeout and leaves zero DB rows', async () => {
    const dir = makeTempDir();
    const downloadsDir = path.join(dir, 'downloads');
    let hangTimer: ReturnType<typeof setTimeout> | null = null;

    const server = http.createServer((req, res) => {
      hangTimer = setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end('<html></html>');
        }
      }, 10_000);
      req.on('close', () => {
        if (hangTimer) clearTimeout(hangTimer);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    const db = new NexusDatabase(path.join(dir, 'db'));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const service = new MediaCaptureService(downloadsDir, db);

      const startedAt = Date.now();
      const pending = service.downloadDirectUrl(`http://127.0.0.1:${port}/post`);
      setTimeout(() => {
        expect(service.cancelActiveDownload()).toBe(true);
      }, 60);

      await expect(pending).rejects.toThrow(MediaCaptureCanceledError);
      expect(Date.now() - startedAt).toBeLessThan(3000);
      expect(service.listCaptures()).toHaveLength(0);
      expect(service.cancelActiveDownload()).toBe(false);
    } finally {
      if (hangTimer) clearTimeout(hangTimer);
      db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('emits monotonic streaming byte progress events using Content-Length', async () => {
    const dir = makeTempDir();
    const chunk = Buffer.alloc(16 * 1024, 0x41);
    const totalBytes = chunk.length * 4;

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': String(totalBytes) });
      let sent = 0;
      const sendNext = () => {
        if (sent >= 4) {
          res.end();
          return;
        }
        res.write(chunk);
        sent++;
        setTimeout(sendNext, 140);
      };
      sendNext();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    const db = new NexusDatabase(path.join(dir, 'db'));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const service = new MediaCaptureService(path.join(dir, 'downloads'), db);
      const events: MediaProgressEvent[] = [];

      const record = await service.downloadPublication(
        {
          postUrl: 'https://example.com/stream',
          author: 'Streamer',
          date: '04/12/2026',
          text: 'Streaming test',
          images: [],
          videos: [{ url: `http://127.0.0.1:${port}/video.mp4` }],
        },
        '',
        (_done, _total, detail) => {
          if (detail) events.push(detail);
        }
      );

      expect(record.videoCount).toBe(1);
      const dlEvents = events.filter((e) => e.stage === 'downloading');
      expect(dlEvents.length).toBeGreaterThanOrEqual(2);
      expect(dlEvents.some((e) => (e.bytesDownloaded ?? 0) > 0 && e.percent > 0 && e.percent < 100)).toBe(true);
      for (let i = 1; i < dlEvents.length; i++) {
        expect(dlEvents[i]!.percent).toBeGreaterThanOrEqual(dlEvents[i - 1]!.percent);
      }
      expect(events[events.length - 1]?.stage).toBe('completed');
      expect(events[events.length - 1]?.percent).toBe(100);
    } finally {
      db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('merges paired video+audio streams via fake ffmpeg and removes .part temp files', async () => {
    const dir = makeTempDir();
    const fakeFfmpeg = createFakeFfmpegScript(dir);
    const server = http.createServer((req, res) => {
      if (req.url === '/v.mp4') {
        res.writeHead(200, { 'Content-Type': 'video/mp4' });
        res.end(Buffer.from('VIDEO_DATA'));
        return;
      }
      if (req.url === '/a.m4a') {
        res.writeHead(200, { 'Content-Type': 'audio/mp4' });
        res.end(Buffer.from('AUDIO_DATA'));
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    const db = new NexusDatabase(path.join(dir, 'db'));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const service = new MediaCaptureService(path.join(dir, 'downloads'), db, {
        ffmpegCommand: process.execPath,
        ffmpegPrefixArgs: [fakeFfmpeg],
      });

      expect(await service.isFfmpegAvailable()).toBe(true);
      const record = await service.downloadPublication({
        postUrl: 'https://example.com/paired',
        author: 'Paired Author',
        date: '04/12/2026',
        text: 'Video+Audio',
        images: [],
        videos: [
          {
            url: `http://127.0.0.1:${port}/v.mp4`,
            audioUrl: `http://127.0.0.1:${port}/a.m4a`,
          },
        ],
      });

      expect(record.videoCount).toBe(1);
      const videosDir = path.join(record.destinationDir, 'videos');
      const files = fs.readdirSync(videosDir);
      expect(files).toContain('video_01.mp4');
      expect(files.some((f) => f.endsWith('.part'))).toBe(false);
      expect(fs.readFileSync(path.join(videosDir, 'video_01.mp4'), 'utf8')).toBe('FAKE_FFMPEG_OUT:2');
    } finally {
      db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('extracts audio with ffmpeg, supports mergeVideoAndAudio, and kills active ffmpeg child on cancel', async () => {
    const dir = makeTempDir();
    const fastFfmpeg = createFakeFfmpegScript(dir);
    const db = new NexusDatabase(path.join(dir, 'db'));

    try {
      const captureDir = path.join(dir, 'cap');
      const videosDir = path.join(captureDir, 'videos');
      fs.mkdirSync(videosDir, { recursive: true });
      const videoFile = path.join(videosDir, 'video_01.mp4');
      const audioFile = path.join(captureDir, 'track.m4a');
      fs.writeFileSync(videoFile, Buffer.from('RAW_VIDEO'));
      fs.writeFileSync(audioFile, Buffer.from('RAW_AUDIO'));

      const fastService = new MediaCaptureService(path.join(dir, 'downloads'), db, {
        ffmpegCommand: process.execPath,
        ffmpegPrefixArgs: [fastFfmpeg],
      });

      const extracted = await fastService.extractAudio(captureDir, { format: 'mp3' });
      expect(extracted.format).toBe('mp3');
      expect(extracted.outputPath).toBe(path.join(videosDir, 'video_01.mp3'));
      expect(fs.existsSync(extracted.outputPath)).toBe(true);
      expect(extracted.sizeBytes).toBeGreaterThan(0);

      const merged = await fastService.mergeVideoAndAudio(videoFile, audioFile);
      expect(merged.outputPath).toBe(path.join(videosDir, 'video_01_merged.mp4'));
      expect(fs.existsSync(merged.outputPath)).toBe(true);

      // Slow ffmpeg process canceled mid-run
      const slowDir = makeTempDir();
      const slowFfmpeg = createFakeFfmpegScript(slowDir, { sleepMs: 4000 });
      const slowService = new MediaCaptureService(path.join(dir, 'downloads'), db, {
        ffmpegCommand: process.execPath,
        ffmpegPrefixArgs: [slowFfmpeg],
      });

      const pending = slowService.extractAudio(videoFile, { format: 'wav' });
      setTimeout(() => {
        expect(slowService.cancelActiveDownload()).toBe(true);
      }, 150);

      await expect(pending).rejects.toThrow(MediaCaptureCanceledError);
      expect(fs.existsSync(path.join(videosDir, 'video_01.wav'))).toBe(false);
      expect(slowService.cancelActiveDownload()).toBe(false);
    } finally {
      db.close();
    }
  });

  it('downloadDirectUrl extracts og:video and runs extractAudio option via ffmpeg', async () => {
    const dir = makeTempDir();
    const fakeFfmpeg = createFakeFfmpegScript(dir);
    const server = http.createServer((req, res) => {
      if (req.url === '/page') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><head><meta property="og:video" content="/clip.mp4"></head><body></body></html>');
        return;
      }
      if (req.url === '/clip.mp4') {
        res.writeHead(200, { 'Content-Type': 'video/mp4' });
        res.end(Buffer.from('CLIP_MP4_BYTES'));
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    const db = new NexusDatabase(path.join(dir, 'db'));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const service = new MediaCaptureService(path.join(dir, 'downloads'), db, {
        ffmpegCommand: process.execPath,
        ffmpegPrefixArgs: [fakeFfmpeg],
      });

      const rec = await service.downloadDirectUrl(`http://127.0.0.1:${port}/page`, undefined, {
        extractAudio: 'm4a',
      });
      expect(rec.videoCount).toBe(1);
      expect(fs.existsSync(path.join(rec.destinationDir, 'videos', 'video_01.mp4'))).toBe(true);
      expect(fs.existsSync(path.join(rec.destinationDir, 'videos', 'video_01.m4a'))).toBe(true);
      expect(service.listCaptures()).toHaveLength(1);
    } finally {
      db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('escalates to SIGKILL fallback when ffmpeg child ignores SIGTERM during cancelActiveDownload()', async () => {
    const dir = makeTempDir();
    const stubbornFfmpeg = createFakeFfmpegScript(dir, { sleepMs: 15_000, ignoreSigterm: true });
    const db = new NexusDatabase(path.join(dir, 'db'));

    try {
      const captureDir = path.join(dir, 'cap-stubborn');
      fs.mkdirSync(captureDir, { recursive: true });
      const videoFile = path.join(captureDir, 'clip.mp4');
      const expectedOut = path.join(captureDir, 'clip.mp3');
      fs.writeFileSync(videoFile, Buffer.from('RAW_VIDEO'));

      const service = new MediaCaptureService(path.join(dir, 'downloads'), db, {
        ffmpegCommand: process.execPath,
        ffmpegPrefixArgs: [stubbornFfmpeg],
      });

      const startedAt = Date.now();
      const pending = service.extractAudio(videoFile, { format: 'mp3' });

      // Wait until the child process has registered its SIGTERM trap and created partial output
      for (let i = 0; i < 60 && !fs.existsSync(expectedOut); i++) {
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(fs.existsSync(expectedOut)).toBe(true);

      expect(service.cancelActiveDownload()).toBe(true);
      await expect(pending).rejects.toThrow(MediaCaptureCanceledError);
      const elapsed = Date.now() - startedAt;
      // Windows libuv terminates child processes immediately via TerminateProcess on kill('SIGTERM'),
      // while POSIX systems trap SIGTERM and require the 1500ms SIGKILL escalation fallback.
      if (process.platform !== 'win32') {
        expect(elapsed).toBeGreaterThanOrEqual(1300);
      }
      expect(elapsed).toBeLessThan(5000);
      expect(fs.existsSync(expectedOut)).toBe(false);
      expect(service.cancelActiveDownload()).toBe(false);
    } finally {
      db.close();
    }
  });

  it('preserves earlier completed capture directory when canceling a same-second capture for the same author', async () => {
    const dir = makeTempDir();
    const downloadsDir = path.join(dir, 'downloads');
    const png = makePngBuffer(640, 480);

    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    const server = http.createServer((req, res) => {
      if (req.url === '/fast.png') {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': String(png.length) });
        res.end(png);
        return;
      }
      if (req.url === '/slow.png') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        stallTimer = setTimeout(() => {
          if (!res.writableEnded) res.end(png);
        }, 5000);
        req.on('close', () => {
          if (stallTimer) clearTimeout(stallTimer);
        });
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    const db = new NexusDatabase(path.join(dir, 'db'));
    const isoSpy = vi.spyOn(Date.prototype, 'toISOString').mockReturnValue('2026-12-04T12:00:00.123Z');
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const service = new MediaCaptureService(downloadsDir, db);

      const rec1 = await service.downloadPublication({
        postUrl: 'https://example.com/post/first',
        author: 'SameSecondAuthor',
        date: '04/12/2026',
        text: 'Primeira captura',
        images: [{ url: `http://127.0.0.1:${port}/fast.png`, width: 640, height: 480 }],
        videos: [],
      });
      expect(fs.existsSync(path.join(rec1.destinationDir, 'imagens', 'foto_01_640x480.png'))).toBe(true);

      const pending2 = service.downloadPublication({
        postUrl: 'https://example.com/post/second',
        author: 'SameSecondAuthor',
        date: '04/12/2026',
        text: 'Segunda captura cancelada',
        images: [{ url: `http://127.0.0.1:${port}/slow.png`, width: 640, height: 480 }],
        videos: [],
      });

      setTimeout(() => {
        expect(service.cancelActiveDownload()).toBe(true);
      }, 60);

      await expect(pending2).rejects.toThrow(MediaCaptureCanceledError);
      expect(fs.existsSync(rec1.destinationDir)).toBe(true);
      expect(fs.existsSync(path.join(rec1.destinationDir, 'imagens', 'foto_01_640x480.png'))).toBe(true);
      expect(service.listCaptures()).toHaveLength(1);
      expect(fs.readdirSync(downloadsDir)).toEqual([path.basename(rec1.destinationDir)]);
    } finally {
      isoSpy.mockRestore();
      if (stallTimer) clearTimeout(stallTimer);
      db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
