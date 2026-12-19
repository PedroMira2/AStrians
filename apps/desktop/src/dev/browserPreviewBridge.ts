import type {
  AppSettings,
  AuditLogEntry,
  HostedProject,
  ModuleManifest,
  ShieldStatus,
  SystemStats,
  TaskRecord,
} from '@nexus/contracts';
import type { NexusApi } from '../../electron/preload.js';

/**
 * Installs a rich, stateful preview bridge for `window.nexus` when the renderer
 * is opened in a regular browser during development (outside Electron).
 * Never imported in production builds.
 */
export function installBrowserPreviewBridge(): void {
  if (typeof window === 'undefined') return;
  const win = window as Window & { nexus?: NexusApi };
  if (win.nexus) return;

  const params = new URLSearchParams(win.location.search);
  const onboardingPreview = params.get('onboarding') === '1';
  const requestedTab = params.get('tab');
  if (requestedTab) {
    try {
      win.localStorage.setItem('nx-tab', requestedTab);
    } catch {
      // ignore storage failure in preview
    }
  }

  let cpuTick = 0;
  let settings: AppSettings = {
    theme: 'dark',
    enabledModules: {
      'system-guard': true,
      'toolkit-canivete': true,
      'cloud-host': true,
      're-studio': true,
      'voice-studio': true,
      'media-capture': true,
      vocalis: true,
    },
    hasCompletedOnboarding: !onboardingPreview,
    ollamaUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'llama3.2:latest',
    geminiModel: 'gemini-2.5-flash',
    discordWebhook: '',
    notificationsEnabled: true,
    antiSleep: true,
    minimizeToTray: true,
    hostAutoRestart: true,
    autoCheckUpdates: true,
    vocalisCompletedIds: [1, 3, 5],
  };

  const modules: Array<ModuleManifest & { enabled: boolean }> = [
    {
      id: 'system-guard',
      name: 'Sistema & Proteção',
      description: 'Higiene multiplataforma, escudos em tempo real, quarentena AES-256-GCM e shredder DoD.',
      category: 'system',
      optional: false,
      defaultEnabled: true,
      supportedPlatforms: ['linux', 'win32'],
      permissions: ['fs:read', 'fs:write', 'fs:shred'],
      enabled: true,
    },
    {
      id: 'toolkit-canivete',
      name: 'Canivete Suíço Pro',
      description: 'Telemetria de hardware, discos SMART, diagnóstico DNS/rede e inventário de drivers.',
      category: 'system',
      optional: false,
      defaultEnabled: true,
      supportedPlatforms: ['linux', 'win32'],
      permissions: ['fs:read', 'net:local'],
      enabled: true,
    },
    {
      id: 'cloud-host',
      name: 'Cloud & Dev Host',
      description: 'Alojamento local com WAF integrado, túneis Cloudflare, PocketBase, .env e backups.',
      category: 'dev',
      optional: false,
      defaultEnabled: true,
      supportedPlatforms: ['linux', 'win32'],
      permissions: ['fs:read', 'fs:write', 'net:local'],
      enabled: true,
    },
    {
      id: 're-studio',
      name: 'Laboratório RE (REA Studio)',
      description: 'Inspeção estática de aplicações Electron/JS, artefactos .asar e binários PE/ELF.',
      category: 'extension',
      optional: true,
      defaultEnabled: false,
      supportedPlatforms: ['linux', 'win32'],
      permissions: ['fs:read'],
      enabled: true,
    },
    {
      id: 'voice-studio',
      name: 'Estúdio de Voz IA',
      description: 'Clonagem e síntese neural de voz via sidecar Python isolado (F5-TTS, XTTS v2, ElevenLabs).',
      category: 'extension',
      optional: true,
      defaultEnabled: false,
      supportedPlatforms: ['linux', 'win32'],
      permissions: ['sidecar:spawn', 'secrets:read'],
      enabled: true,
    },
    {
      id: 'media-capture',
      name: 'Media Capture (CAPFACE)',
      description: 'Navegador isolado para captura em resolução máxima e pós-processamento FFmpeg.',
      category: 'extension',
      optional: true,
      defaultEnabled: false,
      supportedPlatforms: ['linux', 'win32'],
      permissions: ['fs:write', 'net:external'],
      enabled: true,
    },
    {
      id: 'vocalis',
      name: 'Vocalis AI',
      description: 'Treino executivo de oratória com análise acústica ao vivo, deteção de vícios e tutor IA.',
      category: 'extension',
      optional: true,
      defaultEnabled: false,
      supportedPlatforms: ['linux', 'win32'],
      permissions: ['ai:query'],
      enabled: true,
    },
  ];

  let projects: HostedProject[] = [
    {
      id: 'proj-api',
      name: 'astrians-edge-gateway',
      projectPath: '/home/pedromira/Projetos/edge-gateway',
      type: 'node-api',
      typeName: 'Node API',
      buildRequired: true,
      buildCommand: 'npm run build',
      hasBackend: true,
      backendEntry: 'dist/server.js',
      packageScripts: { dev: 'tsx watch src/server.ts', build: 'tsc' },
      port: 4100,
      backendPort: 4101,
      status: 'running',
      publicUrl: 'https://edge-demo.trycloudflare.com',
      createdAt: '2026-12-10T09:15:00Z',
    },
    {
      id: 'proj-portal',
      name: 'nexus-telemetry-portal',
      projectPath: '/home/pedromira/Projetos/telemetry-portal',
      type: 'vite-react',
      typeName: 'Vite + React',
      buildRequired: true,
      buildCommand: 'npm run build',
      hasBackend: false,
      backendEntry: null,
      packageScripts: { dev: 'vite', build: 'vite build' },
      port: 4120,
      backendPort: 0,
      status: 'running',
      publicUrl: null,
      createdAt: '2026-12-11T14:22:00Z',
    },
    {
      id: 'proj-docs',
      name: 'astral-design-docs',
      projectPath: '/home/pedromira/Projetos/astral-docs',
      type: 'static',
      typeName: 'Static Site',
      buildRequired: false,
      buildCommand: null,
      hasBackend: false,
      backendEntry: null,
      packageScripts: {},
      port: 4150,
      backendPort: 0,
      status: 'running',
      publicUrl: null,
      createdAt: '2026-12-12T11:05:00Z',
    },
    {
      id: 'proj-sandbox',
      name: 'ml-inference-worker',
      projectPath: '/home/pedromira/Projetos/ml-worker',
      type: 'fullstack',
      typeName: 'Fullstack',
      buildRequired: true,
      buildCommand: 'npm run build',
      hasBackend: true,
      backendEntry: 'server/index.mjs',
      packageScripts: { build: 'vite build' },
      port: 4180,
      backendPort: 4181,
      status: 'idle',
      publicUrl: null,
      createdAt: '2026-12-13T17:40:00Z',
    },
  ];

  const tasks: TaskRecord[] = [
    {
      id: 'tsk-1',
      moduleId: 'cloud-host',
      title: 'Monitorização HTTP 24/7 — 3 endpoints ativos',
      status: 'running',
      progress: 68,
      message: 'Latência média 11 ms • WAF sem anomalias',
      createdAt: '2026-12-14T10:08:00Z',
      updatedAt: '2026-12-14T10:11:00Z',
    },
    {
      id: 'tsk-2',
      moduleId: 'system-guard',
      title: 'Análise heurística em Downloads & Temp',
      status: 'completed',
      progress: 100,
      message: '1 428 ficheiros verificados em 412 ms • 0 ameaças',
      createdAt: '2026-12-14T09:50:00Z',
      updatedAt: '2026-12-14T09:51:00Z',
    },
  ];

  let auditLogs: AuditLogEntry[] = [
    {
      id: 1,
      moduleId: 'system-guard',
      action: 'Escudos em tempo real sincronizados',
      severity: 'info',
      details: 'Base v2026.12.14 (14 820 regras) ativa em ~/Downloads e ~/Desktop',
      createdAt: '2026-12-14T10:10:12Z',
    },
    {
      id: 2,
      moduleId: 'cloud-host',
      action: 'Healthcheck WAF aprovado',
      severity: 'info',
      details: 'astrians-edge-gateway (:4100) respondeu HTTP 200 em 9 ms',
      createdAt: '2026-12-14T10:06:40Z',
    },
    {
      id: 4,
      moduleId: 'system-guard',
      action: 'Tentativa de script suspeito bloqueada',
      severity: 'warning',
      details: 'Heurística de dupla extensão intercetada em /tmp/invoice_preview.pdf.sh',
      createdAt: '2026-12-14T08:45:03Z',
    },
  ];

  let shields: ShieldStatus = {
    fileShield: true,
    webShield: true,
    behaviorShield: true,
    watchedPaths: ['/home/pedromira/Downloads', '/home/pedromira/Desktop', '/tmp'],
    blockedCount: 3,
    signaturesCount: 14820,
    signaturesVersion: 'v2026.12.14',
  };

  let cleanTargets = [
    {
      id: 'sys-tmp',
      name: 'Temporários de Sessão Linux (/tmp)',
      path: '/tmp/astrians-session-cache',
      category: 'Sistema' as const,
      exists: true,
      sizeBytes: 184 * 1024 * 1024,
      fileCount: 312,
    },
    {
      id: 'browser-chrome',
      name: 'Cache de GPU & Code Cache (Chromium)',
      path: '/home/pedromira/.cache/google-chrome/Default/Cache',
      category: 'Navegadores' as const,
      exists: true,
      sizeBytes: 428 * 1024 * 1024,
      fileCount: 1940,
    },
    {
      id: 'logs-journal',
      name: 'Logs Rotacionados de Aplicações',
      path: '/home/pedromira/.local/state/nexus/logs',
      category: 'Logs' as const,
      exists: true,
      sizeBytes: 62 * 1024 * 1024,
      fileCount: 48,
    },
    {
      id: 'cache-npm',
      name: 'Artefactos de Build & Thumbnails',
      path: '/home/pedromira/.cache/thumbnails',
      category: 'Cache' as const,
      exists: true,
      sizeBytes: 118 * 1024 * 1024,
      fileCount: 684,
    },
  ];

  let quarantine = [
    {
      id: 'q-1',
      fileName: 'invoice_preview.pdf.sh',
      originalPath: '/home/pedromira/Downloads/invoice_preview.pdf.sh',
      vaultFileName: 'q-8f22a9.enc',
      threatName: 'Heuristic.DoubleExtension.ShellDropper',
      severity: 'Alta',
      description: 'Executável disfarçado de documento PDF.',
      sha256: '4a9f82c1d00e7b11938a4f23c1093d812e9f0183a71bc0019283746556473829',
      fileSize: 18432,
      quarantinedAt: '2026-12-14T08:45:03Z',
    },
  ];


  const envMap = new Map<string, Array<{ key: string; value: string }>>([
    [
      '/home/pedromira/Projetos/edge-gateway',
      [
        { key: 'NODE_ENV', value: 'production' },
        { key: 'PORT', value: '4100' },
        { key: 'WAF_RATE_LIMIT', value: '120' },
      ],
    ],
    [
      '/home/pedromira/Projetos/telemetry-portal',
      [
        { key: 'VITE_API_ORIGIN', value: 'http://127.0.0.1:4100' },
        { key: 'VITE_APP_NAME', value: 'Telemetry Portal' },
      ],
    ],
  ]);

  const voiceHistory = [
    {
      id: 'v-1',
      engine: 'f5' as const,
      voiceName: 'Locução Executiva PT',
      textPreview: 'Bem-vindo ao resumo operacional do AStrians Nexus para esta manhã.',
      fileName: 'briefing-matinal-f5.wav',
      filePath: '/home/pedromira/Downloads/Nexus_Voice/briefing-matinal-f5.wav',
      sizeBytes: 348 * 1024,
      createdAt: '2026-12-14T08:20:00Z',
    },
    {
      id: 'v-2',
      engine: 'elevenlabs' as const,
      voiceName: 'Narrador Studio',
      textPreview: 'Relatório de telemetria concluído com zero incidentes críticos.',
      fileName: 'relatorio-studio-v2.mp3',
      filePath: '/home/pedromira/Downloads/Nexus_Voice/relatorio-studio-v2.mp3',
      sizeBytes: 214 * 1024,
      createdAt: '2026-12-13T19:12:00Z',
    },
  ];

  const captures = [
    {
      id: 'cap-1',
      sourceUrl: 'https://example.org/showcase-4k',
      author: 'Atelier Design Archive',
      destinationDir: '/home/pedromira/Downloads/Nexus_Media_Captures/atelier-archive',
      imageCount: 6,
      videoCount: 1,
      createdAt: '2026-12-14T09:12:00Z',
    },
    {
      id: 'cap-2',
      sourceUrl: 'https://example.org/keynote-clip',
      author: 'Engineering Keynote',
      destinationDir: '/home/pedromira/Downloads/Nexus_Media_Captures/engineering-keynote',
      imageCount: 2,
      videoCount: 2,
      createdAt: '2026-12-13T16:40:00Z',
    },
  ];

  const jobs = [
    {
      id: 'host_health_monitor',
      moduleId: 'cloud-host',
      name: 'Cloud Host — Monitorização 24/7 & Auto-Restart',
      intervalMinutes: 1,
      enabled: true,
      lastRunAt: '2026-12-14T10:10:00Z',
      lastStatus: 'ok',
    },
    {
      id: 'system_cache_cleanup',
      moduleId: 'system-guard',
      name: 'System Guard — Limpeza Segura de Caches & Órfãos',
      intervalMinutes: 10080,
      enabled: false,
      lastRunAt: null,
      lastStatus: null,
    },
    {
      id: 'downloads_security_audit',
      moduleId: 'system-guard',
      name: 'System Guard — Verificação Rápida em Downloads',
      intervalMinutes: 1440,
      enabled: true,
      lastRunAt: '2026-12-14T08:00:00Z',
      lastStatus: 'ok',
    },
  ];

  const backups = [
    {
      id: 'bk-1',
      projectName: 'astrians-edge-gateway',
      fileName: 'astrians-edge-gateway-2026-12-14.tar.gz',
      filePath: '/home/pedromira/.config/astrians-nexus/backups/astrians-edge-gateway-2026-12-14.tar.gz',
      sizeBytes: 2_480_128,
      createdAt: '2026-12-14T07:30:00Z',
    },
  ];

  const noopUnsub = () => () => {};

  const api: NexusApi = {
    getSystemStats: async (): Promise<SystemStats> => {
      cpuTick += 1;
      const cpu = Math.round(22 + Math.sin(cpuTick * 0.7) * 8 + (cpuTick % 3) * 2);
      const mem = Math.round(44 + Math.cos(cpuTick * 0.4) * 3);
      const total = 64 * 1024 ** 3;
      const free = Math.round(total * (1 - mem / 100));
      return {
        platform: 'linux',
        arch: 'x64',
        hostname: 'astrians-atelier',
        uptimeSeconds: 18420 + cpuTick,
        cpuUsagePercent: cpu,
        cpuModel: 'AMD Ryzen 9 7950X 16-Core',
        cpuCores: 16,
        totalMemBytes: total,
        freeMemBytes: free,
        usedMemPercent: mem,
        localIp: '192.168.1.42',
        loadAvg1m: Number((1.12 + Math.sin(cpuTick * 0.5) * 0.25).toFixed(2)),
        netRxBytesPerSec: Math.round(145000 + Math.abs(Math.sin(cpuTick * 0.9)) * 320000),
        netTxBytesPerSec: Math.round(42000 + Math.abs(Math.cos(cpuTick * 0.6)) * 95000),
        diskFreeBytes: 588 * 1024 ** 3,
        diskTotalBytes: 1000 * 1024 ** 3,
        topProcesses: [
          { pid: 4120, name: 'electron', cpuPercent: Number((cpu * 0.32).toFixed(1)), memPercent: 3.4 },
          { pid: 4188, name: 'node', cpuPercent: Number((cpu * 0.24).toFixed(1)), memPercent: 2.1 },
          { pid: 2210, name: 'ollama', cpuPercent: Number((cpu * 0.18).toFixed(1)), memPercent: 6.8 },
          { pid: 1804, name: 'chrome', cpuPercent: Number((cpu * 0.14).toFixed(1)), memPercent: 4.2 },
          { pid: 902, name: 'Xwayland', cpuPercent: 1.2, memPercent: 0.9 },
        ],
      };
    },
    getModules: async () => modules.map((m) => ({ ...m, enabled: m.optional ? Boolean(settings.enabledModules[m.id]) : true })),
    getTasks: async () => tasks,
    getAuditLogs: async () => auditLogs,
    clearAuditLogs: async () => {
      auditLogs = [];
      return { success: true };
    },
    exportSupportBundle: async () => ({
      ok: true,
      filePath: '/home/pedromira/Downloads/astrians-nexus-support.json',
    }),
    getSettings: async () => settings,
    saveSettings: async (next) => {
      settings = {
        ...settings,
        ...next,
        enabledModules: {
          ...settings.enabledModules,
          ...(next.enabledModules ?? {}),
        },
      };
      return settings;
    },
    vaultStatus: async () => ({
      osEncryptionAvailable: true,
      configuredKeys: ['GEMINI_API_KEY', 'GITHUB_UPDATE_TOKEN'],
    }),
    vaultSetSecret: async () => ({ success: true }),
    askAI: async (req) => ({
      ok: true,
      providerUsed: 'gemini',
      model: settings.geminiModel,
      text: `Diagnóstico Astral Core para "${req.prompt.slice(0, 72)}":\n\n• Estado Geral: Sistema estável com 3 serviços locais ativos (:4100, :4120, :4150) e latência média de 11 ms.\n• Memória & CPU: Folga térmica confortável (~56% de RAM livre); zero contenção de disco NVMe.\n• Recomendação: Manter auto-restart ativo e executar verificação semanal de pacotes APT/Flatpak.`,
    }),
    previewLegacyMigration: async () => ({
      rootDir: '/home/pedromira/Projetos',
      sources: [
        { id: 'astrians-projects', label: 'AStriansBase — Projetos Alojados', filePath: '/home/pedromira/Projetos/AStriansBase/astrians-projects.json', exists: true, itemCount: 4 },
        { id: 'meuccleaner-history', label: 'MeuCCleaner — Histórico de Segurança', filePath: '/home/pedromira/Projetos/MeuCCleaner/security-history.json', exists: true, itemCount: 12 },
      ],
    }),
    runLegacyMigration: async () => ({
      success: true,
      importedProjects: 2,
      importedAuditLogs: 14,
      importedQuarantine: 0,
      errors: [],
    }),
    selectFile: async () => '/home/pedromira/Downloads/amostra-voz.wav',
    selectFolder: async () => '/home/pedromira/Projetos/novo-servico',
    openExternalUrl: async () => true,
    analyzeCleanTargets: async () => cleanTargets,
    cleanTargets: async (ids) => {
      const removed = cleanTargets.filter((t) => ids.includes(t.id));
      const cleanedBytes = removed.reduce((acc, t) => acc + t.sizeBytes, 0);
      const cleanedFiles = removed.reduce((acc, t) => acc + t.fileCount, 0);
      cleanTargets = cleanTargets.map((t) => (ids.includes(t.id) ? { ...t, sizeBytes: 0, fileCount: 0 } : t));
      return { success: true, cleanedBytes, cleanedFiles, skippedFiles: 0, errors: [] };
    },
    findDuplicates: async () => [
      {
        id: 'dup-1',
        sizeBytes: 14_620_000,
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        files: [
          '/home/pedromira/Downloads/dataset-v2.tar.zst',
          '/home/pedromira/Downloads/Cópia de dataset-v2.tar.zst',
        ],
      },
    ],
    deleteFile: async () => ({ success: true }),
    shredFile: async (filePath) => ({
      success: true,
      fileName: filePath.split('/').pop() ?? 'ficheiro.bin',
      sizeBytes: 4096,
    }),
    runScan: async () => ({
      canceled: false,
      totalFiles: 1428,
      scannedFiles: 1428,
      threats: [],
      durationMs: 394,
    }),
    cancelScan: async () => true,
    inspectNetwork: async () => ({
      success: true,
      adapterName: 'enp6s0 (2.5GbE)',
      localIp: '192.168.1.42',
      gateway: '192.168.1.1',
      netmask: '255.255.255.0',
      mac: '74:56:3c:88:1a:90',
      score: 94,
      isSecure: true,
      openPorts: [],
      vulnerabilities: [],
      timestamp: new Date().toISOString(),
    }),
    listQuarantine: async () => quarantine,
    quarantineFile: async () => ({ success: true }),
    restoreQuarantine: async (id) => {
      quarantine = quarantine.filter((q) => q.id !== id);
      return { success: true };
    },
    deleteQuarantine: async (id) => {
      quarantine = quarantine.filter((q) => q.id !== id);
      return { success: true };
    },
    listAutostart: async () => [
      { name: 'AStrians Nexus Tray', command: '/usr/bin/astrians-nexus --tray', location: 'XDG Autostart', removable: true },
      { name: 'PipeWire Audio Daemon', command: '/usr/bin/pipewire', location: 'systemd-user', removable: false },
    ],
    removeAutostart: async () => ({ success: true }),
    emptyTrash: async () => ({ success: true }),
    listHostedProjects: async () => projects,
    addHostedProject: async (folderPath) => {
      const name = folderPath.split('/').pop() || 'novo-projeto';
      const created: HostedProject = {
        id: `proj-${Date.now()}`,
        name,
        projectPath: folderPath,
        type: 'static',
        typeName: 'Static Site',
        buildRequired: false,
        buildCommand: null,
        hasBackend: false,
        backendEntry: null,
        packageScripts: {},
        port: 4190,
        backendPort: 0,
        status: 'idle',
        publicUrl: null,
        createdAt: new Date().toISOString(),
      };
      projects = [...projects, created];
      return created;
    },
    removeHostedProject: async (id) => {
      projects = projects.filter((p) => p.id !== id);
      return { success: true };
    },
    startHostedProject: async (id) => {
      projects = projects.map((p) => (p.id === id ? { ...p, status: 'running' } : p));
      return { success: true };
    },
    stopHostedProject: async (id) => {
      projects = projects.map((p) => (p.id === id ? { ...p, status: 'idle' } : p));
      return { success: true };
    },
    buildHostedProject: async () => ({ success: true, durationMs: 842 }),
    getHostMetrics: async () => ({
      totalRequests: 18420,
      totalErrors: 55,
      errorRatePercent: 0.3,
      avgLatencyMs: 11,
      statusCounts: { '2xx': 17120, '3xx': 980, '4xx': 265, '5xx': 55 },
      topEndpoints: [{ path: '/api/health', count: 4820 }],
      recentRequests: [],
    }),
    readProjectEnv: async (projectPath) => envMap.get(projectPath) ?? [{ key: 'PORT', value: '4150' }],
    writeProjectEnv: async (projectPath, pairs) => {
      envMap.set(projectPath, pairs);
      return { success: true };
    },
    listBackups: async () => backups,
    verifyBackup: async () => ({ success: true as const, entryCount: 142 }),
    restoreBackup: async (_id, destinationParent) => ({
      success: true as const,
      restorePath: `${destinationParent}/restored-snapshot`,
      entryCount: 142,
    }),
    createBackup: async (projectPath, projectName) => ({
      id: `bk-${Date.now()}`,
      projectName,
      fileName: `${projectName}-snapshot.tar.gz`,
      filePath: `${projectPath}.tar.gz`,
      sizeBytes: 1_940_000,
      createdAt: new Date().toISOString(),
    }),
    deleteBackup: async () => ({ success: true }),
    onTaskUpdated: noopUnsub,
    onHostLog: noopUnsub,
    onAuditLogged: noopUnsub,
    reStatus: async () => ({
      available: true,
      reaRootPath: '/home/pedromira/Projetos/reaproject',
    }),
    reRun: async (command, targetPath) => ({
      ok: true,
      command,
      targetPath,
      reaRootPath: '/home/pedromira/Projetos/reaproject',
      stdout: '',
      stderr: '',
      parsedJson: {
        engine: 'reaproject v6.4.0',
        command,
        target: targetPath ?? 'environment-doctor',
        securityAudit: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          cspPolicy: "default-src 'self'",
        },
        entropyScore: 5.82,
        findings: 0,
      },
      durationMs: 148,
    }),
    voiceStatus: async () => ({
      running: true,
      dependencies: { gradio_client: true, elevenlabs: true },
      secrets: { elevenlabsConfigured: true },
    }),
    voiceEnvStatus: async () => ({
      pythonAvailable: true,
      venvReady: true,
      venvPythonPath: '/home/pedromira/.local/share/astrians-nexus/voice-venv/bin/python',
      sidecarScriptPath: 'sidecars/voice-python/server.py',
      requirementsPath: 'sidecars/voice-python/requirements.txt',
    }),
    voiceSetupVenv: async () => ({ ok: true }),
    vocalisTranscribe: async () => ({
      ok: true,
      text: 'A nossa arquitetura garante baixa latência porque isola os módulos críticos no núcleo local.',
      engine: 'faster-whisper',
    }),
    voiceList: async () => voiceHistory,
    voiceReadAudio: async () => ({ ok: true, dataUrl: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=' }),
    voiceDelete: async () => ({ ok: true }),
    voiceSynthesize: async () => ({ ok: true, record: voiceHistory[0] }),
    schedulerList: async () => jobs,
    schedulerToggle: async (id, enabled) => {
      const target = jobs.find((j) => j.id === id) ?? null;
      if (target) target.enabled = enabled;
      return target;
    },
    schedulerUpdate: async (id, patch) => {
      const target = jobs.find((j) => j.id === id) ?? null;
      if (target && patch.intervalMinutes) target.intervalMinutes = patch.intervalMinutes;
      return target;
    },
    schedulerRunNow: async () => ({ ok: true }),
    reportsOverview: async () => ({
      summary: {
        auditLogsCount: 128,
        tasksCount: 42,
        investRunsCount: 9,
        mediaCapturesCount: 14,
        backupsCount: 6,
        quarantineCount: quarantine.length,
        scheduledJobsCount: 4,
      },
      files: [
        {
          name: 'relatorio-saude-sistema-2026-12-14.html',
          path: '/home/pedromira/Downloads/Nexus_Relatorios/relatorio-saude-sistema-2026-12-14.html',
          category: 'Canivete',
          sizeBytes: 24_810,
          createdAt: '2026-12-14T09:10:00Z',
        },
        {
          name: 'capface-forensic-log.html',
          path: '/home/pedromira/Downloads/Nexus_Relatorios/capface-forensic-log.html',
          category: 'Media',
          sizeBytes: 18_340,
          createdAt: '2026-12-13T18:05:00Z',
        },
      ],
    }),
    selectSaveFile: async (defaultName) => `/home/pedromira/Downloads/${defaultName}`,
    externalAvStatus: async () => ({
      clamscanAvailable: true,
      yaraAvailable: true,
      ffmpegAvailable: true,
    }),
    runClamScan: async () => ({ ok: true, infected: false, output: 'Scanned 0 infected files' }),
    mediaList: async () => captures,
    mediaFfmpegStatus: async () => true,
    mediaCancel: async () => ({ canceled: false }),
    mediaOpenBrowser: async () => ({ opened: true }),
    mediaCapturePage: async () => ({ ok: true, record: captures[0] }),
    mediaDownloadPayload: async () => captures[0]!,
    syncStatus: async () => ({
      lastSyncAt: '2026-12-14T08:15:00Z',
      provider: 'supabase',
      remoteUrl: 'https://nexus-sync.supabase.co',
      lastResult: 'ok',
    }),
    syncExportEncrypted: async (filePath) => ({ ok: true, filePath }),
    syncImportEncrypted: async () => ({ ok: true, importedProjects: 4, importedReports: 2 }),
    syncPushRemote: async (provider, remoteUrl) => ({
      lastSyncAt: new Date().toISOString(),
      provider,
      remoteUrl,
      lastResult: 'ok',
    }),
    checkUpdates: async () => ({
      supported: true,
      currentVersion: '0.1.0-mvp',
      updateAvailable: false,
      status: 'up-to-date',
      message: 'A versão instalada já é a mais recente.',
    }),
    installUpdate: async () => ({ ok: true, filePath: '', applied: false, message: 'Sem atualização pendente.' }),
    onUpdateStatus: noopUnsub,
    onUpdateProgress: noopUnsub,
    onSecurityThreat: noopUnsub,
    toolkitHealth: async () => ({
      timestamp: new Date().toISOString(),
      platform: 'linux',
      hostname: 'astrians-atelier',
      uptimeHours: 14.5,
      cpuPercent: 21,
      ramUsedPercent: 44,
      freeMemGb: 35.8,
      totalMemGb: 64,
      battery: { present: false },
      pendingReboot: false,
      pendingUpdatesCount: 2,
      disks: [],
      topProcesses: [
        { pid: 4102, name: 'electron-renderer', cpu: '4.2%', memMb: 612 },
        { pid: 2219, name: 'ollama-runner', cpu: '1.8%', memMb: 480 },
        { pid: 1840, name: 'node (edge-gateway)', cpu: '1.1%', memMb: 215 },
        { pid: 940, name: 'code-insiders', cpu: '0.9%', memMb: 192 },
      ],
    }),
    toolkitDisks: async () => [
      {
        device: '/dev/nvme0n1p2',
        mount: '/',
        sizeLabel: '1.0 TB',
        usedLabel: '412 GB',
        availLabel: '588 GB',
        usePercent: 41,
        smartStatus: 'SMART PASSED',
        model: 'Samsung 990 PRO NVMe',
      },
      {
        device: '/dev/nvme1n1p1',
        mount: '/media/workspace',
        sizeLabel: '2.0 TB',
        usedLabel: '1.26 TB',
        availLabel: '740 GB',
        usePercent: 63,
        smartStatus: 'SMART PASSED',
        model: 'WD Black SN850X NVMe',
      },
    ],
    toolkitNetDiag: async () => ({
      latencyMs: 12,
      dnsOk: true,
      gateway: '192.168.1.1',
      localIp: '192.168.1.42',
      interfaces: [
        { name: 'enp6s0', address: '192.168.1.42', mac: '74:56:3c:88:1a:90' },
        { name: 'lo', address: '127.0.0.1', mac: '00:00:00:00:00:00' },
      ],
      openPortsCount: 3,
      summary: 'Resolução DNS funcional (12 ms via gateway 192.168.1.1) • Sem perda de pacotes.',
    }),
    toolkitPrograms: async () => [
      { name: 'nodejs', version: '22.23.5', source: 'NVM' },
      { name: 'ffmpeg', version: '7.1.0', source: 'APT' },
      { name: 'docker-ce', version: '27.4.1', source: 'APT' },
    ],
    toolkitDrivers: async () => [
      { name: 'amdgpu', description: 'AMD Radeon Graphics Kernel Driver', state: 'Live' },
      { name: 'nvme', description: 'PCIe Non-Volatile Memory Express', state: 'Live' },
    ],
    toolkitRun: async (action) => ({
      ok: true,
      action,
      title: `Diagnóstico: ${action}`,
      logs: [
        `[00:00.01] A iniciar rotina ${action} em linux (x64)...`,
        '[00:00.14] Verificação de caches, TRIM NVMe e resolução DNS concluída.',
        '[00:00.28] Integridade de pacotes e serviços validada sem erros.',
      ],
      durationMs: 284,
      reportPath: '/home/pedromira/Downloads/Nexus_Relatorios/relatorio-saude-sistema-2026-12-14.html',
    }),
    antiTrackScan: async () => [
      {
        id: 'at-cookies',
        browser: 'Chromium',
        kind: 'Cookies de Rastreio & Telemetria',
        path: '/home/pedromira/.config/chromium/Default/Cookies',
        sizeBytes: 12.4 * 1024 * 1024,
        exists: true,
      },
    ],
    antiTrackClean: async () => ({ cleaned: 1, freedBytes: 12.4 * 1024 * 1024, errors: [] }),
    eventLogsList: async () => [
      {
        timestamp: '2026-12-14T10:02:11Z',
        level: 'info',
        source: 'systemd-journald',
        message: 'Serviço network-online.target estabilizado com 0 perdas.',
      },
      {
        timestamp: '2026-12-14T09:44:02Z',
        level: 'warning',
        source: 'kernel',
        message: 'USB-C hub reenumerado após suspensão.',
      },
    ],
    orphansScan: async () => [],
    orphansClean: async () => ({ cleaned: 0 }),
    shieldsStatus: async () => shields,
    shieldsToggle: async (key, enabled) => {
      shields = { ...shields, [key]: enabled };
      return shields;
    },
    shieldsUpdateDefs: async () => {
      shields = { ...shields, signaturesCount: shields.signaturesCount + 12 };
      return shields;
    },
    checkUrlSafety: async (url) => ({
      url,
      safe: !url.includes('phish') && !url.includes('http://'),
      risk: url.includes('phish') ? 'Alto' : 'Baixo',
      statusCode: 200,
      reasons: ['Certificado TLS válido e sem correspondência em listas de phishing.'],
    }),
    listActiveProcesses: async () => [
      { pid: 4102, name: 'electron-renderer', cpu: '4.2%', memMb: 612 },
    ],
    checkSoftwareUpdates: async () => ({
      items: [
        { name: 'openssl', currentVersion: '3.0.13-0ubuntu3.3', availableVersion: '3.0.13-0ubuntu3.4', source: 'APT' },
        { name: 'org.mozilla.firefox', currentVersion: '133.0.0', availableVersion: '133.0.1', source: 'Flatpak' },
      ],
      checkedAt: new Date().toISOString(),
      fromCache: true,
      warnings: [],
    }),
    hostDevDiagnosis: async () => [
      { id: 'node', name: 'Node.js Runtime', available: true, version: 'v22.23.5', hint: 'LTS ativo' },
      { id: 'cloudflared', name: 'Cloudflare Tunnel (cloudflared)', available: true, version: '2026.11.0', hint: 'Pronto para túneis HTTPS' },
      { id: 'pocketbase', name: 'PocketBase Binary', available: true, version: 'v0.25.2', hint: 'Pronto em loopback' },
    ],
    hostBinaryInstall: async () => ({ ok: true, version: '2026.11.0' }),
    hostCheckHealth: async () =>
      projects
        .filter((p) => p.status === 'running')
        .map((p) => ({
          projectId: p.id,
          name: p.name,
          port: p.port,
          ok: true,
          statusCode: 200,
          latencyMs: 9,
        })),
    hostEnvTemplates: async () => [
      {
        id: 'node-prod',
        label: 'Node Production',
        pairs: [
          { key: 'NODE_ENV', value: 'production' },
          { key: 'LOG_LEVEL', value: 'info' },
        ],
      },
    ],
    hostInstallTemplate: async (parentDir, _tpl, name) => ({
      id: `proj-${Date.now()}`,
      name,
      projectPath: `${parentDir}/${name}`,
      type: 'static',
      typeName: 'Static Site',
      buildRequired: false,
      buildCommand: null,
      hasBackend: false,
      backendEntry: null,
      packageScripts: {},
      port: 4195,
      backendPort: 0,
      status: 'idle',
      publicUrl: null,
      createdAt: new Date().toISOString(),
    }),
    hostTunnelStatus: async () => ({
      active: true,
      projectId: 'proj-api',
      port: 4100,
      publicUrl: 'https://edge-demo.trycloudflare.com',
      provider: 'cloudflared',
      available: true,
      message: 'Túnel ativo para astrians-edge-gateway (:4100).',
    }),
    hostTunnelStart: async (projectId, port) => ({
      active: true,
      projectId,
      port,
      publicUrl: 'https://edge-demo.trycloudflare.com',
      provider: 'cloudflared',
      available: true,
      message: `Túnel ativo na porta :${port}.`,
    }),
    hostTunnelStop: async () => ({
      active: false,
      provider: 'cloudflared',
      available: true,
      message: 'Túnel terminado.',
    }),
    hostPocketBaseStatus: async () => ({
      available: true,
      running: true,
      port: 8090,
      url: 'http://127.0.0.1:8090/_/',
      message: 'PocketBase em execução na porta :8090.',
    }),
    hostPocketBaseStart: async () => ({
      available: true,
      running: true,
      port: 8090,
      url: 'http://127.0.0.1:8090/_/',
      message: 'PocketBase iniciado.',
    }),
    hostPocketBaseStop: async () => ({
      available: true,
      running: false,
      port: 8090,
      message: 'PocketBase parado.',
    }),
    dbListTables: async () => ['hosted_projects', 'audit_logs', 'tasks', 'invest_runs'],
    dbQueryTable: async (table) => ({
      table,
      columns: ['id', 'name', 'status', 'updated_at'],
      rows: [
        { id: 1, name: 'astrians-edge-gateway', status: 'running', updated_at: '2026-12-14 10:10' },
        { id: 2, name: 'nexus-telemetry-portal', status: 'running', updated_at: '2026-12-14 10:08' },
      ],
    }),
    dbPrune: async () => ({ deletedAuditLogs: 0, deletedTasks: 0 }),
    mediaDownloadUrl: async (url) => ({
      id: `cap-${Date.now()}`,
      sourceUrl: url,
      author: 'Extração Direta',
      destinationDir: '/home/pedromira/Downloads/Nexus_Media_Captures/direct',
      imageCount: 1,
      videoCount: 0,
      createdAt: new Date().toISOString(),
    }),
    mediaExtractAudio: async (targetPath, format = 'mp3') => ({
      outputPath: `${targetPath}/audio.${format}`,
      format,
      sizeBytes: 420_000,
    }),
    mediaMergeStreams: async () => ({
      outputPath: '/home/pedromira/Downloads/Nexus_Media_Captures/merged.mp4',
      sizeBytes: 12_400_000,
    }),
    mediaDelete: async () => true,
    mediaClear: async () => true,
    mediaOpenFolder: async () => true,
    mediaExportReport: async () => '/home/pedromira/Downloads/Nexus_Relatorios/capface-forensic-log.html',
    installerInspect: async () => ({
      platform: 'linux',
      osLabel: 'Linux Desktop',
      osDetail: 'Ubuntu 24.04 LTS',
      arch: 'x64',
      ramGb: 64,
      freeDiskGb: 588,
      sourceDir: '/tmp/astrians-nexus',
      defaultInstallDir: '/home/pedromira/.local/share/astrians-nexus',
      appVersion: '0.1.0-mvp',
      compatible: true,
      hasFuse2: true,
      compatibilityNotes: [
        'Ambiente gráfico X11/Wayland verificado',
        'Armazenamento seguro Keyring disponível',
        'Espaço em disco superior ao mínimo recomendado',
      ],
    }),
    installerChooseDir: async (current) => current ?? '/home/pedromira/.local/share/astrians-nexus',
    installerRun: async (opts) => ({
      ok: true,
      installedDir: opts.targetDir,
      executablePath: `${opts.targetDir}/astrians-nexus`,
      message: `AStrians Nexus instalado com sucesso em ${opts.targetDir}.`,
    }),
    installerUninstall: async () => ({ ok: true, message: 'Desinstalação simulada concluída.' }),
    installerLaunch: async () => true,
    installerClose: async () => true,
    onInstallerProgress: noopUnsub,
  };

  (window as Window & { nexus: NexusApi }).nexus = api;
}
