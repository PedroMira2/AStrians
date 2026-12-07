import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { CleanResult, CleanTarget, NetworkInspectionResult, NetworkPortResult, PlatformAdapter } from '@nexus/contracts';

function scanDirectoryStats(dirPath: string, maxEntries = 10_000): { sizeBytes: number; fileCount: number } {
  let sizeBytes = 0;
  let fileCount = 0;
  let visited = 0;

  function walk(current: string): void {
    if (visited >= maxEntries) return;
    try {
      if (!fs.existsSync(current)) return;
      const st = fs.lstatSync(current);
      if (st.isFile()) {
        sizeBytes += st.size;
        fileCount++;
        visited++;
      } else if (st.isDirectory()) {
        for (const entry of fs.readdirSync(current)) {
          if (visited >= maxEntries) break;
          walk(path.join(current, entry));
        }
      }
    } catch {
      // ignore permission errors
    }
  }

  walk(dirPath);
  return { sizeBytes, fileCount };
}

export function analyzeCleanTargets(adapter: PlatformAdapter): CleanTarget[] {
  const definitions = [...adapter.getBrowserCacheTargets(), ...adapter.getSystemJunkTargets()];
  return definitions.map((def) => {
    const exists = fs.existsSync(def.path);
    const stats = exists ? scanDirectoryStats(def.path) : { sizeBytes: 0, fileCount: 0 };
    return {
      ...def,
      exists,
      sizeBytes: stats.sizeBytes,
      fileCount: stats.fileCount,
    };
  });
}

export function cleanSelectedTargets(adapter: PlatformAdapter, selectedIds: string[]): CleanResult {
  const allowed = new Map(
    [...adapter.getBrowserCacheTargets(), ...adapter.getSystemJunkTargets()].map((d) => [d.id, d.path])
  );
  let cleanedBytes = 0;
  let cleanedFiles = 0;
  let skippedFiles = 0;
  const errors: string[] = [];

  for (const id of selectedIds) {
    const targetDir = allowed.get(id);
    if (!targetDir || !fs.existsSync(targetDir)) continue;
    try {
      for (const entry of fs.readdirSync(targetDir)) {
        const full = path.join(targetDir, entry);
        try {
          const st = fs.lstatSync(full);
          if (st.isFile()) {
            const sz = st.size;
            fs.unlinkSync(full);
            cleanedBytes += sz;
            cleanedFiles++;
          } else if (st.isDirectory()) {
            const sub = scanDirectoryStats(full, 2000);
            fs.rmSync(full, { recursive: true, force: true });
            cleanedBytes += sub.sizeBytes;
            cleanedFiles += sub.fileCount;
          }
        } catch {
          skippedFiles++;
        }
      }
    } catch (err) {
      errors.push(`${id}: ${(err as Error).message}`);
    }
  }

  return {
    success: errors.length === 0,
    cleanedBytes,
    cleanedFiles,
    skippedFiles,
    errors,
  };
}

function testTcpPort(host: string, port: number, timeoutMs = 500): Promise<'open' | 'closed'> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let status: 'open' | 'closed' = 'closed';
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => {
      status = 'open';
      socket.destroy();
    });
    socket.on('timeout', () => socket.destroy());
    socket.on('error', () => {
      status = 'closed';
    });
    socket.on('close', () => resolve(status));
    socket.connect(port, host);
  });
}

export async function inspectLocalNetwork(adapter: PlatformAdapter): Promise<NetworkInspectionResult> {
  const interfaces = os.networkInterfaces();
  let localIp = '127.0.0.1';
  let netmask = '255.255.255.0';
  let mac = '00:00:00:00:00:00';
  let adapterName = 'Interface Local';

  for (const [name, list] of Object.entries(interfaces)) {
    for (const info of list ?? []) {
      if (info.family === 'IPv4' && !info.internal) {
        localIp = info.address;
        netmask = info.netmask;
        mac = info.mac;
        adapterName = name;
        break;
      }
    }
    if (localIp !== '127.0.0.1') break;
  }

  const gateway = await adapter.getDefaultGateway();
  const portsSpec: Array<{ port: number; name: string; risk: NetworkPortResult['risk']; description: string }> = [
    { port: 21, name: 'FTP', risk: 'Médio', description: 'Transferência sem cifragem' },
    { port: 22, name: 'SSH', risk: 'Baixo', description: 'Shell remoto cifrado' },
    { port: 23, name: 'Telnet', risk: 'Alto', description: 'Acesso remoto em texto limpo' },
    { port: 80, name: 'HTTP', risk: 'Baixo', description: 'Painel web do router' },
    { port: 443, name: 'HTTPS', risk: 'Baixo', description: 'Painel web HTTPS' },
    { port: 445, name: 'SMB', risk: 'Crítico', description: 'Partilha de ficheiros SMB exposta' },
    { port: 3389, name: 'RDP', risk: 'Médio', description: 'Ambiente de trabalho remoto' },
  ];

  const openPorts: NetworkPortResult[] = [];
  const vulnerabilities: NetworkInspectionResult['vulnerabilities'] = [];

  for (const item of portsSpec) {
    const status = await testTcpPort(gateway, item.port);
    if (status === 'open') {
      openPorts.push({ ...item, status });
      if (item.risk === 'Alto' || item.risk === 'Crítico') {
        vulnerabilities.push({
          title: `Porta ${item.port} (${item.name}) aberta no Gateway`,
          severity: item.risk,
          description: item.description,
        });
      }
    }
  }

  let score = 100;
  if (vulnerabilities.some((v) => v.severity === 'Crítico')) score -= 35;
  if (vulnerabilities.some((v) => v.severity === 'Alto')) score -= 20;
  if (openPorts.some((p) => p.risk === 'Médio')) score -= 10;

  return {
    success: true,
    adapterName,
    localIp,
    gateway,
    netmask,
    mac,
    score: Math.max(score, 40),
    isSecure: vulnerabilities.length === 0,
    openPorts,
    vulnerabilities,
    timestamp: new Date().toISOString(),
  };
}
