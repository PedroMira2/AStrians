import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings, HostedProject, RadarReport, SyncStatus } from '@nexus/contracts';
import type { NexusDatabase } from '@nexus/database';

export interface SyncBundlePayload {
  version: 1;
  exportedAt: string;
  settings: AppSettings;
  hostedProjects: Omit<HostedProject, 'status' | 'publicUrl'>[];
  investRuns: RadarReport[];
}

export interface EncryptedBundleEnvelope {
  format: 'nexus-sync-v1';
  saltHex: string;
  ivHex: string;
  tagHex: string;
  ciphertextBase64: string;
}

/**
 * Serviço de Sincronização Multi-Dispositivo:
 * 1. Exportação/Importação cifrada portátil (AES-256-GCM + scrypt) entre Windows e Linux.
 * 2. Push opcional para PocketBase ou Supabase (nunca envia chaves/segredos do SecretsVault).
 */
export class CloudSyncService {
  constructor(private readonly db: NexusDatabase) {}

  public buildBundle(): SyncBundlePayload {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: this.db.getSettings(),
      hostedProjects: this.db.listHostedProjects(),
      investRuns: this.db.listInvestRuns(10),
    };
  }

  public exportEncryptedBundle(targetFilePath: string, passphrase: string): { ok: boolean; filePath: string } {
    if (!passphrase || passphrase.length < 6) {
      throw new Error('A passphrase deve ter pelo menos 6 caracteres.');
    }

    const envelope = this.encryptPayload(this.buildBundle(), passphrase);

    const resolved = path.resolve(targetFilePath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, JSON.stringify(envelope, null, 2), { encoding: 'utf8', mode: 0o600 });
    return { ok: true, filePath: resolved };
  }

  public importEncryptedBundle(
    sourceFilePath: string,
    passphrase: string
  ): { ok: boolean; importedProjects: number; importedReports: number } {
    const raw = fs.readFileSync(path.resolve(sourceFilePath), 'utf8');
    const env = JSON.parse(raw) as EncryptedBundleEnvelope;
    if (env.format !== 'nexus-sync-v1') {
      throw new Error('Formato de pacote de sincronização desconhecido.');
    }

    const key = crypto.scryptSync(passphrase, Buffer.from(env.saltHex, 'hex'), 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(env.ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(env.tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(env.ciphertextBase64, 'base64')),
      decipher.final(),
    ]);

    const bundle = JSON.parse(decrypted.toString('utf8')) as SyncBundlePayload;
    if (bundle.settings) {
      this.db.saveSettings(bundle.settings);
    }

    let importedProjects = 0;
    for (const proj of bundle.hostedProjects ?? []) {
      this.db.upsertHostedProject(proj);
      importedProjects++;
    }

    let importedReports = 0;
    for (const rep of bundle.investRuns ?? []) {
      if (rep.id) {
        this.db.insertInvestRun(rep, rep.id);
        importedReports++;
      }
    }

    return { ok: true, importedProjects, importedReports };
  }

  public getStatus(): SyncStatus {
    return this.db.getSyncStatus();
  }

  public async pushToRemote(
    provider: 'pocketbase' | 'supabase',
    remoteUrl: string,
    authToken: string,
    passphrase: string
  ): Promise<SyncStatus> {
    if (passphrase.length < 12) {
      throw new Error('A passphrase de sincronização remota deve ter pelo menos 12 caracteres.');
    }
    const cleanUrl = remoteUrl.replace(/\/+$/, '');
    if (!cleanUrl.startsWith('https://') && !cleanUrl.startsWith('http://127.0.0.1')) {
      throw new Error('URL remoto deve usar HTTPS (ou 127.0.0.1 para PocketBase local).');
    }

    const bundle = this.buildBundle();
    const encryptedPayload = this.encryptPayload(bundle, passphrase);
    const endpoint =
      provider === 'pocketbase'
        ? `${cleanUrl}/api/collections/nexus_sync/records`
        : `${cleanUrl}/rest/v1/nexus_sync`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (provider === 'supabase') {
      headers.apikey = authToken;
      headers.Authorization = `Bearer ${authToken}`;
      headers.Prefer = 'resolution=merge-duplicates';
    } else if (authToken) {
      headers.Authorization = authToken;
    }

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id: 'primary_workspace',
        payload: encryptedPayload,
        updated_at: bundle.exportedAt,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const status: SyncStatus = {
      provider,
      remoteUrl: cleanUrl,
      lastSyncAt: new Date().toISOString(),
      lastResult: resp.ok ? 'ok' : `HTTP ${resp.status}`,
    };
    this.db.saveSyncStatus(status);
    return status;
  }

  private encryptPayload(payload: SyncBundlePayload, passphrase: string): EncryptedBundleEnvelope {
    const salt = crypto.randomBytes(16);
    const key = crypto.scryptSync(passphrase, salt, 32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return {
      format: 'nexus-sync-v1',
      saltHex: salt.toString('hex'),
      ivHex: iv.toString('hex'),
      tagHex: cipher.getAuthTag().toString('hex'),
      ciphertextBase64: ciphertext.toString('base64'),
    };
  }
}
