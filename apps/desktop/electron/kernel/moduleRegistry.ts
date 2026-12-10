import type { ModuleManifest, ModulePermission } from '@nexus/contracts';
import type { NexusDatabase } from '@nexus/database';

export const BUILTIN_MODULES: ModuleManifest[] = [
  {
    id: 'system-guard',
    name: 'Sistema & Proteção',
    description:
      'Limpeza de caches, Anti-Track, logs de eventos, duplicados SHA-256, Shredder DoD, escudos em tempo real, quarentena AES-256-GCM, updates e inspetor de rede.',
    category: 'system',
    optional: false,
    defaultEnabled: true,
    supportedPlatforms: ['win32', 'linux'],
    permissions: ['fs:read', 'fs:write', 'fs:shred', 'net:local', 'net:external'],
  },
  {
    id: 'toolkit-canivete',
    name: 'Canivete Suíço Pro',
    description:
      'Diagnóstico completo de saúde/bateria, discos SMART & TRIM, programas e drivers, fluidez de rede/DNS, reparação do sistema e relatório HTML.',
    category: 'system',
    optional: false,
    defaultEnabled: true,
    supportedPlatforms: ['win32', 'linux'],
    permissions: ['fs:read', 'fs:write', 'net:local', 'net:external'],
  },
  {
    id: 'cloud-host',
    name: 'Cloud & Dev Host',
    description:
      'Alojamento local multi-site, proxy WAF, túneis Cloudflare, templates de projeto, PocketBase local, AI Debugger, explorador SQLite, editor .env e backups.',
    category: 'dev',
    optional: false,
    defaultEnabled: true,
    supportedPlatforms: ['win32', 'linux'],
    permissions: ['fs:read', 'fs:write', 'net:local', 'net:external', 'sidecar:spawn', 'ai:query'],
  },
  {
    id: 're-studio',
    name: 'Laboratório RE (REA)',
    description: 'Inspeção estática de apps JS/Electron, pacotes .asar e binários PE/ELF.',
    category: 'dev',
    optional: true,
    defaultEnabled: false,
    supportedPlatforms: ['win32', 'linux'],
    permissions: ['fs:read', 'sidecar:spawn'],
  },
  {
    id: 'voice-studio',
    name: 'Estúdio de Voz IA',
    description: 'Clonagem e síntese de voz via sidecar Python autenticado (F5-TTS, Coqui XTTS, ElevenLabs).',
    category: 'extension',
    optional: true,
    defaultEnabled: false,
    supportedPlatforms: ['win32', 'linux'],
    permissions: ['fs:read', 'fs:write', 'net:external', 'sidecar:spawn', 'secrets:read'],
  },
  {
    id: 'radar-invest',
    name: 'RadarInvest Global',
    description: 'Inteligência de mercado EUA/Europa/Brasil B3 com simulador de cenários.',
    category: 'extension',
    optional: true,
    defaultEnabled: false,
    supportedPlatforms: ['win32', 'linux'],
    permissions: ['ai:query', 'net:external'],
  },
  {
    id: 'media-capture',
    name: 'Media Capture (CAPFACE)',
    description: 'Navegador isolado, descarga direta de URLs, extração de media e relatório forense.',
    category: 'extension',
    optional: true,
    defaultEnabled: false,
    supportedPlatforms: ['win32', 'linux'],
    permissions: ['fs:write', 'net:external'],
  },
  {
    id: 'vocalis',
    name: 'Oratória & Vocalis AI',
    description: 'Treino de oratória com gravação de voz, análise de vícios/ritmo, avaliação IA e certificado.',
    category: 'extension',
    optional: true,
    defaultEnabled: false,
    supportedPlatforms: ['win32', 'linux'],
    permissions: ['ai:query'],
  },
];

export class ModuleRegistry {
  constructor(private readonly db: NexusDatabase) {}

  public listModules(): Array<ModuleManifest & { enabled: boolean }> {
    const settings = this.db.getSettings();
    return BUILTIN_MODULES.map((m) => ({
      ...m,
      enabled: m.optional ? (settings.enabledModules[m.id] ?? m.defaultEnabled) : true,
    }));
  }

  public assertPermission(moduleId: string, permission: ModulePermission): void {
    const mod = BUILTIN_MODULES.find((m) => m.id === moduleId);
    if (!mod) {
      throw new Error(`Módulo desconhecido: ${moduleId}`);
    }
    const settings = this.db.getSettings();
    const enabled = mod.optional ? (settings.enabledModules[mod.id] ?? mod.defaultEnabled) : true;
    if (!enabled) {
      throw new Error(`Módulo '${mod.name}' está desativado nas definições.`);
    }
    if (!mod.permissions.includes(permission)) {
      throw new Error(`Módulo '${moduleId}' não tem permissão '${permission}'.`);
    }
  }
}
