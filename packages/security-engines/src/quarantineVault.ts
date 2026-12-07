import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { QuarantineItem } from '@nexus/contracts';
import type { NexusDatabase } from '@nexus/database';

const HEADER_MAGIC = Buffer.from('NXV1'); // 4 bytes

/**
 * Cofre de Quarentena cifrado com AES-256-GCM (substitui o XOR 0xA5 legado do MeuAvast).
 */
export class QuarantineVault {
  private readonly vaultDir: string;

  constructor(
    userDataDir: string,
    private readonly db: NexusDatabase,
    private readonly getAesKey: () => Buffer
  ) {
    this.vaultDir = path.join(userDataDir, 'quarantine');
    fs.mkdirSync(this.vaultDir, { recursive: true });
  }

  public listItems(): QuarantineItem[] {
    return this.db.listQuarantineItems();
  }

  public quarantineFile(
    targetPath: string,
    threatInfo: { name?: string; severity?: string; description?: string } = {}
  ): { success: boolean; item?: QuarantineItem; error?: string } {
    try {
      if (!fs.existsSync(targetPath)) {
        return { success: false, error: `Ficheiro não encontrado: ${targetPath}` };
      }
      const stat = fs.lstatSync(targetPath);
      if (!stat.isFile()) {
        return { success: false, error: 'Apenas ficheiros individuais podem ir para quarentena.' };
      }

      const plaintext = fs.readFileSync(targetPath);
      const sha256 = crypto.createHash('sha256').update(plaintext).digest('hex');

      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', this.getAesKey(), iv);
      const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      const tag = cipher.getAuthTag();
      const packed = Buffer.concat([HEADER_MAGIC, iv, tag, ciphertext]);

      const id = crypto.randomUUID();
      const vaultFileName = `${id}.vault`;
      const vaultPath = path.join(this.vaultDir, vaultFileName);
      fs.writeFileSync(vaultPath, packed, { mode: 0o600 });
      fs.unlinkSync(targetPath);

      const item: QuarantineItem = {
        id,
        fileName: path.basename(targetPath),
        originalPath: targetPath,
        vaultFileName,
        threatName: threatInfo.name ?? 'Heuristic:Suspicious-Item',
        severity: threatInfo.severity ?? 'Média',
        description: threatInfo.description ?? 'Ficheiro isolado pelo utilizador ou scanner.',
        sha256,
        fileSize: stat.size,
        quarantinedAt: new Date().toISOString(),
      };

      this.db.insertQuarantineItem(item);
      return { success: true, item };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  public restoreFile(id: string): { success: boolean; item?: QuarantineItem; error?: string } {
    try {
      const item = this.db.listQuarantineItems().find((i) => i.id === id);
      if (!item) return { success: false, error: 'Item não encontrado na quarentena.' };

      const vaultPath = path.join(this.vaultDir, item.vaultFileName);
      if (!fs.existsSync(vaultPath)) {
        return { success: false, error: 'Ficheiro encriptado não encontrado no disco.' };
      }

      const packed = fs.readFileSync(vaultPath);
      if (packed.length < 32 || !packed.subarray(0, 4).equals(HEADER_MAGIC)) {
        return { success: false, error: 'Formato de cofre inválido.' };
      }

      const iv = packed.subarray(4, 16);
      const tag = packed.subarray(16, 32);
      const ciphertext = packed.subarray(32);

      const decipher = crypto.createDecipheriv('aes-256-gcm', this.getAesKey(), iv);
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

      fs.mkdirSync(path.dirname(item.originalPath), { recursive: true });
      fs.writeFileSync(item.originalPath, plaintext);
      fs.unlinkSync(vaultPath);
      this.db.deleteQuarantineItem(id);

      return { success: true, item };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  public deletePermanently(id: string): { success: boolean; error?: string } {
    try {
      const item = this.db.listQuarantineItems().find((i) => i.id === id);
      if (!item) return { success: false, error: 'Item não encontrado na quarentena.' };

      const vaultPath = path.join(this.vaultDir, item.vaultFileName);
      if (fs.existsSync(vaultPath)) {
        const len = fs.statSync(vaultPath).size;
        fs.writeFileSync(vaultPath, Buffer.alloc(len, 0));
        fs.unlinkSync(vaultPath);
      }
      this.db.deleteQuarantineItem(id);
      return { success: true };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }
}
