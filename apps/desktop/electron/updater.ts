import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { app } from 'electron';

export interface UpdateCheckResult {
  supported: boolean;
  currentVersion: string;
  latestVersion?: string;
  updateAvailable?: boolean;
  releaseUrl?: string;
  downloadUrl?: string;
  assetName?: string;
  assetSizeBytes?: number;
  sha256?: string;
  status: 'dev-mode' | 'up-to-date' | 'update-available' | 'checked' | 'unavailable';
  message: string;
}

export interface UpdateCheckOptions {
  feedUrl?: string;
  token?: string;
  fetchFn?: typeof fetch;
  allowDevCheck?: boolean;
  currentVersion?: string;
  timeoutMs?: number;
  platform?: NodeJS.Platform;
}

export interface UpdateDownloadResult {
  ok: boolean;
  filePath: string;
  applied: boolean;
  message: string;
}

const DEFAULT_RELEASE_FEED = 'https://api.github.com/repos/PedroMira2/AStrians/releases/latest';

function parseSemverParts(version: string): { core: [number, number, number]; betaBuild: number } {
  const clean = version.trim().replace(/^v/i, '');
  const [corePart = '0.0.0', prePart = ''] = clean.split(/[-+]/, 2);
  const [maj = '0', min = '0', pat = '0'] = corePart.split('.');
  const betaMatch = prePart.match(/(\d+)/);
  return {
    core: [
      Number.parseInt(maj, 10) || 0,
      Number.parseInt(min, 10) || 0,
      Number.parseInt(pat, 10) || 0,
    ],
    betaBuild: betaMatch ? Number.parseInt(betaMatch[1]!, 10) || 0 : 0,
  };
}

/**
 * Compara duas versões SemVer/Beta (inclui sufixos `-beta.N` ou `+build.N`) e devolve
 * true se `latest` for estritamente superior a `current`.
 */
export function isNewerVersion(latest: string, current: string): boolean {
  const l = parseSemverParts(latest);
  const c = parseSemverParts(current);
  for (let i = 0; i < 3; i += 1) {
    if (l.core[i]! !== c.core[i]!) return l.core[i]! > c.core[i]!;
  }
  return l.betaBuild > c.betaBuild;
}

interface RemoteReleaseAsset {
  name?: string;
  browser_download_url?: string;
  downloadUrl?: string;
  url?: string;
  size?: number;
  sha256?: string;
  platform?: string;
}

function selectPlatformAsset(
  assets: RemoteReleaseAsset[] | undefined,
  platform: NodeJS.Platform
): { downloadUrl?: string; assetName?: string; assetSizeBytes?: number; sha256?: string } {
  if (!Array.isArray(assets) || assets.length === 0) return {};
  const match =
    platform === 'win32'
      ? assets.find((a) => /setup.*\.exe$/i.test(a.name ?? '') || a.platform === 'win32') ??
        assets.find((a) => /\.exe$/i.test(a.name ?? ''))
      : assets.find((a) => /\.AppImage$/i.test(a.name ?? '') || a.platform === 'linux') ??
        assets.find((a) => /\.deb$/i.test(a.name ?? ''));

  if (!match) return {};
  return {
    downloadUrl: match.browser_download_url || match.downloadUrl || match.url,
    assetName: match.name,
    assetSizeBytes: typeof match.size === 'number' ? match.size : undefined,
    sha256: typeof match.sha256 === 'string' ? match.sha256.trim().toLowerCase() : undefined,
  };
}

/**
 * Gestor de atualizações por manifesto SemVer/JSON (canal de releases oficial ou feed configurável).
 */
export async function checkAppUpdates(options?: UpdateCheckOptions): Promise<UpdateCheckResult> {
  const currentVersion = options?.currentVersion ?? app.getVersion();
  const envFeed = process.env.NEXUS_UPDATE_FEED_URL?.trim();
  const explicitFeed = options?.feedUrl?.trim() || envFeed;
  const platform = options?.platform ?? process.platform;

  if (!app.isPackaged && !options?.allowDevCheck && !explicitFeed) {
    return {
      supported: false,
      currentVersion,
      updateAvailable: false,
      status: 'dev-mode',
      message: 'Modo de desenvolvimento ativo: configure NEXUS_UPDATE_FEED_URL ou utilize o build empacotado.',
    };
  }

  const feedUrl = explicitFeed || DEFAULT_RELEASE_FEED;
  const doFetch = options?.fetchFn ?? fetch;
  const timeoutMs = Math.max(1000, Math.min(15_000, options?.timeoutMs ?? 8000));
  const token = options?.token?.trim() || process.env.NEXUS_GITHUB_TOKEN?.trim();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'User-Agent': `AStriansNexus/${currentVersion}`,
      };
      if (token && feedUrl.includes('github.com')) {
        headers.Authorization = `Bearer ${token}`;
      }

      const response = await doFetch(feedUrl, { headers, signal: controller.signal });
      if (!response.ok) {
        return {
          supported: true,
          currentVersion,
          status: 'unavailable',
          message:
            response.status === 404 && feedUrl.includes('api.github.com')
              ? 'Release não encontrado (repositório privado requer Token no Cofre ou URL pública de manifesto).'
              : `Canal de atualizações respondeu HTTP ${response.status}.`,
        };
      }

      const payload = (await response.json()) as {
        version?: string;
        tag_name?: string;
        html_url?: string;
        url?: string;
        assets?: RemoteReleaseAsset[];
      };

      const rawLatest = String(payload.version ?? payload.tag_name ?? '').trim();
      if (!rawLatest) {
        return {
          supported: true,
          currentVersion,
          status: 'unavailable',
          message: 'Manifesto remoto sem campo version/tag_name válido.',
        };
      }

      const latestVersion = rawLatest.replace(/^v/i, '');
      const releaseUrl = typeof payload.html_url === 'string'
        ? payload.html_url
        : typeof payload.url === 'string'
          ? payload.url
          : undefined;
      const asset = selectPlatformAsset(payload.assets, platform);

      if (isNewerVersion(latestVersion, currentVersion)) {
        return {
          supported: true,
          currentVersion,
          latestVersion,
          updateAvailable: true,
          releaseUrl,
          ...asset,
          status: 'update-available',
          message: `Nova versão ${latestVersion} disponível (atual: ${currentVersion})${releaseUrl ? ` — ${releaseUrl}` : '.'}`,
        };
      }

      return {
        supported: true,
        currentVersion,
        latestVersion,
        updateAvailable: false,
        releaseUrl,
        ...asset,
        status: 'up-to-date',
        message: `Aplicação atualizada (${currentVersion}).`,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return {
      supported: true,
      currentVersion,
      status: 'unavailable',
      message: `Verificação indisponível offline: ${err instanceof Error ? err.message : 'erro de rede'}.`,
    };
  }
}

