import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ShredProgress, ShredResult } from '@nexus/contracts';

/**
 * Destruidor de Ficheiros multiplataforma (Windows & Linux) seguindo DoD 5220.22-M (3 passes).
 */
export function shredFile(targetPath: string, onProgress?: (progress: ShredProgress) => void): ShredResult {
  try {
    if (!fs.existsSync(targetPath)) {
      return { success: false, error: `Ficheiro não encontrado: ${targetPath}` };
    }
    const stat = fs.lstatSync(targetPath);
    if (!stat.isFile()) {
      return { success: false, error: 'Apenas ficheiros regulares individuais podem ser destruídos.' };
    }

    const fileSize = stat.size;
    const chunkSize = 64 * 1024;
    const zeroChunk = Buffer.alloc(chunkSize, 0x00);
    const oneChunk = Buffer.alloc(chunkSize, 0xff);

    const fd = fs.openSync(targetPath, 'r+');
    try {
      const overwritePass = (pass: number, message: string, getChunk: (len: number) => Buffer) => {
        onProgress?.({ pass, totalPasses: 3, percent: Math.round((pass / 3) * 90), message });
        let offset = 0;
        while (offset < fileSize) {
          const toWrite = Math.min(chunkSize, fileSize - offset);
          fs.writeSync(fd, getChunk(toWrite), 0, toWrite, offset);
          offset += toWrite;
        }
        fs.fsyncSync(fd);
      };

      overwritePass(1, 'Passe 1/3: Sobrescrita com zeros (0x00)...', () => zeroChunk);
      overwritePass(2, 'Passe 2/3: Sobrescrita com uns (0xFF)...', () => oneChunk);
      overwritePass(3, 'Passe 3/3: Sobrescrita com bytes aleatórios...', (len) => crypto.randomBytes(len));

      fs.ftruncateSync(fd, 0);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }

    const randomName = path.join(path.dirname(targetPath), `${crypto.randomBytes(16).toString('hex')}.tmp`);
    fs.renameSync(targetPath, randomName);
    fs.unlinkSync(randomName);

    onProgress?.({ pass: 3, totalPasses: 3, percent: 100, message: 'Ficheiro destruído permanentemente.' });
    return { success: true, fileName: path.basename(targetPath), sizeBytes: fileSize };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
}
