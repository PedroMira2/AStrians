import http from 'node:http';
import type net from 'node:net';
import zlib from 'node:zlib';

export interface RecordedHttpRequest {
  server: 'media' | 'ai' | 'binary' | 'discord';
  method: string;
  url: string;
  path: string;
  query: Record<string, string>;
  headers: http.IncomingHttpHeaders;
  bodyText: string;
  bodyJson?: unknown;
}

export interface AiMockMode {
  geminiStatus?: number;
  geminiBody?: unknown;
  geminiRawText?: string;
  ollamaStatus?: number;
  ollamaBody?: unknown;
  ollamaRawText?: string;
  delayMs?: number;
}

export interface MediaMockMode {
  slowChunkDelayMs?: number;
  slowTotalChunks?: number;
  forceStatusOnPath?: Record<string, number>;
}

export interface MockHttpServersHandle {
  mediaBaseUrl: string;
  aiBaseUrl: string;
  ollamaBaseUrl: string;
  geminiBaseUrl: string;
  binaryBaseUrl: string;
  discordWebhookUrl: string;
  requests: RecordedHttpRequest[];
  discordPayloads: Array<{ content: string; [k: string]: unknown }>;
  abortedMediaStreams: number;
  setAiMode(mode: AiMockMode): void;
  setMediaMode(mode: MediaMockMode): void;
  setBinaryZipMode(mode: 'valid' | 'zip-slip'): void;
  waitForRequest(pathPrefix: string, timeoutMs?: number): Promise<RecordedHttpRequest>;
  clearLogs(): void;
  close(): Promise<void>;
}

const DEFAULT_RADAR_JSON = JSON.stringify({
  timestamp: '2026-12-04 10:00',
  dangerousDays: 'Decisão FOMC na próxima quarta-feira.',
  todaySimple: 'Foco em semicondutores e energia limpa com disciplina de risco.',
  opportunities: [
    {
      rank: 1,
      name: 'NVIDIA Corp',
      ticker: 'NVDA',
      b3Ticker: 'NVDC34',
      exchange: 'NASDAQ',
      region: 'US',
      sector: 'Semicondutores',
      horizonCategory: 'MEDIUM',
      horizonLabel: '3-6 meses',
      decision: 'SIM',
      simpleWhy: 'Procura contínua em infraestrutura de IA.',
      diaX: 'Imediato',
      diaY: 'Q2 2027',
      nativeCurrency: 'USD',
      currentPriceNative: 135.5,
      entryMinNative: 130,
      entryMaxNative: 138,
      target1Native: 160,
      stopNative: 118,
      returnBearPct: -12,
      returnBasePct: 18,
      returnBullPct: 32,
      weightPct: 5,
      confidence: 'Alta',
      catalyst: 'Nova geração de GPUs',
    },
  ],
  avoidOpportunities: [
    {
      name: 'Legacy Retail',
      ticker: 'LGRT',
      reason: 'Compressão de margens e dívida elevada.',
    },
  ],
  sources: ['https://example.com/radar-mock'],
});

export function buildValidPngBuffer(width = 1920, height = 1080): Buffer {
  const buf = Buffer.alloc(32, 0);
  buf[0] = 0x89;
  buf[1] = 0x50;
  buf[2] = 0x4e;
  buf[3] = 0x47;
  buf[4] = 0x0d;
  buf[5] = 0x0a;
  buf[6] = 0x1a;
  buf[7] = 0x0a;
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 2;
  return buf;
}

export function buildValidGifBuffer(width = 640, height = 480): Buffer {
  const buf = Buffer.alloc(24, 0);
  buf.write('GIF89a', 0, 'ascii');
  buf.writeUInt16LE(width, 6);
  buf.writeUInt16LE(height, 8);
  buf[23] = 0x3b;
  return buf;
}

