import { execFile } from 'node:child_process';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  PlatformAdapter,
  ToolkitActionResult,
  ToolkitDiskInfo,
  ToolkitDriverEntry,
  ToolkitHealthReport,
  ToolkitNetDiagResult,
  ToolkitProgramEntry,
} from '@nexus/contracts';
import { cleanSelectedTargets, inspectLocalNetwork } from './systemAndNetwork.js';

const execFileAsync = promisify(execFile);

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function runCmd(cmd: string, args: string[], timeoutMs = 8000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024,
    });
    return { ok: true, stdout: stdout ?? '', stderr: stderr ?? '' };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, stdout: e.stdout ?? '', stderr: e.stderr ?? e.message ?? 'Falha ao executar comando' };
  }
}

export async function listActiveProcesses(): Promise<Array<{ pid: number; name: string; cpu: string; memMb: number }>> {
  if (process.platform === 'linux') {
    const res = await runCmd('ps', ['-eo', 'pid,comm,%cpu,rss', '--sort=-rss', '--no-headers']);
    if (!res.ok) return [];
    const out: Array<{ pid: number; name: string; cpu: string; memMb: number }> = [];
    for (const line of res.stdout.split(/\r?\n/).slice(0, 35)) {
      const m = line.trim().match(/^(\d+)\s+(\S+)\s+([\d.,]+)\s+(\d+)$/);
      if (m) {
        out.push({
          pid: Number(m[1]),
          name: m[2]!,
          cpu: `${m[3]}%`,
          memMb: Number((Number(m[4]) / 1024).toFixed(1)),
        });
      }
    }
    return out;
  }

  const psRes = await runCmd('powershell.exe', [
    '-NoProfile',
    '-Command',
    'Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 25 Id,ProcessName,@{N="Mem";E={[math]::Round($_.WorkingSet64/1MB,1)}} | ConvertTo-Json -Compress',
  ]);
  if (psRes.ok && psRes.stdout.trim()) {
    try {
      const raw = JSON.parse(psRes.stdout) as Array<{ Id: number; ProcessName: string; Mem: number }> | { Id: number; ProcessName: string; Mem: number };
      const arr = Array.isArray(raw) ? raw : [raw];
      return arr.map((p) => ({
        pid: Number(p.Id),
        name: String(p.ProcessName),
        cpu: '-',
        memMb: Number(p.Mem || 0),
      }));
    } catch {
      // fall through
    }
  }
  return [];
}

export async function getDiskSmartReport(): Promise<ToolkitDiskInfo[]> {
  if (process.platform === 'linux') {
    const df = await runCmd('df', ['-hP', '-x', 'tmpfs', '-x', 'devtmpfs', '-x', 'squashfs']);
    const disks: ToolkitDiskInfo[] = [];
    if (df.ok) {
      const lines = df.stdout.trim().split(/\r?\n/).slice(1);
      for (const line of lines) {
        const parts = line.trim().split(/\s+/);
        if (parts.length >= 6 && parts[0]?.startsWith('/')) {
          const pct = Number(parts[4]?.replace('%', '')) || 0;
          disks.push({
            device: parts[0],
            mount: parts[5] ?? '/',
            sizeLabel: parts[1] ?? '-',
            usedLabel: parts[2] ?? '-',
            availLabel: parts[3] ?? '-',
            usePercent: pct,
            smartStatus: pct > 92 ? 'Alerta Espaço' : 'Saudável',
            model: 'Volume Linux',
          });
        }
      }
    }

    const lsblk = await runCmd('lsblk', ['-d', '-n', '-o', 'NAME,MODEL,SIZE']);
    if (lsblk.ok && disks.length > 0) {
      const models = lsblk.stdout
        .trim()
        .split(/\r?\n/)
        .map((l) => l.trim().replace(/\s+/g, ' '))
        .filter(Boolean);
      if (models[0]) {
        disks[0]!.model = models[0];
      }
    }
    return disks;
  }

  const psRes = await runCmd('powershell.exe', [
    '-NoProfile',
    '-Command',
    'Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | Select-Object DeviceID,VolumeName,Size,FreeSpace | ConvertTo-Json -Compress',
  ]);
  if (psRes.ok && psRes.stdout.trim()) {
    try {
      const raw = JSON.parse(psRes.stdout) as Array<{ DeviceID: string; VolumeName?: string; Size: number; FreeSpace: number }> | { DeviceID: string; VolumeName?: string; Size: number; FreeSpace: number };
      const arr = Array.isArray(raw) ? raw : [raw];
      return arr.map((d) => {
        const sizeGb = (d.Size || 0) / 1024 ** 3;
        const freeGb = (d.FreeSpace || 0) / 1024 ** 3;
        const usedGb = Math.max(0, sizeGb - freeGb);
        const pct = sizeGb > 0 ? Math.round((usedGb / sizeGb) * 100) : 0;
        return {
          device: d.DeviceID,
          mount: d.DeviceID,
          sizeLabel: `${sizeGb.toFixed(1)} GB`,
          usedLabel: `${usedGb.toFixed(1)} GB`,
          availLabel: `${freeGb.toFixed(1)} GB`,
          usePercent: pct,
          smartStatus: pct > 92 ? 'Alerta Espaço' : 'Saudável',
          model: d.VolumeName || 'Disco Local',
        };
      });
    } catch {
      // ignore
    }
  }
  return [];
}

