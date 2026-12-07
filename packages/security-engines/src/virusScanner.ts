import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ScanSummary, ThreatFinding } from '@nexus/contracts';
import { scanFilesBatchInWorker } from './scanWorker.js';
import { HEURISTIC_PATTERNS, KNOWN_MALWARE_HASHES } from './signatures.js';

export function scanSingleFile(filePath: string): ThreatFinding | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const stats = fs.lstatSync(filePath);
    if (!stats.isFile()) return null;

    if (stats.size === 0) {
      return {
        filePath,
        fileName: path.basename(filePath),
        sizeBytes: 0,
        isInfected: false,
      };
    }

    if (stats.size > 100 * 1024 * 1024) {
      return {
        filePath,
        fileName: path.basename(filePath),
        sizeBytes: stats.size,
        isInfected: false,
        skipped: true,
        reason: 'Ficheiro excede 100 MB',
      };
    }

    const buffer = fs.readFileSync(filePath);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const md5 = crypto.createHash('md5').update(buffer).digest('hex');

    if (KNOWN_MALWARE_HASHES.has(sha256) || KNOWN_MALWARE_HASHES.has(md5)) {
      return {
        filePath,
        fileName: path.basename(filePath),
        sizeBytes: stats.size,
        sha256,
        isInfected: true,
        threatName: 'Malware:KnownSignature-Hash',
        severity: 'Crítica',
        description: 'Assinatura hash conhecida na base local.',
        detectionType: 'Assinatura Hash',
      };
    }

    const sampleText = buffer.toString('utf8', 0, Math.min(buffer.length, 512 * 1024));
    for (const rule of HEURISTIC_PATTERNS) {
      if (rule.pattern.test(sampleText)) {
        return {
          filePath,
          fileName: path.basename(filePath),
          sizeBytes: stats.size,
          sha256,
          isInfected: true,
          threatName: rule.name,
          severity: rule.severity,
          description: rule.description,
          detectionType: 'Análise Heurística',
        };
      }
    }

    const baseName = path.basename(filePath).toLowerCase();
    if (/\.(pdf|docx?|xlsx?|jpg|png|txt)\.(exe|bat|ps1|vbs|scr|sh)$/i.test(baseName)) {
      return {
        filePath,
        fileName: path.basename(filePath),
        sizeBytes: stats.size,
        sha256,
        isInfected: true,
        threatName: 'Suspicious:DoubleExtension',
        severity: 'Alta',
        description: 'Ficheiro executável/script camuflado com dupla extensão.',
        detectionType: 'Dupla Extensão',
      };
    }

    return {
      filePath,
      fileName: path.basename(filePath),
      sizeBytes: stats.size,
      sha256,
      isInfected: false,
    };
  } catch (err) {
    return {
      filePath,
      fileName: path.basename(filePath),
      sizeBytes: 0,
      isInfected: false,
      error: (err as Error).message,
    };
  }
}

export async function runDirectoryScan(
  targets: string[],
  maxFiles = 2000,
  onProgress?: (data: { scanned: number; total: number; currentFile: string }) => void,
  isCanceled?: () => boolean
): Promise<ScanSummary> {
  const startedAt = Date.now();
  const files: string[] = [];
  const skipDirs = new Set(['node_modules', '.git', '$recycle.bin', 'system volume information']);

  const collect = (dirPath: string) => {
    if (files.length >= maxFiles) return;
    try {
      if (!fs.existsSync(dirPath)) return;
      const st = fs.lstatSync(dirPath);
      if (st.isFile()) {
        files.push(dirPath);
        return;
      }
      if (!st.isDirectory()) return;
      if (skipDirs.has(path.basename(dirPath).toLowerCase())) return;
      for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
        if (files.length >= maxFiles) break;
        if (entry.isSymbolicLink()) continue;
        const full = path.join(dirPath, entry.name);
        if (entry.isDirectory()) collect(full);
        else if (entry.isFile()) files.push(full);
      }
    } catch {
      // ignore permission errors
    }
  };

  for (const target of targets) {
    collect(target);
  }

  const threats: ThreatFinding[] = [];
  let scanned = 0;

  if (files.length >= 25) {
    const batchSize = 50;
    for (let i = 0; i < files.length; i += batchSize) {
      if (isCanceled?.()) {
        return {
          canceled: true,
          totalFiles: files.length,
          scannedFiles: scanned,
          threats,
          durationMs: Date.now() - startedAt,
        };
      }
      const batch = files.slice(i, i + batchSize);
      const batchThreats = await scanFilesBatchInWorker(batch);
      threats.push(...batchThreats);
      scanned += batch.length;
      onProgress?.({
        scanned,
        total: files.length,
        currentFile: path.basename(batch[batch.length - 1] ?? ''),
      });
    }
    return {
      canceled: false,
      totalFiles: files.length,
      scannedFiles: scanned,
      threats,
      durationMs: Date.now() - startedAt,
    };
  }

  for (const file of files) {
    if (isCanceled?.()) {
      return {
        canceled: true,
        totalFiles: files.length,
        scannedFiles: scanned,
        threats,
        durationMs: Date.now() - startedAt,
      };
    }
    const res = scanSingleFile(file);
    scanned++;
    if (res?.isInfected) threats.push(res);
    if (scanned % 20 === 0 || scanned === files.length) {
      onProgress?.({ scanned, total: files.length, currentFile: path.basename(file) });
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  return {
    canceled: false,
    totalFiles: files.length,
    scannedFiles: scanned,
    threats,
    durationMs: Date.now() - startedAt,
  };
}

export function getDefaultSmartScanPaths(): string[] {
  const home = os.homedir();
  return [path.join(home, 'Downloads'), path.join(home, 'Desktop'), os.tmpdir()].filter((p) => fs.existsSync(p));
}