function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath);
    rs.on('error', reject);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('hex').toLowerCase()));
  });
}

/**
 * Descarrega a atualização, valida checksum SHA-256 (se disponível) e aplica
 * automaticamente no sistema (NSIS `/S` em Windows ou troca atómica de AppImage em Linux).
 */
export async function downloadAndApplyUpdate(
  options: UpdateCheckOptions & {
    downloadDir?: string;
    applyUpdate?: boolean;
    onProgress?: (percent: number, message: string) => void;
  }
): Promise<UpdateDownloadResult> {
  const report = options.onProgress ?? (() => {});
  report(5, 'A consultar nova versão...');
  const check = await checkAppUpdates(options);
  if (!check.updateAvailable || !check.downloadUrl) {
    throw new Error(check.downloadUrl ? check.message : 'Nenhuma atualização descarregável disponível neste canal.');
  }

  const safeName = path.basename(check.assetName || `astrians-nexus-update-${check.latestVersion || 'latest'}`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const destDir = options.downloadDir ?? path.join(app.getPath('temp'), 'nexus-updates');
  fs.mkdirSync(destDir, { recursive: true });
  const destFile = path.join(destDir, safeName);

  const doFetch = options.fetchFn ?? fetch;
  const headers: Record<string, string> = { 'User-Agent': `AStriansNexus/${check.currentVersion}` };
  if (options.token?.trim()) headers.Authorization = `Bearer ${options.token.trim()}`;

  report(15, `A descarregar ${safeName}...`);
  const resp = await doFetch(check.downloadUrl, { headers });
  if (!resp.ok || !resp.body) {
    throw new Error(`Falha ao descarregar atualização (HTTP ${resp.status}).`);
  }

  const total = Number(resp.headers.get('content-length') || check.assetSizeBytes || 0);
  let loaded = 0;
  const ws = fs.createWriteStream(destFile);
  const nodeStream = Readable.fromWeb(resp.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>);
  nodeStream.on('data', (chunk: Buffer) => {
    loaded += chunk.length;
    if (total > 0) {
      const pct = 15 + Math.min(75, Math.round((loaded / total) * 75));
      report(pct, `A descarregar (${(loaded / 1048576).toFixed(1)} MB)...`);
    }
  });
  await pipeline(nodeStream, ws);

  if (check.sha256) {
    report(92, 'A validar integridade SHA-256...');
    const actual = await sha256File(destFile);
    if (actual !== check.sha256.toLowerCase()) {
      fs.rmSync(destFile, { force: true });
      throw new Error('Checksum SHA-256 inválido: descarga rejeitada por segurança.');
    }
  }

  if (options.applyUpdate === false) {
    report(100, 'Atualização descarregada e verificada.');
    return {
      ok: true,
      filePath: destFile,
      applied: false,
      message: `Atualização pronta em ${destFile}.`,
    };
  }

  report(96, 'A aplicar atualização e reiniciar...');
  if (process.platform === 'win32' && destFile.toLowerCase().endsWith('.exe')) {
    spawn(destFile, ['/S'], { detached: true, stdio: 'ignore', shell: false }).unref();
    setTimeout(() => app.quit(), 300);
    return {
      ok: true,
      filePath: destFile,
      applied: true,
      message: 'Instalador silencioso iniciado; a aplicação vai reiniciar.',
    };
  }

  if (process.platform === 'linux' && process.env.APPIMAGE && destFile.toLowerCase().endsWith('.appimage')) {
    fs.chmodSync(destFile, 0o755);
    const currentAppImage = process.env.APPIMAGE;
    const backup = `${currentAppImage}.bak`;
    if (fs.existsSync(backup)) fs.rmSync(backup, { force: true });
    fs.renameSync(currentAppImage, backup);
    try {
      fs.copyFileSync(destFile, currentAppImage);
      fs.chmodSync(currentAppImage, 0o755);
      fs.rmSync(backup, { force: true });
    } catch (err) {
      if (fs.existsSync(backup) && !fs.existsSync(currentAppImage)) {
        fs.renameSync(backup, currentAppImage);
      }
      throw err;
    }
    setTimeout(() => {
      app.relaunch();
      app.exit(0);
    }, 300);
    return {
      ok: true,
      filePath: currentAppImage,
      applied: true,
      message: 'AppImage atualizado com sucesso; a reiniciar...',
    };
  }

  if (process.platform === 'linux') fs.chmodSync(destFile, 0o755);
  return {
    ok: true,
    filePath: destFile,
    applied: false,
    message: `Pacote de atualização guardado em ${destFile}.`,
  };
}