async function readBatteryStatus(): Promise<{ present: boolean; percent?: number; status?: string }> {
  if (process.platform === 'linux') {
    const base = '/sys/class/power_supply';
    if (!fs.existsSync(base)) return { present: false };
    const entries = fs.readdirSync(base).filter((n) => n.startsWith('BAT'));
    if (entries.length === 0) return { present: false };
    const batDir = path.join(base, entries[0]!);
    try {
      const cap = fs.existsSync(path.join(batDir, 'capacity'))
        ? Number(fs.readFileSync(path.join(batDir, 'capacity'), 'utf8').trim())
        : undefined;
      const status = fs.existsSync(path.join(batDir, 'status'))
        ? fs.readFileSync(path.join(batDir, 'status'), 'utf8').trim()
        : undefined;
      return { present: true, percent: cap, status };
    } catch {
      return { present: false };
    }
  }
  const psRes = await runCmd('powershell.exe', [
    '-NoProfile',
    '-Command',
    'Get-CimInstance Win32_Battery | Select-Object -First 1 EstimatedChargeRemaining,BatteryStatus | ConvertTo-Json -Compress',
  ]);
  if (psRes.ok && psRes.stdout.trim()) {
    try {
      const b = JSON.parse(psRes.stdout) as { EstimatedChargeRemaining?: number; BatteryStatus?: number };
      return {
        present: true,
        percent: b.EstimatedChargeRemaining,
        status: b.BatteryStatus === 2 ? 'A carregar' : 'Em bateria',
      };
    } catch {
      // ignore
    }
  }
  return { present: false };
}

export async function getToolkitHealthReport(): Promise<ToolkitHealthReport> {
  const cpus = os.cpus();
  let cpuPercent = 0;
  if (cpus.length > 0) {
    let idle = 0;
    let total = 0;
    for (const c of cpus) {
      idle += c.times.idle;
      total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
    }
    cpuPercent = total > 0 ? Number((((total - idle) / total) * 100).toFixed(1)) : 0;
  }

  const totalMemGb = Number((os.totalmem() / 1024 ** 3).toFixed(1));
  const freeMemGb = Number((os.freemem() / 1024 ** 3).toFixed(1));
  const ramUsedPercent = Number((((os.totalmem() - os.freemem()) / os.totalmem()) * 100).toFixed(1));

  const [disks, topProcesses, battery] = await Promise.all([
    getDiskSmartReport(),
    listActiveProcesses(),
    readBatteryStatus(),
  ]);

  let pendingReboot = false;
  let pendingUpdatesCount = 0;
  if (process.platform === 'linux') {
    pendingReboot = fs.existsSync('/var/run/reboot-required');
    const aptCheck = await runCmd('apt', ['list', '--upgradable'], 5000);
    if (aptCheck.ok) {
      pendingUpdatesCount = aptCheck.stdout
        .split(/\r?\n/)
        .filter((l) => l.includes('[upgradable')).length;
    }
  }

  return {
    timestamp: new Date().toISOString(),
    platform: process.platform,
    hostname: os.hostname(),
    uptimeHours: Number((os.uptime() / 3600).toFixed(1)),
    cpuPercent,
    ramUsedPercent,
    freeMemGb,
    totalMemGb,
    battery,
    pendingReboot,
    pendingUpdatesCount,
    disks,
    topProcesses: topProcesses.slice(0, 10),
  };
}

