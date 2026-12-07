import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { safeStorage } from 'electron';

interface VaultStore {
  encrypted: boolean;
  secrets: Record<string, string>;
}

/**
 * Cofre local de segredos usando safeStorage (DPAPI em Windows / libsecret-kwallet em Linux).
 * Chaves nunca ficam em texto limpo no localStorage nem hardcoded no código.
 */
export class SecretsVault {
  private readonly vaultPath: string;
  private readonly masterKeyPath: string;
  private cache: Record<string, string> = {};

  constructor(userDataDir: string) {
    fs.mkdirSync(userDataDir, { recursive: true });
    this.vaultPath = path.join(userDataDir, 'secrets.vault.json');
    this.masterKeyPath = path.join(userDataDir, 'quarantine.key.enc');
    this.load();
  }

  public isOsEncryptionAvailable(): boolean {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  private load(): void {
    if (!fs.existsSync(this.vaultPath)) {
      this.cache = {};
      return;
    }
    try {
      const store = JSON.parse(fs.readFileSync(this.vaultPath, 'utf8')) as VaultStore;
      const result: Record<string, string> = {};
      for (const [key, encoded] of Object.entries(store.secrets ?? {})) {
        const buf = Buffer.from(encoded, 'base64');
        if (store.encrypted && this.isOsEncryptionAvailable()) {
          result[key] = safeStorage.decryptString(buf);
        } else if (!store.encrypted) {
          result[key] = buf.toString('utf8');
        }
      }
      this.cache = result;
    } catch {
      this.cache = {};
    }
  }

  private persist(): void {
    const canEncrypt = this.isOsEncryptionAvailable();
    const encodedSecrets: Record<string, string> = {};
    for (const [key, val] of Object.entries(this.cache)) {
      if (canEncrypt) {
        encodedSecrets[key] = safeStorage.encryptString(val).toString('base64');
      } else {
        encodedSecrets[key] = Buffer.from(val, 'utf8').toString('base64');
      }
    }
    const payload: VaultStore = { encrypted: canEncrypt, secrets: encodedSecrets };
    const tmp = `${this.vaultPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.vaultPath);
  }

  public getSecret(key: string): string | null {
    return this.cache[key] ?? null;
  }

  public setSecret(key: string, value: string): void {
    const trimmed = value.trim();
    if (!trimmed) {
      delete this.cache[key];
    } else {
      this.cache[key] = trimmed;
    }
    this.persist();
  }

  public listConfiguredKeys(): string[] {
    return Object.keys(this.cache);
  }

  /**
   * Garante uma chave AES-256 dedicada e persistida no Cofre para cifrar a quarentena.
   */
  public getOrCreateQuarantineKey(): Buffer {
    const existingHex = this.getSecret('__quarantine_aes_key');
    if (existingHex && existingHex.length === 64) {
      return Buffer.from(existingHex, 'hex');
    }
    if (fs.existsSync(this.masterKeyPath)) {
      try {
        const raw = fs.readFileSync(this.masterKeyPath, 'utf8').trim();
        if (raw.length === 64) return Buffer.from(raw, 'hex');
      } catch {
        // regenerate below
      }
    }
    const key = crypto.randomBytes(32);
    this.setSecret('__quarantine_aes_key', key.toString('hex'));
    return key;
  }
}
