import crypto from 'node:crypto';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import type { ThreatFinding } from '@nexus/contracts';
import { HEURISTIC_PATTERNS, KNOWN_MALWARE_HASHES } from './signatures.js';

const INLINE_HASH_WORKER = `
const { parentPort, workerData } = require('node:worker_threads');
const crypto = require('node:crypto');
const fs = require('node:fs');

async function hashChunk(filePath, bytes) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const read = fs.readSync(fd, buf, 0, bytes, 0);
    return crypto.createHash('sha256').update(buf.subarray(0, read)).digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function hashFull(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

(async () => {
  const out = {};
  for (const filePath of workerData.filePaths) {
    try {
      out[filePath] = workerData.mode === 'chunk'
        ? await hashChunk(filePath, 4096)
        : await hashFull(filePath);
    } catch {
      // skip unreadable file
    }
  }
  parentPort.postMessage(out);
})();
`;

const INLINE_SCAN_WORKER = `
const { parentPort, workerData } = require('node:worker_threads');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const knownHashes = new Set(workerData.knownHashes);
const patterns = workerData.patterns.map((p) => ({
  ...p,
  regex: new RegExp(p.source, p.flags),
}));

function scanOne(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const stats = fs.lstatSync(filePath);
    if (!stats.isFile() || stats.size === 0) return null;
    if (stats.size > 100 * 1024 * 1024) return null;

    const buffer = fs.readFileSync(filePath);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const md5 = crypto.createHash('md5').update(buffer).digest('hex');

    if (knownHashes.has(sha256) || knownHashes.has(md5)) {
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
    for (const rule of patterns) {
      if (rule.regex.test(sampleText)) {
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
    if (/\\.(pdf|docx?|xlsx?|jpg|png|txt)\\.(exe|bat|ps1|vbs|scr|sh)$/i.test(baseName)) {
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
    return null;
  } catch {
    return null;
  }
}

const threats = [];
for (const f of workerData.filePaths) {
  const res = scanOne(f);
  if (res && res.isInfected) threats.push(res);
}
parentPort.postMessage(threats);
`;

function runInlineWorker<T>(code: string, workerData: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(code, { eval: true, workerData });
    let settled = false;
    worker.once('message', (data: T) => {
      settled = true;
      resolve(data);
    });
    worker.once('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    worker.once('exit', (codeExit) => {
      if (!settled) {
        settled = true;
        reject(new Error(`Worker terminou inesperadamente (${codeExit})`));
      }
    });
  });
}

async function hashFilesFallback(filePaths: string[], mode: 'chunk' | 'full'): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const filePath of filePaths) {
    try {
      if (mode === 'chunk') {
        const fd = fs.openSync(filePath, 'r');
        try {
          const buf = Buffer.alloc(4096);
          const read = fs.readSync(fd, buf, 0, 4096, 0);
          out[filePath] = crypto.createHash('sha256').update(buf.subarray(0, read)).digest('hex');
        } finally {
          fs.closeSync(fd);
        }
      } else {
        out[filePath] = await new Promise<string>((resolve, reject) => {
          const hash = crypto.createHash('sha256');
          const stream = fs.createReadStream(filePath);
          stream.on('data', (chunk) => hash.update(chunk));
          stream.on('end', () => resolve(hash.digest('hex')));
          stream.on('error', reject);
        });
      }
    } catch {
      // ignore read failure
    }
  }
  return out;
}

/**
 * Calcula hashes SHA-256 (pré-hash 4 KB ou completo) fora do event loop principal usando Worker Thread.
 */
export async function hashFilesInWorker(
  filePaths: string[],
  mode: 'chunk' | 'full'
): Promise<Record<string, string>> {
  if (filePaths.length === 0) return {};
  try {
    return await runInlineWorker<Record<string, string>>(INLINE_HASH_WORKER, { filePaths, mode });
  } catch {
    return hashFilesFallback(filePaths, mode);
  }
}

/**
 * Executa lote de análise heurística e assinatura SHA-256/MD5 em Worker Thread dedicada.
 */
export async function scanFilesBatchInWorker(filePaths: string[]): Promise<ThreatFinding[]> {
  if (filePaths.length === 0) return [];
  try {
    return await runInlineWorker<ThreatFinding[]>(INLINE_SCAN_WORKER, {
      filePaths,
      knownHashes: Array.from(KNOWN_MALWARE_HASHES),
      patterns: HEURISTIC_PATTERNS.map((r) => ({
        name: r.name,
        severity: r.severity,
        description: r.description,
        source: r.pattern.source,
        flags: r.pattern.flags.replace('g', ''),
      })),
    });
  } catch {
    const threats: ThreatFinding[] = [];
    for (const filePath of filePaths) {
      try {
        if (!fs.existsSync(filePath)) continue;
        const stats = fs.lstatSync(filePath);
        if (!stats.isFile() || stats.size === 0 || stats.size > 100 * 1024 * 1024) continue;
        const buf = fs.readFileSync(filePath);
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        if (KNOWN_MALWARE_HASHES.has(sha256)) {
          threats.push({
            filePath,
            fileName: path.basename(filePath),
            sizeBytes: stats.size,
            sha256,
            isInfected: true,
            threatName: 'Malware:KnownSignature-Hash',
            severity: 'Crítica',
            description: 'Assinatura hash conhecida na base local.',
            detectionType: 'Assinatura Hash',
          });
        }
      } catch {
        // ignore
      }
    }
    return threats;
  }
}