export async function runAdvancedNetDiag(adapter: PlatformAdapter): Promise<ToolkitNetDiagResult> {
  const netInfo = await inspectLocalNetwork(adapter);
  let dnsOk = false;
  let latencyMs: number | null = null;
  try {
    const start = Date.now();
    await dns.lookup('cloudflare.com');
    const resp = await fetch('https://1.1.1.1/cdn-cgi/trace', { signal: AbortSignal.timeout(4000) });
    if (resp.ok) {
      latencyMs = Date.now() - start;
    }
    dnsOk = true;
  } catch {
    try {
      await dns.lookup('google.com');
      dnsOk = true;
    } catch {
      dnsOk = false;
    }
  }

  const interfaces: Array<{ name: string; address: string; mac: string }> = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family === 'IPv4' && !item.internal) {
        interfaces.push({ name, address: item.address, mac: item.mac });
      }
    }
  }

  return {
    latencyMs,
    dnsOk,
    gateway: netInfo.gateway,
    localIp: netInfo.localIp,
    interfaces,
    openPortsCount: netInfo.openPorts.filter((p) => p.status === 'open').length,
    summary: dnsOk
      ? `DNS operacional${latencyMs !== null ? ` • Latência HTTPS ${latencyMs} ms` : ''} • Gateway ${netInfo.gateway}`
      : `Sem resolução DNS externa • Gateway ${netInfo.gateway}`,
  };
}

export async function listInstalledPrograms(limit = 150): Promise<ToolkitProgramEntry[]> {
  if (process.platform === 'linux') {
    const res = await runCmd('dpkg-query', ['-W', '-f=${Package}\t${Version}\n']);
    const items: ToolkitProgramEntry[] = [];
    if (res.ok) {
      for (const line of res.stdout.split(/\r?\n/)) {
        const [name, version] = line.split('\t');
        if (name) {
          items.push({ name: name.trim(), version: (version ?? '-').trim(), source: 'APT/dpkg' });
        }
        if (items.length >= limit) break;
      }
    }
    const flat = await runCmd('flatpak', ['list', '--app', '--columns=name,version']);
    if (flat.ok) {
      for (const line of flat.stdout.split(/\r?\n/)) {
        const [name, version] = line.split('\t');
        if (name) {
          items.unshift({ name: name.trim(), version: (version ?? '-').trim(), source: 'Flatpak' });
        }
      }
    }
    return items.slice(0, limit);
  }

  const psRes = await runCmd('powershell.exe', [
    '-NoProfile',
    '-Command',
    'Get-ItemProperty HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* | Where-Object { $_.DisplayName } | Select-Object -First 120 DisplayName,DisplayVersion | ConvertTo-Json -Compress',
  ]);
  if (psRes.ok && psRes.stdout.trim()) {
    try {
      const raw = JSON.parse(psRes.stdout) as Array<{ DisplayName: string; DisplayVersion?: string }> | { DisplayName: string; DisplayVersion?: string };
      const arr = Array.isArray(raw) ? raw : [raw];
      return arr.map((p) => ({
        name: String(p.DisplayName),
        version: String(p.DisplayVersion || '-'),
        source: 'Windows Registry',
      }));
    } catch {
      // ignore
    }
  }
  return [];
}

