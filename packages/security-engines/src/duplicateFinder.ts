import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DuplicateGroup } from '@nexus/contracts';
import { hashFilesInWorker } from './scanWorker.js';

function hashFileChunk(filePath: string, bytes = 4096): string {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const read = fs.readSync(fd, buf, 0, bytes, 0);
    return crypto.createHash('sha256').update(buf.subarray(0, read)).digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function hashFileFullStream(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

/**
 * Algoritmo completo em 3 fases:
 * 1. Agrupamento por tamanho exato
 * 2. Pré-hash dos primeiros 4KB
 * 3. Hash SHA-256 completo em stream (corrigindo o bug do MeuCCleaner onde hashFileFull nunca era chamado)
 */
export async function findDuplicateFiles(
  rootDir: string,
  minSizeBytes = 50 * 1024,
  onProgress?: (message: string) => void
): Promise<DuplicateGroup[]> {
  const sizeMap = new Map<number, string[]>();
  const ignoredDirs = new Set(['node_modules', '.git', '.venv', 'proc', 'sys', 'dev']);

  function walk(dir: string): void {
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!ignoredDirs.has(entry.name.toLowerCase())) {
            walk(full);
          }
        } else if (entry.isFile()) {
          try {
            const st = fs.statSync(full);
            if (st.size >= minSizeBytes) {
              const bucket = sizeMap.get(st.size) ?? [];
              bucket.push(full);
              sizeMap.set(st.size, bucket);
            }
          } catch {
            // ignore inaccessible file
          }
        }
      }
    } catch {
      // ignore inaccessible folder
    }
  }

  onProgress?.('Fase 1/3: A indexar tamanhos de ficheiros...');
  walk(rootDir);

  const partialGroups: Array<{ size: number; files: string[] }> = [];
  onProgress?.('Fase 2/3: A comparar cabeçalhos (4 KB) em Worker Thread...');

  const chunkCandidates = Array.from(sizeMap.entries())
    .filter(([, files]) => files.length >= 2)
    .flatMap(([, files]) => files);
  const chunkHashes =
    chunkCandidates.length >= 4 ? await hashFilesInWorker(chunkCandidates, 'chunk') : null;

  for (const [size, files] of sizeMap.entries()) {
    if (files.length < 2) continue;
    const chunkMap = new Map<string, string[]>();
    for (const file of files) {
      try {
        const chunkHash = chunkHashes?.[file] ?? hashFileChunk(file);
        const list = chunkMap.get(chunkHash) ?? [];
        list.push(file);
        chunkMap.set(chunkHash, list);
      } catch {
        // ignore read error
      }
    }
    for (const group of chunkMap.values()) {
      if (group.length > 1) {
        partialGroups.push({ size, files: group });
      }
    }
  }

  onProgress?.('Fase 3/3: A calcular SHA-256 completo em Worker Thread...');
  const fullCandidates = partialGroups.flatMap((g) => g.files);
  const fullHashes =
    fullCandidates.length >= 4 ? await hashFilesInWorker(fullCandidates, 'full') : null;

  const duplicates: DuplicateGroup[] = [];
  for (const candidate of partialGroups) {
    const fullMap = new Map<string, string[]>();
    for (const file of candidate.files) {
      try {
        const fullHash = fullHashes?.[file] ?? (await hashFileFullStream(file));
        const list = fullMap.get(fullHash) ?? [];
        list.push(file);
        fullMap.set(fullHash, list);
      } catch {
        // ignore read error
      }
    }
    for (const [sha256, matchedFiles] of fullMap.entries()) {
      if (matchedFiles.length > 1) {
        duplicates.push({
          id: crypto.randomUUID(),
          sizeBytes: candidate.size,
          sha256,
          files: matchedFiles,
        });
      }
    }
  }

  return duplicates.sort((a, b) => b.sizeBytes - a.sizeBytes);
}
