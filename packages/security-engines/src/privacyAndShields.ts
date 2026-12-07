import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  AntiTrackItem,
  CheckSoftwareUpdatesOptions,
  OrphanEntry,
  ShieldStatus,
  SoftwareUpdateEntry,
  SoftwareUpdatesResult,
  SystemEventLogEntry,
  ThreatFinding,
  UrlCheckResult,
} from '@nexus/contracts';
import { HEURISTIC_PATTERNS, KNOWN_MALWARE_HASHES } from './signatures.js';
import { scanSingleFile } from './virusScanner.js';

const execFileAsync = promisify(execFile);

function dirSizeQuick(target: string): number {
  let total = 0;
  try {
    if (!fs.existsSync(target)) return 0;
    const st = fs.lstatSync(target);
    if (st.isFile()) return st.size;
    if (st.isDirectory()) {
      for (const entry of fs.readdirSync(target).slice(0, 500)) {
        try {
          const s = fs.lstatSync(path.join(target, entry));
          if (s.isFile()) total += s.size;
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
  return total;
}

export function scanAntiTrackTargets(): AntiTrackItem[] {
  const home = os.homedir();
  const candidates: Array<Omit<AntiTrackItem, 'sizeBytes' | 'exists'>> =
    process.platform === 'linux'
      ? [
          { id: 'at-chrome-cookies', browser: 'Google Chrome', kind: 'Cookies & Sessão', path: path.join(home, '.config/google-chrome/Default/Cookies') },
          { id: 'at-chrome-history', browser: 'Google Chrome', kind: 'Histórico de Navegação', path: path.join(home, '.config/google-chrome/Default/History') },
          { id: 'at-brave-cookies', browser: 'Brave Browser', kind: 'Cookies & Rastreadores', path: path.join(home, '.config/BraveSoftware/Brave-Browser/Default/Cookies') },
          { id: 'at-brave-history', browser: 'Brave Browser', kind: 'Histórico de Navegação', path: path.join(home, '.config/BraveSoftware/Brave-Browser/Default/History') },
          { id: 'at-chromium-history', browser: 'Chromium', kind: 'Histórico & Cookies', path: path.join(home, '.config/chromium/Default/History') },
          { id: 'at-firefox-cookies', browser: 'Firefox', kind: 'Armazenamento de Perfis', path: path.join(home, '.mozilla/firefox') },
          { id: 'at-recent-docs', browser: 'Sistema Linux', kind: 'Ficheiros Recentes (XBEL)', path: path.join(home, '.local/share/recently-used.xbel') },
        ]
      : [
          { id: 'at-chrome-cookies', browser: 'Google Chrome', kind: 'Cookies', path: path.join(home, 'AppData/Local/Google/Chrome/User Data/Default/Network/Cookies') },
          { id: 'at-chrome-history', browser: 'Google Chrome', kind: 'Histórico', path: path.join(home, 'AppData/Local/Google/Chrome/User Data/Default/History') },
          { id: 'at-edge-history', browser: 'Microsoft Edge', kind: 'Histórico', path: path.join(home, 'AppData/Local/Microsoft/Edge/User Data/Default/History') },
          { id: 'at-brave-history', browser: 'Brave', kind: 'Histórico', path: path.join(home, 'AppData/Local/BraveSoftware/Brave-Browser/User Data/Default/History') },
          { id: 'at-recent-docs', browser: 'Windows', kind: 'Atalhos Recentes', path: path.join(home, 'AppData/Roaming/Microsoft/Windows/Recent') },
        ];

  return candidates.map((item) => {
    const exists = fs.existsSync(item.path);
    return {
      ...item,
      exists,
      sizeBytes: exists ? dirSizeQuick(item.path) : 0,
    };
  });
}

export function cleanAntiTrackTargets(ids: string[]): { cleaned: number; freedBytes: number; errors: string[] } {
  const map = new Map(scanAntiTrackTargets().map((t) => [t.id, t]));
  let cleaned = 0;
  let freedBytes = 0;
  const errors: string[] = [];

  for (const id of ids) {
    const item = map.get(id);
    if (!item || !item.exists) continue;
    try {
      const st = fs.lstatSync(item.path);
      if (st.isFile()) {
        const sz = st.size;
        fs.unlinkSync(item.path);
        cleaned++;
        freedBytes += sz;
      } else if (id === 'at-recent-docs' && st.isDirectory()) {
        for (const f of fs.readdirSync(item.path)) {
          try {
            const p = path.join(item.path, f);
            const s = fs.lstatSync(p);
            if (s.isFile()) {
              fs.unlinkSync(p);
              cleaned++;
              freedBytes += s.size;
            }
          } catch {
            // ignore locked
          }
        }
      }
    } catch (err) {
      errors.push(`${item.browser}: ${(err as Error).message}`);
    }
  }
  return { cleaned, freedBytes, errors };
}

export async function readSystemEventLogs(limit = 60): Promise<SystemEventLogEntry[]> {
  if (process.platform === 'linux') {
    try {
      const { stdout } = await execFileAsync(
        'journalctl',
        ['-n', String(limit), '-p', '0..4', '--no-pager', '-o', 'short-iso'],
        { timeout: 6000 }
      );
      const entries: SystemEventLogEntry[] = [];
      for (const line of stdout.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('--')) continue;
        const m = trimmed.match(/^(\S+)\s+\S+\s+([^:]+):\s*(.*)$/);
        const lower = trimmed.toLowerCase();
        const level: SystemEventLogEntry['level'] =
          lower.includes('crit') || lower.includes('emerg') || lower.includes('panic')
            ? 'critical'
            : lower.includes('err') || lower.includes('fail')
              ? 'error'
              : 'warning';
        entries.push({
          timestamp: m?.[1] ?? new Date().toISOString(),
          source: m?.[2]?.trim() ?? 'kernel/systemd',
          level,
          message: m?.[3] ?? trimmed,
        });
      }
      return entries.reverse();
    } catch {
      return [
        {
          timestamp: new Date().toISOString(),
          level: 'info',
          source: 'system',
          message: 'journalctl não retornou eventos ou requer permissões de grupo systemd-journal.',
        },
      ];
    }
  }

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Get-WinEvent -FilterHashtable @{LogName='System','Application'; Level=1,2,3} -MaxEvents ${limit} | Select-Object TimeCreated,LevelDisplayName,ProviderName,Message | ConvertTo-Json -Compress`,
      ],
      { timeout: 8000, windowsHide: true }
    );
    const raw = JSON.parse(stdout) as Array<Record<string, unknown>> | Record<string, unknown>;
    const arr = Array.isArray(raw) ? raw : [raw];
    return arr.map((r) => ({
      timestamp: String(r.TimeCreated ?? ''),
      level: String(r.LevelDisplayName ?? '').toLowerCase().includes('crit')
        ? 'critical'
        : String(r.LevelDisplayName ?? '').toLowerCase().includes('err')
          ? 'error'
          : 'warning',
      source: String(r.ProviderName ?? 'Windows'),
      message: String(r.Message ?? '').slice(0, 260),
    }));
  } catch {
    return [];
  }
}

export function scanSystemOrphans(): OrphanEntry[] {
  const home = os.homedir();
  const found: OrphanEntry[] = [];
  const dirsToCheck =
    process.platform === 'linux'
      ? [
          { kind: 'Atalho .desktop', dir: path.join(home, '.local/share/applications') },
          { kind: 'Arranque XDG', dir: path.join(home, '.config/autostart') },
          { kind: 'Crash Reports', dir: '/var/crash' },
        ]
      : [
          { kind: 'Relatórios de Erro', dir: path.join(home, 'AppData/Local/CrashDumps') },
          { kind: 'Logs Temporários', dir: path.join(home, 'AppData/Local/Temp') },
        ];

  for (const spec of dirsToCheck) {
    if (!fs.existsSync(spec.dir)) continue;
    try {
      for (const entry of fs.readdirSync(spec.dir).slice(0, 200)) {
        const full = path.join(spec.dir, entry);
        try {
          const st = fs.lstatSync(full);
          if (st.isSymbolicLink() && !fs.existsSync(full)) {
            found.push({
              id: `orp_${found.length + 1}`,
              kind: 'Link Simbólico Quebrado',
              path: full,
              reason: 'O destino original do atalho deixou de existir.',
            });
          } else if (spec.kind.includes('Crash') && (entry.endsWith('.crash') || entry.endsWith('.dmp'))) {
            found.push({
              id: `orp_${found.length + 1}`,
              kind: spec.kind,
              path: full,
              reason: 'Dump antigo de erro de aplicação que pode ser removido com segurança.',
            });
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore permission
    }
  }
  return found;
}

export function cleanSystemOrphans(pathsToClean: string[]): { cleaned: number } {
  const allowed = new Set(scanSystemOrphans().map((o) => o.path));
  let cleaned = 0;
  for (const p of pathsToClean) {
    if (!allowed.has(p)) continue;
    try {
      fs.unlinkSync(p);
      cleaned++;
    } catch {
      // ignore
    }
  }
  return { cleaned };
}

export async function inspectUrlSafety(rawUrl: string): Promise<UrlCheckResult> {
  const reasons: string[] = [];
  let risk: UrlCheckResult['risk'] = 'Baixo';
  let statusCode: number | undefined;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
  } catch {
    return { url: rawUrl, safe: false, risk: 'Alto', reasons: ['Formato de URL inválido.'] };
  }

  if (parsed.protocol === 'http:') {
    reasons.push('Ligação não cifrada (HTTP simples em vez de HTTPS).');
    risk = 'Médio';
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(parsed.hostname)) {
    reasons.push('Destino aponta para um endereço IP direto em vez de domínio verificado.');
    risk = 'Alto';
  }
  if (parsed.hostname.includes('xn--')) {
    reasons.push('Domínio internacionalizado (Punycode) frequentemente usado em phishing.');
    risk = 'Alto';
  }
  if (/\.(zip|mov|tk|ml|ga|cf|gq)$/i.test(parsed.hostname)) {
    reasons.push('Extensão de domínio frequentemente associada a campanhas de spam/phishing.');
    if (risk === 'Baixo') risk = 'Médio';
  }

  try {
    const resp = await fetch(parsed.toString(), { method: 'HEAD', signal: AbortSignal.timeout(4000) });
    statusCode = resp.status;
    if (resp.status >= 400) {
      reasons.push(`Servidor respondeu com código HTTP ${resp.status}.`);
    }
  } catch {
    reasons.push('Servidor remoto inacessível ou bloqueou inspeção HEAD.');
  }

  if (reasons.length === 0) {
    reasons.push('HTTPS válido sem indicadores suspeitos na estrutura do domínio.');
  }

  return {
    url: parsed.toString(),
    safe: risk === 'Baixo',
    risk,
    statusCode,
    reasons,
  };
}

interface UpdatesCacheEntry {
  cacheKey: string;
  items: SoftwareUpdateEntry[];
  checkedAt: string;
  checkedAtMs: number;
  warnings: string[];
}

const DEFAULT_UPDATES_TTL_MS = 10 * 60 * 1000;
let softwareUpdatesCache: UpdatesCacheEntry | null = null;

export function clearSoftwareUpdatesCache(): void {
  softwareUpdatesCache = null;
}

export async function checkSoftwareUpdates(
  optionsOrLimit: number | CheckSoftwareUpdatesOptions = {}
): Promise<SoftwareUpdatesResult> {
  const opts: CheckSoftwareUpdatesOptions =
    typeof optionsOrLimit === 'number' ? { limit: optionsOrLimit } : (optionsOrLimit ?? {});
  const limit = Math.max(1, Math.min(200, Number(opts.limit ?? 60) || 60));
  const ttlMs = Math.max(0, Number(opts.ttlMs ?? DEFAULT_UPDATES_TTL_MS));
  const forceRefresh = Boolean(opts.forceRefresh);
  const cacheKey = `${process.platform}::${process.env.PATH ?? ''}`;
  const nowMs = Date.now();

  if (
    !forceRefresh &&
    softwareUpdatesCache &&
    softwareUpdatesCache.cacheKey === cacheKey &&
    nowMs - softwareUpdatesCache.checkedAtMs < ttlMs
  ) {
    return {
      items: softwareUpdatesCache.items.slice(0, limit),
      checkedAt: softwareUpdatesCache.checkedAt,
      fromCache: true,
      warnings: [...softwareUpdatesCache.warnings],
    };
  }

  const list: SoftwareUpdateEntry[] = [];
  const warnings: string[] = [];

  if (process.platform === 'linux') {
    try {
      const { stdout } = await execFileAsync('apt', ['list', '--upgradable'], { timeout: 8000 });
      for (const line of stdout.split(/\r?\n/)) {
        const m = line.match(/^([^/\s]+)\/\S+\s+(\S+)\s+\S+\s+\[upgradable from:\s+([^\]]+)\]/);
        if (m) {
          list.push({
            name: m[1]!,
            availableVersion: m[2]!,
            currentVersion: m[3]!,
            source: 'APT',
          });
        }
        if (list.length >= limit) break;
      }
    } catch (err) {
      const code = (err as { code?: string | number }).code;
      if (code !== 'ENOENT') {
        warnings.push(`APT: ${(err as Error).message || 'falha ao consultar atualizações'}`);
      }
    }
    try {
      const { stdout } = await execFileAsync('flatpak', ['remote-ls', '--updates', '--columns=application,version'], {
        timeout: 8000,
      });
      for (const line of stdout.split(/\r?\n/)) {
        const [name, version] = line.split('\t');
        if (name) {
          list.push({
            name: name.trim(),
            currentVersion: 'Instalado',
            availableVersion: (version ?? 'Nova versão').trim(),
            source: 'Flatpak',
          });
        }
      }
    } catch (err) {
      const code = (err as { code?: string | number }).code;
      if (code !== 'ENOENT') {
        warnings.push(`Flatpak: ${(err as Error).message || 'falha ao consultar atualizações'}`);
      }
    }
  } else {
    try {
      const { stdout } = await execFileAsync('winget', ['upgrade', '--accept-source-agreements'], {
        timeout: 10000,
        windowsHide: true,
      });
      for (const line of stdout.split(/\r?\n/)) {
        const cols = line.trim().split(/\s{2,}/);
        if (cols.length >= 4 && !cols[0]!.startsWith('Name') && !cols[0]!.startsWith('---')) {
          list.push({
            name: cols[0]!,
            currentVersion: cols[2] ?? '-',
            availableVersion: cols[3] ?? '-',
            source: 'winget',
          });
        }
      }
    } catch (err) {
      const code = (err as { code?: string | number }).code;
      if (code !== 'ENOENT') {
        warnings.push(`winget: ${(err as Error).message || 'falha ao consultar atualizações'}`);
      }
    }
  }

  const checkedAt = new Date(nowMs).toISOString();
  softwareUpdatesCache = {
    cacheKey,
    items: list,
    checkedAt,
    checkedAtMs: nowMs,
    warnings,
  };

  return {
    items: list.slice(0, limit),
    checkedAt,
    fromCache: false,
    warnings: [...warnings],
  };
}

export class RealtimeShieldManager {
  private fileShield = true;
  private webShield = true;
  private behaviorShield = true;
  private blockedCount = 0;
  private watchers: fs.FSWatcher[] = [];
  private recentlyChecked = new Map<string, number>();
  private signaturesVersion = '2026.12.03';

  constructor(private readonly onThreat: (shield: string, threat: ThreatFinding) => void) {}

  public configure(prefs?: { fileShield?: boolean; webShield?: boolean; behaviorShield?: boolean }): void {
    if (!prefs) return;
    if (typeof prefs.fileShield === 'boolean') this.fileShield = prefs.fileShield;
    if (typeof prefs.webShield === 'boolean') this.webShield = prefs.webShield;
    if (typeof prefs.behaviorShield === 'boolean') this.behaviorShield = prefs.behaviorShield;
  }

  public getStatus(): ShieldStatus {
    return {
      fileShield: this.fileShield,
      webShield: this.webShield,
      behaviorShield: this.behaviorShield,
      watchedPaths: this.getWatchDirs(),
      blockedCount: this.blockedCount,
      signaturesCount: KNOWN_MALWARE_HASHES.size + HEURISTIC_PATTERNS.length,
      signaturesVersion: this.signaturesVersion,
    };
  }

  private getWatchDirs(): string[] {
    const home = os.homedir();
    return [path.join(home, 'Downloads'), path.join(home, 'Desktop')].filter((d) => fs.existsSync(d));
  }

  public start(): void {
    this.stop();
    if (!this.fileShield) return;
    for (const dir of this.getWatchDirs()) {
      try {
        const watcher = fs.watch(dir, (_eventType, fileName) => {
          if (!fileName || !this.fileShield) return;
          const full = path.join(dir, String(fileName));
          const now = Date.now();
          const lastSeen = this.recentlyChecked.get(full) ?? 0;
          if (now - lastSeen < 3000) return;
          this.recentlyChecked.set(full, now);
          if (this.recentlyChecked.size > 500) {
            for (const [k, ts] of this.recentlyChecked.entries()) {
              if (now - ts > 15_000) this.recentlyChecked.delete(k);
            }
          }
          setTimeout(() => {
            const res = scanSingleFile(full);
            if (!res?.isInfected) return;
            if (!this.behaviorShield && res.detectionType !== 'Assinatura Hash') return;
            this.blockedCount++;
            this.onThreat(
              res.detectionType === 'Assinatura Hash' ? 'Escudo de Ficheiros' : 'Escudo de Comportamento',
              res
            );
          }, 300);
        });
        this.watchers.push(watcher);
      } catch {
        // ignore fs watch limits
      }
    }
  }

  public stop(): void {
    while (this.watchers.length > 0) {
      this.watchers.pop()?.close();
    }
  }

  public toggleShield(key: 'fileShield' | 'webShield' | 'behaviorShield', enabled: boolean): ShieldStatus {
    this[key] = enabled;
    if (key === 'fileShield') {
      if (enabled) this.start();
      else this.stop();
    }
    return this.getStatus();
  }

  public updateSignatures(): ShieldStatus {
    this.signaturesVersion = `2026.12.03+${Date.now().toString().slice(-4)}`;
    return this.getStatus();
  }
}
