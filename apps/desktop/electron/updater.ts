import { app } from 'electron';

export interface UpdateCheckResult {
  supported: boolean;
  currentVersion: string;
  latestVersion?: string;
  updateAvailable?: boolean;
  releaseUrl?: string;
  status: 'dev-mode' | 'up-to-date' | 'update-available' | 'checked' | 'unavailable';
  message: string;
}

export interface UpdateCheckOptions {
  feedUrl?: string;
  fetchFn?: typeof fetch;
  allowDevCheck?: boolean;
  currentVersion?: string;
  timeoutMs?: number;
}

const DEFAULT_RELEASE_FEED = 'https://api.github.com/repos/PedroMira2/AStrians/releases/latest';

function parseSemverParts(version: string): [number, number, number] {
  const clean = version.trim().replace(/^v/i, '').split('-')[0] ?? '0.0.0';
  const [maj = '0', min = '0', pat = '0'] = clean.split('.');
  return [
    Number.parseInt(maj, 10) || 0,
    Number.parseInt(min, 10) || 0,
    Number.parseInt(pat, 10) || 0,
  ];
}

/**
 * Compara duas versões SemVer e devolve true se `latest` for estritamente superior a `current`.
 */
export function isNewerVersion(latest: string, current: string): boolean {
  const [lMaj, lMin, lPat] = parseSemverParts(latest);
  const [cMaj, cMin, cPat] = parseSemverParts(current);
  if (lMaj !== cMaj) return lMaj > cMaj;
  if (lMin !== cMin) return lMin > cMin;
  return lPat > cPat;
}

/**
 * Gestor de atualizações por manifesto SemVer/JSON (canal de releases oficial ou feed configurável).
 */
export async function checkAppUpdates(options?: UpdateCheckOptions): Promise<UpdateCheckResult> {
  const currentVersion = options?.currentVersion ?? app.getVersion();
  const envFeed = process.env.NEXUS_UPDATE_FEED_URL?.trim();
  const explicitFeed = options?.feedUrl?.trim() || envFeed;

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
  const timeoutMs = Math.max(1000, Math.min(15_000, options?.timeoutMs ?? 6000));

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await doFetch(feedUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': `AStriansNexus/${currentVersion}`,
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        return {
          supported: true,
          currentVersion,
          status: 'unavailable',
          message: `Canal de atualizações respondeu HTTP ${response.status}.`,
        };
      }

      const payload = (await response.json()) as {
        version?: string;
        tag_name?: string;
        html_url?: string;
        url?: string;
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

      if (isNewerVersion(latestVersion, currentVersion)) {
        return {
          supported: true,
          currentVersion,
          latestVersion,
          updateAvailable: true,
          releaseUrl,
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
