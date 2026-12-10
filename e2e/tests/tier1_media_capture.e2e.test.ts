import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  AuditLogEntry,
  MediaCaptureRecord,
  MediaExtractAudioResult,
  MediaMergeStreamsResult,
  TaskRecord,
} from '@nexus/contracts';
import { MediaCaptureService } from '@nexus/media-capture';
import { createFakeCliBin, type FakeCliHandle } from '../helpers/fakeCli.js';
import { installSelectiveFetchStub, type FetchStubHandle } from '../helpers/fetchStub.js';
import { requireIpcHandler, requireMediaM1 } from '../helpers/futureContracts.js';
import { createNexusHarness, type NexusHarness } from '../helpers/harness.js';
import { startMockHttpServers, type MockHttpServersHandle } from '../helpers/httpServers.js';

describe('Tier 1 — Media Capture (F1: cancel, F2: progress/TaskManager, F3: ffmpeg)', () => {
  let servers: MockHttpServersHandle;
  let fetchStub: FetchStubHandle;
  let fakeCli: FakeCliHandle;
  let cliTempDir: string;
  let harness: NexusHarness;

  beforeEach(async () => {
    servers = undefined as unknown as MockHttpServersHandle;
    fetchStub = undefined as unknown as FetchStubHandle;
    fakeCli = undefined as unknown as FakeCliHandle;
    cliTempDir = '';
    harness = undefined as unknown as NexusHarness;

    servers = await startMockHttpServers();
    fetchStub = installSelectiveFetchStub({ servers });
    cliTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-e2e-cli-media-'));
    fakeCli = createFakeCliBin(cliTempDir);
    harness = await createNexusHarness({
      mediaCaptureOptions: {
        ffmpegCommand: process.execPath,
        ffmpegPrefixArgs: [path.join(fakeCli.binDir, 'ffmpeg')],
      },
    });
  });

  afterEach(async () => {
    try {
      await harness?.dispose();
    } finally {
      try {
        fakeCli?.restore();
        if (cliTempDir) {
          fs.rmSync(cliTempDir, { recursive: true, force: true });
        }
      } finally {
        try {
          fetchStub?.restore();
        } finally {
          await servers?.close();
        }
      }
    }
  });

  it('01. [F3] media:ffmpeg-status detects available fake ffmpeg on PATH and returns false when absent', async () => {
    fakeCli.install({ ffmpeg: { mode: 'success' } });
    const available = await harness.invoke<boolean>('media:ffmpeg-status');
    expect(available).toBe(true);
    const invocations = fakeCli.readInvocations('ffmpeg');
    expect(invocations.some((args) => args.includes('-version'))).toBe(true);

    fakeCli.install({ ffmpeg: { mode: 'fail' } });
    // Even if version prints 0, test missing binary via custom service without ffmpeg on PATH
    const emptyBinDir = path.join(cliTempDir, 'empty-path');
    fs.mkdirSync(emptyBinDir, { recursive: true });
    const missingService = new MediaCaptureService(path.join(cliTempDir, 'missing-media'), harness.db, {
      ffmpegCommand: path.join(emptyBinDir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
    });
    expect(await missingService.isFfmpegAvailable()).toBe(false);
  });

  it('02. [F2] media:download-payload saves PNG/GIF with binary dimensions, metadata.json, info_post.txt, DB row, and audit log', async () => {
    const record = await harness.invoke<MediaCaptureRecord>('media:download-payload', {
      postUrl: `${servers.mediaBaseUrl}/post/1`,
      author: 'Fotógrafo Teste',
      date: '04/12/2026',
      text: 'Descrição da publicação de teste',
      images: [
        { url: `${servers.mediaBaseUrl}/img/photo.png`, width: 0, height: 0 },
        { url: `${servers.mediaBaseUrl}/img/anim.gif`, width: 0, height: 0 },
      ],
      videos: [],
    });

    expect(record.imageCount).toBe(2);
    expect(record.videoCount).toBe(0);
    expect(fs.existsSync(path.join(record.destinationDir, 'imagens', 'foto_01_1920x1080.png'))).toBe(true);
    expect(fs.existsSync(path.join(record.destinationDir, 'imagens', 'foto_02_640x480.gif'))).toBe(true);
    expect(fs.existsSync(path.join(record.destinationDir, 'metadata.json'))).toBe(true);
    expect(fs.existsSync(path.join(record.destinationDir, 'info_post.txt'))).toBe(true);

    const list = await harness.invoke<MediaCaptureRecord[]>('media:list');
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe(record.id);

    const audits = await harness.invoke<AuditLogEntry[]>('core:audit-logs', 20);
    expect(audits.some((a) => a.moduleId === 'media-capture' && a.action.includes('Captura concluída'))).toBe(true);
  });

  it('03. [F2] media:download-payload runs inside TaskManager emitting monotonic task:updated progress events', async () => {
    const record = await harness.invoke<MediaCaptureRecord>('media:download-payload', {
      postUrl: `${servers.mediaBaseUrl}/post/2`,
      author: 'Progresso Teste',
      date: '04/12/2026',
      text: 'Teste progresso',
      images: [
        { url: `${servers.mediaBaseUrl}/img/photo.png`, width: 1920, height: 1080 },
        { url: `${servers.mediaBaseUrl}/img/photo.jpg`, width: 1280, height: 720 },
      ],
      videos: [],
    });

    expect(record.imageCount).toBe(2);
    const taskEvents = harness.events
      .filter((e) => e.channel === 'task:updated')
      .map((e) => e.payload as TaskRecord)
      .filter((t) => t.moduleId === 'media-capture');

    expect(taskEvents.length).toBeGreaterThanOrEqual(3);
    const progresses = taskEvents.map((t) => t.progress);
    for (let i = 1; i < progresses.length; i++) {
      expect(progresses[i]!).toBeGreaterThanOrEqual(progresses[i - 1]!);
    }
    const finalEvent = taskEvents[taskEvents.length - 1]!;
    expect(finalEvent.status).toBe('completed');
    expect(finalEvent.progress).toBe(100);

    const storedTasks = await harness.invoke<TaskRecord[]>('core:tasks');
    expect(storedTasks.some((t) => t.moduleId === 'media-capture' && t.status === 'completed')).toBe(true);
  });

  it('04. [F2] media:download-url extracts og:image & og:video, resolves relative URLs, and runs via TaskManager', async () => {
    const record = await harness.invoke<MediaCaptureRecord>('media:download-url', `${servers.mediaBaseUrl}/page/og`);

    expect(record.imageCount).toBe(1);
    expect(record.videoCount).toBe(1);
    expect(fs.existsSync(path.join(record.destinationDir, 'imagens', 'foto_01_1920x1080.png'))).toBe(true);
    expect(fs.existsSync(path.join(record.destinationDir, 'videos', 'video_01.mp4'))).toBe(true);

    const list = await harness.invoke<MediaCaptureRecord[]>('media:list');
    expect(list).toHaveLength(1);

    const tasks = await harness.invoke<TaskRecord[]>('core:tasks');
    expect(tasks.some((t) => t.moduleId === 'media-capture' && t.status === 'completed')).toBe(true);
  });

  it('05. [F2] media:download-url downloads direct JPEG and parses HTML <img> tags while skipping data: URIs', async () => {
    const jpgRecord = await harness.invoke<MediaCaptureRecord>(
      'media:download-url',
      `${servers.mediaBaseUrl}/img/photo.jpg`
    );
    expect(jpgRecord.imageCount).toBe(1);
    expect(fs.existsSync(path.join(jpgRecord.destinationDir, 'imagens', 'foto_01_1280x720.jpg'))).toBe(true);

    const htmlRecord = await harness.invoke<MediaCaptureRecord>(
      'media:download-url',
      `${servers.mediaBaseUrl}/page/imgs`
    );
    expect(htmlRecord.imageCount).toBe(1);
    expect(fs.existsSync(path.join(htmlRecord.destinationDir, 'imagens', 'foto_01_640x480.gif'))).toBe(true);
  });

  it('06. [F2] media:open-browser & media:capture-page extract mocked viewer payload with partition cookies via TaskManager', async () => {
    harness.electronMock.setPartitionCookies('persist:nexus_media_capture', [
      { name: 'c_user', value: 'e2e_user_42' },
      { name: 'xs', value: 'e2e_session_token' },
    ]);
    harness.electronMock.setExecuteJsHandler(async () => ({
      ok: true,
      payload: {
        postUrl: 'https://www.facebook.com/e2e/posts/999',
        author: 'Viewer_Page_Author',
        date: '04/12/2026',
        text: 'Extraído do navegador isolado',
        images: [{ url: `${servers.mediaBaseUrl}/img/photo.png`, width: 1920, height: 1080 }],
        videos: [],
      },
    }));

    const opened = await harness.invoke<{ opened: boolean }>('media:open-browser', 'https://www.facebook.com/e2e');
    expect(opened.opened).toBe(true);

    const res = await harness.invoke<{ ok: boolean; record?: MediaCaptureRecord }>('media:capture-page');
    expect(res.ok).toBe(true);
    expect(res.record?.imageCount).toBe(1);

    const imgReq = servers.requests.find((r) => r.path === '/img/photo.png');
    expect(imgReq?.headers.cookie).toContain('c_user=e2e_user_42');
    expect(imgReq?.headers.cookie).toContain('xs=e2e_session_token');

    const tasks = await harness.invoke<TaskRecord[]>('core:tasks');
    expect(tasks.some((t) => t.moduleId === 'media-capture' && t.status === 'completed')).toBe(true);
  });

  it('07. [F2] media:export-report escapes HTML XSS payloads, media:open-folder calls shell.openPath, and delete/clear persist', async () => {
    const rec1 = await harness.invoke<MediaCaptureRecord>('media:download-payload', {
      postUrl: `${servers.mediaBaseUrl}/post/xss`,
      author: '<script>alert(1)</script>',
      date: '04/12/2026',
      text: 'XSS test',
      images: [{ url: `${servers.mediaBaseUrl}/img/photo.png`, width: 1920, height: 1080 }],
      videos: [],
    });

    const reportPath = await harness.invoke<string>('media:export-report');
    expect(fs.existsSync(reportPath)).toBe(true);
    const html = fs.readFileSync(reportPath, 'utf8');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

    const openedOk = await harness.invoke<boolean>('media:open-folder', rec1.destinationDir);
    expect(openedOk).toBe(true);
    expect(harness.electronMock.state.openedPaths).toContain(rec1.destinationDir);

    await harness.invoke('media:delete', rec1.id);
    expect(await harness.invoke<MediaCaptureRecord[]>('media:list')).toHaveLength(0);

    await harness.invoke('media:download-payload', {
      postUrl: `${servers.mediaBaseUrl}/post/clear`,
      author: 'ClearAuthor',
      date: '04/12/2026',
      text: 'Clear test',
      images: [{ url: `${servers.mediaBaseUrl}/img/anim.gif`, width: 640, height: 480 }],
      videos: [],
    });
    expect(await harness.invoke<MediaCaptureRecord[]>('media:list')).toHaveLength(1);
    await harness.invoke('media:clear');
    expect(await harness.invoke<MediaCaptureRecord[]>('media:list')).toHaveLength(0);
  });

  it('08. [F1] media:cancel IPC is registered and returns { canceled: false } cleanly when idle', async () => {
    requireIpcHandler(harness.hasHandler, 'media:cancel', 'M1');
    requireMediaM1(harness.mediaCapture);

    const res = await harness.invoke<{ canceled: boolean }>('media:cancel');
    expect(res).toEqual({ canceled: false });
    expect(await harness.invoke<MediaCaptureRecord[]>('media:list')).toHaveLength(0);
  });

  it('09. [F1] media:cancel aborts an in-flight slow media:download-payload stream, removes partial dir, and marks task canceled', async () => {
    requireIpcHandler(harness.hasHandler, 'media:cancel', 'M1');

    const dlPromise = harness.invoke<MediaCaptureRecord>('media:download-payload', {
      postUrl: `${servers.mediaBaseUrl}/post/slow`,
      author: 'SlowAbortAuthor',
      date: '04/12/2026',
      text: 'Slow video',
      images: [],
      videos: [{ url: `${servers.mediaBaseUrl}/slow/stream.mp4` }],
    });

    await servers.waitForRequest('/slow/stream.mp4', 5000);
    await new Promise((r) => setTimeout(r, 60));

    const cancelRes = await harness.invoke<{ canceled: boolean }>('media:cancel');
    expect(cancelRes.canceled).toBe(true);

    await expect(dlPromise).rejects.toThrow(/cancel/i);
    await new Promise((r) => setTimeout(r, 50));

    expect(servers.abortedMediaStreams).toBeGreaterThanOrEqual(1);
    expect(await harness.invoke<MediaCaptureRecord[]>('media:list')).toHaveLength(0);

    const captureRoot = path.join(harness.downloadsDir, 'Nexus_Media_Captures');
    const leftoverDirs = fs.readdirSync(captureRoot).filter((d) => d.includes('SlowAbortAuthor'));
    expect(leftoverDirs).toHaveLength(0);

    const tasks = await harness.invoke<TaskRecord[]>('core:tasks');
    expect(tasks.some((t) => t.moduleId === 'media-capture' && t.status === 'canceled')).toBe(true);
  });

  it('10. [F1] media:cancel aborts slow media:download-url and resets activeAbort so the next capture succeeds', async () => {
    requireIpcHandler(harness.hasHandler, 'media:cancel', 'M1');

    const slowPromise = harness.invoke<MediaCaptureRecord>(
      'media:download-url',
      `${servers.mediaBaseUrl}/slow/image.png`
    );

    await servers.waitForRequest('/slow/image.png', 5000);
    await new Promise((r) => setTimeout(r, 60));

    const cancelRes = await harness.invoke<{ canceled: boolean }>('media:cancel');
    expect(cancelRes.canceled).toBe(true);
    await expect(slowPromise).rejects.toThrow(/cancel/i);

    const nextRecord = await harness.invoke<MediaCaptureRecord>(
      'media:download-url',
      `${servers.mediaBaseUrl}/img/photo.png`
    );
    expect(nextRecord.imageCount).toBe(1);
    expect(await harness.invoke<MediaCaptureRecord[]>('media:list')).toHaveLength(1);
  });

  it('11. [F1] media:cancel aborts an active media:capture-page transfer and returns { ok: false, canceled: true }', async () => {
    requireIpcHandler(harness.hasHandler, 'media:cancel', 'M1');

    harness.electronMock.setExecuteJsHandler(async () => ({
      ok: true,
      payload: {
        postUrl: 'https://www.facebook.com/e2e/posts/slow-page',
        author: 'SlowPageAuthor',
        date: '04/12/2026',
        text: 'Slow page capture',
        images: [],
        videos: [{ url: `${servers.mediaBaseUrl}/slow/stream.mp4` }],
      },
    }));

    await harness.invoke('media:open-browser', 'https://www.facebook.com/e2e/slow');
    const capPromise = harness.invoke<{ ok: boolean; canceled?: boolean; error?: string }>('media:capture-page');

    await servers.waitForRequest('/slow/stream.mp4', 5000);
    await new Promise((r) => setTimeout(r, 60));

    const cancelRes = await harness.invoke<{ canceled: boolean }>('media:cancel');
    expect(cancelRes.canceled).toBe(true);

    const result = await capPromise;
    expect(result.ok).toBe(false);
    expect(result.canceled).toBe(true);
    expect(await harness.invoke<MediaCaptureRecord[]>('media:list')).toHaveLength(0);
  });

  it('12. [F3] media:extract-audio extracts mp3/m4a/wav via fake ffmpeg inside TaskManager and logs audit', async () => {
    requireIpcHandler(harness.hasHandler, 'media:extract-audio', 'M1');
    fakeCli.install({ ffmpeg: { mode: 'success' } });

    const videoFile = path.join(harness.tempRoot, 'clip.mp4');
    fs.writeFileSync(videoFile, Buffer.from('FAKE_MP4_SOURCE', 'utf8'));

    const res = await harness.invoke<MediaExtractAudioResult>('media:extract-audio', videoFile, 'mp3');
    expect(res.format).toBe('mp3');
    expect(res.outputPath.endsWith('.mp3')).toBe(true);
    expect(fs.existsSync(res.outputPath)).toBe(true);
    expect(res.sizeBytes).toBeGreaterThan(0);

    const invocations = fakeCli.readInvocations('ffmpeg');
    expect(invocations.some((args) => args.includes('-i') && args.includes(videoFile) && args.includes('-vn'))).toBe(true);

    const tasks = await harness.invoke<TaskRecord[]>('core:tasks');
    expect(tasks.some((t) => t.moduleId === 'media-capture' && t.status === 'completed')).toBe(true);

    const audits = await harness.invoke<AuditLogEntry[]>('core:audit-logs', 20);
    expect(audits.some((a) => a.moduleId === 'media-capture' && a.action.includes('Áudio extraído'))).toBe(true);
  });

  it('13. [F3] media:merge-streams merges video + audio files via fake ffmpeg inside TaskManager', async () => {
    requireIpcHandler(harness.hasHandler, 'media:merge-streams', 'M1');
    fakeCli.install({ ffmpeg: { mode: 'success' } });

    const videoFile = path.join(harness.tempRoot, 'video_only.mp4');
    const audioFile = path.join(harness.tempRoot, 'audio_only.m4a');
    const outFile = path.join(harness.tempRoot, 'merged_output.mp4');
    fs.writeFileSync(videoFile, Buffer.from('FAKE_VIDEO', 'utf8'));
    fs.writeFileSync(audioFile, Buffer.from('FAKE_AUDIO', 'utf8'));

    const res = await harness.invoke<MediaMergeStreamsResult>('media:merge-streams', videoFile, audioFile, outFile);
    expect(res.outputPath).toBe(outFile);
    expect(fs.existsSync(outFile)).toBe(true);
    expect(res.sizeBytes).toBeGreaterThan(0);

    const invocations = fakeCli.readInvocations('ffmpeg');
    expect(
      invocations.some((args) => args.includes(videoFile) && args.includes(audioFile) && args.includes(outFile))
    ).toBe(true);
  });

  it('14. [F3] media:download-payload merges video+audioUrl automatically and media:download-url supports remux/extractAudio options', async () => {
    fakeCli.install({ ffmpeg: { mode: 'success' } });

    const mergedRec = await harness.invoke<MediaCaptureRecord>('media:download-payload', {
      postUrl: `${servers.mediaBaseUrl}/post/dash`,
      author: 'DashMergeAuthor',
      date: '04/12/2026',
      text: 'Video with separate audio track',
      images: [],
      videos: [
        {
          url: `${servers.mediaBaseUrl}/video/clip.mp4`,
          audioUrl: `${servers.mediaBaseUrl}/audio/track.m4a`,
        },
      ],
    });
    expect(mergedRec.videoCount).toBe(1);
    expect(fs.existsSync(path.join(mergedRec.destinationDir, 'videos', 'video_01.mp4'))).toBe(true);
    expect(fs.existsSync(path.join(mergedRec.destinationDir, 'videos', 'video_01.video.part'))).toBe(false);

    fakeCli.clearInvocations();
    const urlRec = await harness.invoke<MediaCaptureRecord>(
      'media:download-url',
      `${servers.mediaBaseUrl}/video/clip.mp4`,
      { remuxToMp4: true, extractAudio: 'm4a' }
    );
    expect(urlRec.videoCount).toBe(1);
    expect(fs.existsSync(path.join(urlRec.destinationDir, 'videos', 'video_01.mp4'))).toBe(true);
    expect(fs.existsSync(path.join(urlRec.destinationDir, 'videos', 'video_01.m4a'))).toBe(true);

    const ffmpegCalls = fakeCli.readInvocations('ffmpeg');
    expect(ffmpegCalls.length).toBeGreaterThanOrEqual(2);
  });

  it('15. [F1,F3] media:cancel terminates an active long-running ffmpeg process cleanly without leaving stale output', async () => {
    requireIpcHandler(harness.hasHandler, 'media:cancel', 'M1');
    requireIpcHandler(harness.hasHandler, 'media:extract-audio', 'M1');
    fakeCli.install({ ffmpeg: { mode: 'slow', sleepSeconds: 30 } });

    const videoFile = path.join(harness.tempRoot, 'long_video.mp4');
    const expectedOut = path.join(harness.tempRoot, 'long_video.mp3');
    fs.writeFileSync(videoFile, Buffer.from('FAKE_LONG_VIDEO', 'utf8'));

    const extractPromise = harness.invoke<MediaExtractAudioResult>('media:extract-audio', videoFile, 'mp3');

    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const calls = fakeCli.readInvocations('ffmpeg');
      if (calls.some((args) => args.includes('-i') && args.includes(videoFile))) {
        break;
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    await new Promise((r) => setTimeout(r, 60));

    const cancelRes = await harness.invoke<{ canceled: boolean }>('media:cancel');
    expect(cancelRes.canceled).toBe(true);

    await expect(extractPromise).rejects.toThrow(/cancel/i);
    expect(fs.existsSync(expectedOut)).toBe(false);

    const tasks = await harness.invoke<TaskRecord[]>('core:tasks');
    expect(tasks.some((t) => t.moduleId === 'media-capture' && t.status === 'canceled')).toBe(true);
  });
});
