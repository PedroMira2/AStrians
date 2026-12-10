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
  private readonly legacyMasterKeyPath: string;
  private cache: Record<string, string> = {};

  constructor(userDataDir: string) {
    fs.mkdirSync(userDataDir, { recursive: true });
    this.vaultPath = path.join(userDataDir, 'secrets.vault.json');
    this.masterKeyPath = path.join(userDataDir, 'quarantine.key');
    this.legacyMasterKeyPath = path.join(userDataDir, 'quarantine.key.enc');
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
    let store: VaultStore;
    try {
      store = JSON.parse(fs.readFileSync(this.vaultPath, 'utf8')) as VaultStore;
    } catch {
      this.cache = {};
      return;
    }

    const encryptionAvailable = this.isOsEncryptionAvailable();
    const result: Record<string, string> = {};
    for (const [key, encoded] of Object.entries(store.secrets ?? {})) {
      const buf = Buffer.from(encoded, 'base64');
      if (store.encrypted && encryptionAvailable) {
        result[key] = safeStorage.decryptString(buf);
      } else if (!store.encrypted) {
        const value = buf.toString('utf8');
        if (encryptionAvailable) {
          result[key] = value;
        } else if (
          key === '__quarantine_aes_key' &&
          /^[a-f0-9]{64}$/i.test(value) &&
          !fs.existsSync(this.masterKeyPath)
        ) {
          this.persistQuarantineKey(Buffer.from(value, 'hex'));
        }
      }
    }
    this.cache = result;
    if (!store.encrypted && encryptionAvailable) {
      this.persist();
    }
  }

  private persist(): void {
    const canEncrypt = this.isOsEncryptionAvailable();
    if (!canEncrypt && Object.keys(this.cache).length > 0) {
      throw new Error('O armazenamento seguro do sistema não está disponível; segredos não foram guardados.');
    }
    const encodedSecrets: Record<string, string> = {};
    for (const [key, val] of Object.entries(this.cache)) {
      encodedSecrets[key] = safeStorage.encryptString(val).toString('base64');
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
    if (trimmed && !this.isOsEncryptionAvailable()) {
      throw new Error('Ative o armazenamento seguro do sistema antes de guardar uma chave.');
    }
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

  private persistQuarantineKey(key: Buffer): void {
    const tmp = `${this.masterKeyPath}.tmp`;
    fs.writeFileSync(tmp, key.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.masterKeyPath);
  }

  /**
   * Mantém uma chave AES-256 dedicada à quarentena, separada dos segredos de integração.
   */
  public getOrCreateQuarantineKey(): Buffer {
    const existingHex = this.getSecret('__quarantine_aes_key');
    if (existingHex && existingHex.length === 64) {
      return Buffer.from(existingHex, 'hex');
    }
    if (fs.existsSync(this.masterKeyPath)) {
      try {
        const raw = fs.readFileSync(this.masterKeyPath, 'utf8').trim();
        if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
      } catch {
        // Check the legacy location before generating a replacement.
      }
    }
    if (fs.existsSync(this.legacyMasterKeyPath)) {
      try {
        const raw = fs.readFileSync(this.legacyMasterKeyPath, 'utf8').trim();
        if (/^[a-f0-9]{64}$/i.test(raw)) {
          const legacyKey = Buffer.from(raw, 'hex');
          this.persistQuarantineKey(legacyKey);
          return legacyKey;
        }
      } catch {
        // Regenerate below if neither persisted key can be read.
      }
    }
    const key = crypto.randomBytes(32);
    this.persistQuarantineKey(key);
    return key;
  }
}