export function buildValidJpegBuffer(width = 1280, height = 720): Buffer {
  const buf = Buffer.alloc(26, 0);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xc0;
  buf.writeUInt16BE(11, 4);
  buf[6] = 8;
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
  buf[11] = 3;
  buf[24] = 0xff;
  buf[25] = 0xd9;
  return buf;
}

export function buildFakeMp4Buffer(sizeBytes = 2048): Buffer {
  const buf = Buffer.alloc(Math.max(32, sizeBytes), 0x41);
  buf.writeUInt32BE(24, 0);
  buf.write('ftypisom', 4, 'ascii');
  buf.writeUInt32BE(512, 12);
  buf.write('isomiso2', 16, 'ascii');
  return buf;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    const byte = buf[i] ?? 0;
    const entry = CRC32_TABLE[(c ^ byte) & 0xff] ?? 0;
    c = (c >>> 8) ^ entry;
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZipBuffer(entries: Array<{ name: string; data: Buffer; mode?: number }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const compressed = zlib.deflateRawSync(entry.data);
    const crc = crc32(entry.data);
    const mode = entry.mode ?? 0o100755;

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    localParts.push(localHeader, compressed);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(0x031e, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE((mode << 16) >>> 0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function readRequestBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseQuery(urlObj: URL): Record<string, string> {
  const out: Record<string, string> = {};
  urlObj.searchParams.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

function trackServer(server: http.Server): { close: () => Promise<void> } {
  const sockets = new Set<net.Socket>();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  return {
    close: async () => {
      for (const s of sockets) {
        s.destroy();
      }
      sockets.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function getBoundBaseUrl(server: http.Server): string {
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return `http://127.0.0.1:${port}`;
}

export async function startMockHttpServers(): Promise<MockHttpServersHandle> {
  const requests: RecordedHttpRequest[] = [];
  const discordPayloads: Array<{ content: string; [k: string]: unknown }> = [];
  const activeSlowTimers = new Set<ReturnType<typeof setInterval>>();

  let aiMode: AiMockMode = {};
  let mediaMode: MediaMockMode = {};
  let binaryZipMode: 'valid' | 'zip-slip' = 'valid';

  const handleObj: MockHttpServersHandle = {
    mediaBaseUrl: '',
    aiBaseUrl: '',
    ollamaBaseUrl: '',
    geminiBaseUrl: '',
    binaryBaseUrl: '',
    discordWebhookUrl: '',
    requests,
    discordPayloads,
    abortedMediaStreams: 0,
    setAiMode(mode) {
      aiMode = { ...mode };
    },
    setMediaMode(mode) {
      mediaMode = { ...mode };
    },
    setBinaryZipMode(mode) {
      binaryZipMode = mode;
    },
    async waitForRequest(pathPrefix, timeoutMs = 5000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const hit = requests.find((r) => r.path.startsWith(pathPrefix));
        if (hit) return hit;
        await new Promise((r) => setTimeout(r, 15));
      }
      throw new Error(`Timed out waiting for mock HTTP request starting with '${pathPrefix}'`);
    },
    clearLogs() {
      requests.length = 0;
      discordPayloads.length = 0;
      handleObj.abortedMediaStreams = 0;
    },
    close: async () => {},
  };

  const recordReq = async (
    serverName: RecordedHttpRequest['server'],
    req: http.IncomingMessage
  ): Promise<RecordedHttpRequest> => {
    const rawUrl = req.url ?? '/';
    const parsed = new URL(rawUrl, 'http://127.0.0.1');
    const bodyText = await readRequestBody(req);
    let bodyJson: unknown;
    if (bodyText.trim().startsWith('{') || bodyText.trim().startsWith('[')) {
      try {
        bodyJson = JSON.parse(bodyText);
      } catch {
        // leave undefined
      }
    }
    const entry: RecordedHttpRequest = {
      server: serverName,
      method: req.method ?? 'GET',
      url: rawUrl,
      path: parsed.pathname,
      query: parseQuery(parsed),
      headers: req.headers,
      bodyText,
      bodyJson,
    };
    requests.push(entry);
    return entry;
  };

  const mediaServer = http.createServer(async (req, res) => {
    const rec = await recordReq('media', req);
    const forced = mediaMode.forceStatusOnPath?.[rec.path];
    if (forced) {
      res.writeHead(forced, { 'Content-Type': 'text/plain' });
      res.end(`Forced HTTP ${forced}`);
      return;
    }

    if (rec.path === '/img/photo.png') {
      const body = buildValidPngBuffer(1920, 1080);
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': String(body.length) });
      res.end(body);
      return;
    }
    if (rec.path === '/img/anim.gif') {
      const body = buildValidGifBuffer(640, 480);
      res.writeHead(200, { 'Content-Type': 'image/gif', 'Content-Length': String(body.length) });
      res.end(body);
      return;
    }
    if (rec.path === '/img/photo.jpg') {
      const body = buildValidJpegBuffer(1280, 720);
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': String(body.length) });
      res.end(body);
      return;
    }
    if (rec.path === '/video/clip.mp4') {
      const body = buildFakeMp4Buffer(4096);
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': String(body.length) });
      res.end(body);
      return;
    }
    if (rec.path === '/audio/track.m4a') {
      const body = Buffer.from('FAKE_M4A_AUDIO_STREAM_DATA', 'utf8');
      res.writeHead(200, { 'Content-Type': 'audio/mp4', 'Content-Length': String(body.length) });
      res.end(body);
      return;
    }
    if (rec.path === '/page/og') {
      const html = `<!doctype html><html><head>
        <meta property="og:image" content="/img/photo.png">
        <meta property="og:video" content="/video/clip.mp4">
      </head><body><p>OG Page</p></body></html>`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (rec.path === '/page/imgs') {
      const html = `<!doctype html><html><body>
        <img src="data:image/png;base64,AAAA">
        <img src="/img/anim.gif">
      </body></html>`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (rec.path === '/page/empty') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<html><body><p>No media</p></body></html>');
      return;
    }
    if (rec.path === '/slow/stream.mp4' || rec.path === '/slow/image.png') {
      const isImg = rec.path.endsWith('.png');
      const chunkDelay = mediaMode.slowChunkDelayMs ?? 50;
      const totalChunks = mediaMode.slowTotalChunks ?? 60;
      const firstChunk = isImg ? buildValidPngBuffer(800, 600) : buildFakeMp4Buffer(512);
      const padChunk = Buffer.alloc(512, 0x42);
      const totalBytes = firstChunk.length + padChunk.length * (totalChunks - 1);

      res.writeHead(200, {
        'Content-Type': isImg ? 'image/png' : 'video/mp4',
        'Content-Length': String(totalBytes),
      });
      res.write(firstChunk);

      let sent = 1;
      let countedAbort = false;
      const timer = setInterval(() => {
        if (res.destroyed || res.writableEnded) {
          clearInterval(timer);
          activeSlowTimers.delete(timer);
          return;
        }
        if (sent >= totalChunks) {
          clearInterval(timer);
          activeSlowTimers.delete(timer);
          res.end();
          return;
        }
        sent++;
        res.write(padChunk);
      }, chunkDelay);
      activeSlowTimers.add(timer);

      const handleAbort = () => {
        clearInterval(timer);
        activeSlowTimers.delete(timer);
        if (!res.writableFinished && !res.writableEnded && !countedAbort) {
          countedAbort = true;
          handleObj.abortedMediaStreams++;
        }
      };
      res.once('close', handleAbort);
      res.once('error', handleAbort);
      return;
    }
    if (rec.path === '/error/404') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    if (rec.path === '/error/500') {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal Error');
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Unknown route');
  });

  const aiServer = http.createServer(async (req, res) => {
    const rec = await recordReq('ai', req);
    if (aiMode.delayMs && aiMode.delayMs > 0) {
      await new Promise<void>((resolve) => {
        const delayTimer = setTimeout(resolve, aiMode.delayMs);
        delayTimer.unref();
      });
    }
    if (res.destroyed) return;

    if (rec.method === 'POST' && rec.path.startsWith('/v1beta/models/') && rec.path.endsWith(':generateContent')) {
      const status = aiMode.geminiStatus ?? 200;
      const payload =
        aiMode.geminiBody ??
        ({
          candidates: [
            {
              content: {
                parts: [{ text: aiMode.geminiRawText ?? DEFAULT_RADAR_JSON }],
              },
            },
          ],
        } as const);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
      return;
    }

    if (rec.method === 'POST' && rec.path === '/api/generate') {
      const status = aiMode.ollamaStatus ?? 200;
      const payload =
        aiMode.ollamaBody ??
        ({
          response: aiMode.ollamaRawText ?? DEFAULT_RADAR_JSON,
        } as const);
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
      return;
    }

    if (rec.method === 'GET' && rec.path === '/api/tags') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: 'llama3' }] }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unknown AI route' }));
  });

  const binaryServer = http.createServer(async (req, res) => {
    const rec = await recordReq('binary', req);
    if (rec.path.startsWith('/cloudflare/cloudflared/')) {
      const script = Buffer.from('#!/usr/bin/env bash\necho "cloudflared version 2025.2.0"\n', 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(script.length) });
      res.end(script);
      return;
    }
    if (rec.path.startsWith('/pocketbase/pocketbase/')) {
      const zipBuf =
        binaryZipMode === 'zip-slip'
          ? buildZipBuffer([{ name: '../../evil-escape.txt', data: Buffer.from('pwned', 'utf8') }])
          : buildZipBuffer([
              {
                name: 'pocketbase',
                data: Buffer.from('#!/usr/bin/env bash\necho "pocketbase version 0.25.9"\n', 'utf8'),
              },
            ]);
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': String(zipBuf.length) });
      res.end(zipBuf);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Binary asset not found');
  });

  const discordServer = http.createServer(async (req, res) => {
    const rec = await recordReq('discord', req);
    if (rec.method === 'POST' && rec.path.startsWith('/api/webhooks/')) {
      const payload = (rec.bodyJson && typeof rec.bodyJson === 'object' ? rec.bodyJson : { content: rec.bodyText }) as {
        content: string;
        [k: string]: unknown;
      };
      discordPayloads.push(payload);
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const trackers = [
    trackServer(mediaServer),
    trackServer(aiServer),
    trackServer(binaryServer),
    trackServer(discordServer),
  ];

  await Promise.all([
    new Promise<void>((resolve) => mediaServer.listen(0, '127.0.0.1', () => resolve())),
    new Promise<void>((resolve) => aiServer.listen(0, '127.0.0.1', () => resolve())),
    new Promise<void>((resolve) => binaryServer.listen(0, '127.0.0.1', () => resolve())),
    new Promise<void>((resolve) => discordServer.listen(0, '127.0.0.1', () => resolve())),
  ]);

  handleObj.mediaBaseUrl = getBoundBaseUrl(mediaServer);
  handleObj.aiBaseUrl = getBoundBaseUrl(aiServer);
  handleObj.ollamaBaseUrl = handleObj.aiBaseUrl;
  handleObj.geminiBaseUrl = handleObj.aiBaseUrl;
  handleObj.binaryBaseUrl = getBoundBaseUrl(binaryServer);
  handleObj.discordWebhookUrl = `${getBoundBaseUrl(discordServer)}/api/webhooks/e2e-test/token`;
  handleObj.close = async () => {
    for (const timer of activeSlowTimers) {
      clearInterval(timer);
    }
    activeSlowTimers.clear();
    await Promise.all(trackers.map((t) => t.close()));
  };

  return handleObj;
}