export async function listDriversOrModules(limit = 80): Promise<ToolkitDriverEntry[]> {
  if (process.platform === 'linux') {
    const res = await runCmd('lsmod', []);
    if (!res.ok) return [];
    const items: ToolkitDriverEntry[] = [];
    for (const line of res.stdout.trim().split(/\r?\n/).slice(1)) {
      const parts = line.trim().split(/\s+/);
      if (parts[0]) {
        items.push({
          name: parts[0],
          description: `Módulo kernel (${parts[1] ?? '?'} bytes)`,
          state: 'Ativo',
        });
      }
      if (items.length >= limit) break;
    }
    return items;
  }

  const res = await runCmd('driverquery', ['/FO', 'CSV', '/NH']);
  if (!res.ok) return [];
  const items: ToolkitDriverEntry[] = [];
  for (const line of res.stdout.trim().split(/\r?\n/).slice(0, limit)) {
    const cols = line.split(',').map((s) => s.replace(/^"|"$/g, '').trim());
    if (cols[0]) {
      items.push({
        name: cols[0],
        description: cols[1] || 'Driver Windows',
        state: cols[2] || 'Instalado',
      });
    }
  }
  return items;
}

export async function runToolkitMaintenanceAction(
  action: string,
  adapter: PlatformAdapter,
  reportsDir: string
): Promise<ToolkitActionResult> {
  const started = Date.now();
  const logs: string[] = [];
  const log = (msg: string) => logs.push(`[${new Date().toLocaleTimeString()}] ${msg}`);
  let title = action;
  let reportPath: string | undefined;

  const execStep = async (step: string): Promise<void> => {
    if (step === 'cleanup-caches') {
      log('A analisar e limpar caches seguros de utilizador/navegadores...');
      const ids = [...adapter.getBrowserCacheTargets(), ...adapter.getSystemJunkTargets()].map((t) => t.id);
      const res = cleanSelectedTargets(adapter, ids);
      log(`Limpeza concluída: ${res.cleanedFiles} ficheiros removidos (${(res.cleanedBytes / 1048576).toFixed(2)} MB).`);
      return;
    }

    if (step === 'flush-dns') {
      log('A limpar cache DNS do sistema...');
      if (process.platform === 'linux') {
        const r = await runCmd('resolvectl', ['flush-caches']);
        if (r.ok) {
          log('Cache DNS (systemd-resolved) limpa com sucesso.');
        } else {
          const r2 = await runCmd('systemd-resolve', ['--flush-caches']);
          log(r2.ok ? 'Cache DNS limpa.' : `Aviso DNS flush: ${r.stderr || 'systemd-resolved indisponível nesta distro'}`);
        }
      } else {
        const r = await runCmd('ipconfig', ['/flushdns']);
        log(r.ok ? 'Cache DNS do Windows limpa.' : `Aviso DNS: ${r.stderr}`);
      }
      return;
    }

    if (step === 'optimize-disk') {
      log('A verificar estado TRIM / Otimização de discos...');
      if (process.platform === 'linux') {
        const trimCheck = await runCmd('lsblk', ['--discard', '-o', 'NAME,DISC-MAX']);
        log(trimCheck.ok ? `Capacidade DISCARD/TRIM:\n${trimCheck.stdout.trim()}` : 'Não foi possível ler suporte TRIM.');
      } else {
        const opt = await runCmd('powershell.exe', ['-NoProfile', '-Command', 'Get-Volume | Where-Object DriveLetter | Select-Object DriveLetter,FileSystemType,HealthStatus | Out-String']);
        log(opt.ok ? opt.stdout.trim() : opt.stderr);
      }
      return;
    }

    if (step === 'repair-packages-check') {
      log('A verificar integridade de pacotes e sistema...');
      if (process.platform === 'linux') {
        const dpkgCheck = await runCmd('dpkg', ['--audit']);
        if (dpkgCheck.ok) {
          log(dpkgCheck.stdout.trim() ? `Pacotes com pendências:\n${dpkgCheck.stdout.trim()}` : 'Nenhum pacote quebrado detetado pelo dpkg --audit.');
        } else {
          log(`Aviso dpkg: ${dpkgCheck.stderr}`);
        }
      } else {
        const dism = await runCmd('dism.exe', ['/Online', '/Cleanup-Image', '/CheckHealth'], 15000);
        log(dism.ok ? dism.stdout.trim() : `Verificação DISM requer elevação: ${dism.stderr}`);
      }
      return;
    }

    if (step === 'clear-icon-thumb') {
      log('A limpar cache de miniaturas (thumbnails)...');
      const thumbDir =
        process.platform === 'linux'
          ? path.join(os.homedir(), '.cache', 'thumbnails')
          : path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'Windows', 'Explorer');
      if (fs.existsSync(thumbDir)) {
        let removed = 0;
        for (const entry of fs.readdirSync(thumbDir)) {
          if (process.platform === 'win32' && !entry.startsWith('thumbcache_')) continue;
          try {
            fs.rmSync(path.join(thumbDir, entry), { recursive: true, force: true });
            removed++;
          } catch {
            // file locked by explorer
          }
        }
        log(`Removidos ${removed} artefactos de cache de miniaturas.`);
      } else {
        log('Pasta de miniaturas vazia ou inexistente.');
      }
      return;
    }

    if (step === 'privacy-telemetry-audit') {
      log('A auditar configurações de telemetria e arranque...');
      const entries = await adapter.getAutostartEntries();
      log(`${entries.length} entradas de arranque automático detetadas (${entries.filter((e) => e.removable).length} removíveis pelo utilizador).`);
      if (process.platform === 'linux') {
        const whoopsie = await runCmd('systemctl', ['is-enabled', 'whoopsie']);
        const apport = await runCmd('systemctl', ['is-enabled', 'apport']);
        log(`Serviços de relatório Ubuntu/Zorin: whoopsie=${whoopsie.stdout.trim() || 'ausente'}, apport=${apport.stdout.trim() || 'ausente'}`);
      }
      return;
    }

    if (step === 'export-html-report') {
      log('A gerar relatório HTML completo de saúde...');
      const health = await getToolkitHealthReport();
      fs.mkdirSync(reportsDir, { recursive: true });
      const fileName = `canivete_relatorio_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.html`;
      reportPath = path.join(reportsDir, fileName);
      const html = `<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><title>Relatório Canivete Suíço — AStrians Nexus</title><style>body{font-family:system-ui,sans-serif;max-width:920px;margin:2rem auto;padding:0 1rem;background:#f7f7f5;color:#141413}h1,h2{margin:0 0 .5rem}section{background:#fff;border:1px solid #ddd;border-radius:8px;padding:1rem;margin:1rem 0}table{width:100%;border-collapse:collapse;font-size:13px}td,th{padding:6px;border-bottom:1px solid #eee;text-align:left}</style></head><body><h1>Relatório de Manutenção & Saúde</h1><p>${escapeHtml(health.timestamp)} • ${escapeHtml(health.hostname)} (${escapeHtml(health.platform)}) • Uptime ${health.uptimeHours}h</p><section><h2>Recursos</h2><p>CPU: ${health.cpuPercent}% • RAM: ${health.ramUsedPercent}% (${health.freeMemGb} GB livres de ${health.totalMemGb} GB) • Updates pendentes: ${health.pendingUpdatesCount}</p></section><section><h2>Discos</h2><table><tr><th>Dispositivo</th><th>Montagem</th><th>Tamanho</th><th>Livre</th><th>Uso</th></tr>${health.disks.map((d) => `<tr><td>${escapeHtml(d.device)}</td><td>${escapeHtml(d.mount)}</td><td>${escapeHtml(d.sizeLabel)}</td><td>${escapeHtml(d.availLabel)}</td><td>${d.usePercent}%</td></tr>`).join('')}</table></section><section><h2>Processos Principais</h2><table><tr><th>PID</th><th>Nome</th><th>CPU</th><th>RAM</th></tr>${health.topProcesses.map((p) => `<tr><td>${p.pid}</td><td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.cpu)}</td><td>${p.memMb} MB</td></tr>`).join('')}</table></section></body></html>`;
      fs.writeFileSync(reportPath, html, 'utf8');
      log(`Relatório HTML guardado em: ${reportPath}`);
    }
  };

  if (action === 'full') {
    title = 'Fluxo Completo Canivete Suíço';
    for (const sub of [
      'cleanup-caches',
      'clear-icon-thumb',
      'flush-dns',
      'optimize-disk',
      'repair-packages-check',
      'privacy-telemetry-audit',
      'export-html-report',
    ]) {
      await execStep(sub);
    }
  } else {
    await execStep(action);
  }

  return {
    ok: true,
    action,
    title,
    logs,
    durationMs: Date.now() - started,
    reportPath,
  };
}
