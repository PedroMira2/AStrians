import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Clock,
  Cloud,
  Database,
  Download,
  KeyRound,
  Layers,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type {
  AppSettings,
  LegacyMigrationPreview,
  LegacyMigrationResult,
  ModuleManifest,
  ScheduledJob,
  SyncStatus,
} from '@nexus/contracts';
import { Button } from '../components/ui/Button.js';
import { Badge } from '../components/ui/Badge.js';
import { Notice } from '../components/ui/Notice.js';
import { useToast } from '../components/ui/ToastProvider.js';
import { PageHeader, EmptyState } from '../components/ui/PageHeader.js';
import { Tabs, type TabItem } from '../components/ui/Tabs.js';
import { formatDateTime } from '../lib/format.js';

export type SettingsSubTab = 'vault' | 'modules' | 'scheduler' | 'migration';

interface Props {
  settings: AppSettings;
  onSaveSettings: (next: Partial<AppSettings>) => Promise<void>;
  onRefreshProjects: () => Promise<void>;
  onModulesChanged: () => Promise<void>;
  requestedTab?: { tab: SettingsSubTab; nonce: number } | null;
}

const SwitchToggle: React.FC<{
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle: (next: boolean) => void;
}> = ({ checked, disabled, label, onToggle }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onToggle(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none disabled:opacity-45 disabled:cursor-not-allowed ${
      checked
        ? 'bg-[color:var(--nx-accent)] border-[color:var(--nx-accent)]'
        : 'bg-[color:var(--nx-bg-subtle)] border-[color:var(--nx-border-strong)]'
    }`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
        checked ? 'translate-x-4' : 'translate-x-0.5'
      }`}
    />
  </button>
);

export const SettingsView: React.FC<Props> = ({
  settings,
  onSaveSettings,
  onRefreshProjects,
  onModulesChanged,
  requestedTab,
}) => {
  const [subTab, setSubTab] = useState<SettingsSubTab>('vault');
  const [modules, setModules] = useState<Array<ModuleManifest & { enabled: boolean }>>([]);
  const [moduleQuery, setModuleQuery] = useState('');
  const [jobs, setJobs] = useState<ScheduledJob[]>([]);
  const [jobIntervals, setJobIntervals] = useState<Record<string, number>>({});
  const [vaultInfo, setVaultInfo] = useState<{ osEncryptionAvailable: boolean; configuredKeys: string[] }>({
    osEncryptionAvailable: false,
    configuredKeys: [],
  });
  const [geminiKey, setGeminiKey] = useState('');
  const [elevenKey, setElevenKey] = useState('');
  const [hfToken, setHfToken] = useState('');
  const [githubToken, setGithubToken] = useState('');
  const [vaultNotice, setVaultNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [migrationPreview, setMigrationPreview] = useState<LegacyMigrationPreview | null>(null);
  const [migrationResult, setMigrationResult] = useState<LegacyMigrationResult | null>(null);
  const [syncPassphrase, setSyncPassphrase] = useState('');
  const [syncProvider, setSyncProvider] = useState<'pocketbase' | 'supabase'>('supabase');
  const [syncRemoteUrl, setSyncRemoteUrl] = useState('');
  const [syncAuthToken, setSyncAuthToken] = useState('');
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [syncNotice, setSyncNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [updateDownloadReady, setUpdateDownloadReady] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    if (requestedTab?.tab) setSubTab(requestedTab.tab);
  }, [requestedTab]);

  const reload = async () => {
    try {
      const [mods, v, prev, j, sy] = await Promise.all([
        window.nexus.getModules(),
        window.nexus.vaultStatus(),
        window.nexus.previewLegacyMigration(),
        window.nexus.schedulerList(),
        window.nexus.syncStatus(),
      ]);
      setModules(Array.isArray(mods) ? mods : []);
      setVaultInfo(v ?? null);
      setMigrationPreview(prev ?? null);
      const jobList = Array.isArray(j) ? j : [];
      setJobs(jobList);
      const intervalMap: Record<string, number> = {};
      for (const item of jobList) intervalMap[item.id] = item.intervalMinutes;
      setJobIntervals(intervalMap);
      setSyncStatus(sy ?? null);
    } catch (err) {
      setModules([]);
      setJobs([]);
      toast({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Falha ao carregar módulos e definições.',
      });
    }
  };

  useEffect(() => {
    void reload();
  }, []);

  const filteredModules = useMemo(() => {
    const q = moduleQuery.trim().toLowerCase();
    if (!q) return modules;
    return modules.filter(
      (m) => m.name.toLowerCase().includes(q) || m.description.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)
    );
  }, [modules, moduleQuery]);

  const handleSaveVaultKey = async (
    keyName: 'GEMINI_API_KEY' | 'ELEVENLABS_API_KEY' | 'HF_TOKEN' | 'GITHUB_UPDATE_TOKEN',
    value: string,
    clearInput: () => void,
    label: string
  ) => {
    setBusyAction(keyName);
    setVaultNotice(null);
    try {
      await window.nexus.vaultSetSecret(keyName, value);
      clearInput();
      await reload();
      setVaultNotice({
        tone: 'success',
        text: value.trim()
          ? `${label} guardada no Cofre com sucesso.`
          : `${label} removida do Cofre.`,
      });
    } catch (err) {
      setVaultNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : `Falha ao guardar ${label}.`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const tabItems: TabItem<SettingsSubTab>[] = [
    { id: 'vault', label: 'Cofre & Motores IA', icon: KeyRound, count: vaultInfo.configuredKeys.length },
    { id: 'modules', label: 'Módulos Opcionais', icon: Layers, count: modules.filter((m) => m.optional && m.enabled).length },
    { id: 'scheduler', label: 'Agenda & Alertas', icon: Clock, count: jobs.filter((j) => j.enabled).length },
    { id: 'migration', label: 'Migração & Sync', icon: Database },
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Definições, Cofre & Migração"
        description="Arquitetura central de credenciais, provedores de IA, extensões modulares, agendador e sincronização cifrada."
      />

      <Tabs
        items={tabItems}
        activeId={subTab}
        onChange={setSubTab}
        ariaLabel="Categorias de definições"
        idPrefix="nx-settings"
      />

      {subTab === 'vault' && (
        <div
          id="nx-settings-panel-vault"
          role="tabpanel"
          aria-labelledby="nx-settings-tab-vault"
          className="space-y-4"
        >
          <section className="nx-surface p-4 space-y-4" aria-labelledby="nx-section-vault">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <KeyRound className="w-4 h-4 text-[color:var(--nx-accent)]" aria-hidden="true" />
                <h2 id="nx-section-vault">Cofre de Segredos (OS Keychain)</h2>
              </div>
              <Badge tone={vaultInfo.osEncryptionAvailable ? 'success' : 'warning'}>
                {vaultInfo.osEncryptionAvailable ? (
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{vaultInfo.osEncryptionAvailable ? 'Cifragem nativa ativa' : 'Fallback local'}</span>
              </Badge>
            </div>

            {vaultNotice && <Notice tone={vaultNotice.tone}>{vaultNotice.text}</Notice>}

            <div className="space-y-3">
              {!vaultInfo.osEncryptionAvailable && (
                <Notice tone="warning">
                  O cofre não consegue guardar chaves enquanto a criptografia do sistema operacional estiver
                  indisponível. Chaves antigas sem criptografia não são carregadas. Ative o Keychain/libsecret e
                  reinicie o app antes de guardar novos segredos.
                </Notice>
              )}
              <div>
                <label htmlFor="nx-vault-gemini" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                  GEMINI_API_KEY (AI Gateway & RadarInvest)
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="nx-vault-gemini"
                    type="password"
                    value={geminiKey}
                    onChange={(e) => setGeminiKey(e.target.value)}
                    placeholder={
                      vaultInfo.configuredKeys.includes('GEMINI_API_KEY')
                        ? 'Configurada no cofre — introduza para substituir ou deixe vazio para limpar'
                        : 'Introduzir chave API Google Gemini...'
                    }
                    className="nx-input flex-1 min-w-[240px]"
                  />
                  <Button
                    variant="primary"
                    loading={busyAction === 'GEMINI_API_KEY'}
                    onClick={() => void handleSaveVaultKey('GEMINI_API_KEY', geminiKey, () => setGeminiKey(''), 'GEMINI_API_KEY')}
                  >
                    Guardar Gemini
                  </Button>
                </div>
              </div>

              <div>
                <label htmlFor="nx-vault-eleven" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                  ELEVENLABS_API_KEY (Opcional — Estúdio de Voz)
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="nx-vault-eleven"
                    type="password"
                    value={elevenKey}
                    onChange={(e) => setElevenKey(e.target.value)}
                    placeholder={
                      vaultInfo.configuredKeys.includes('ELEVENLABS_API_KEY')
                        ? 'Configurada no cofre — introduza para substituir'
                        : 'Introduzir chave ElevenLabs...'
                    }
                    className="nx-input flex-1 min-w-[240px]"
                  />
                  <Button
                    variant="secondary"
                    loading={busyAction === 'ELEVENLABS_API_KEY'}
                    onClick={() => void handleSaveVaultKey('ELEVENLABS_API_KEY', elevenKey, () => setElevenKey(''), 'ELEVENLABS_API_KEY')}
                  >
                    Guardar ElevenLabs
                  </Button>
                </div>
              </div>

              <div>
                <label htmlFor="nx-vault-hf" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                  HF_TOKEN (Opcional — Hugging Face Voz)
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="nx-vault-hf"
                    type="password"
                    value={hfToken}
                    onChange={(e) => setHfToken(e.target.value)}
                    placeholder={
                      vaultInfo.configuredKeys.includes('HF_TOKEN')
                        ? 'Configurado no cofre — introduza para substituir'
                        : 'Introduzir token Hugging Face...'
                    }
                    className="nx-input flex-1 min-w-[240px]"
                  />
                  <Button
                    variant="secondary"
                    loading={busyAction === 'HF_TOKEN'}
                    onClick={() => void handleSaveVaultKey('HF_TOKEN', hfToken, () => setHfToken(''), 'HF_TOKEN')}
                  >
                    Guardar HF
                  </Button>
                </div>
              </div>

              <div>
                <label htmlFor="nx-vault-github" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                  GITHUB_UPDATE_TOKEN (Opcional — Auto-Update de Repositório Privado)
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="nx-vault-github"
                    type="password"
                    value={githubToken}
                    onChange={(e) => setGithubToken(e.target.value)}
                    placeholder={
                      vaultInfo.configuredKeys.includes('GITHUB_UPDATE_TOKEN')
                        ? 'Configurado no cofre — introduza para substituir'
                        : 'Token GitHub de leitura (releases)...'
                    }
                    className="nx-input flex-1 min-w-[240px]"
                  />
                  <Button
                    variant="secondary"
                    loading={busyAction === 'GITHUB_UPDATE_TOKEN'}
                    onClick={() =>
                      void handleSaveVaultKey(
                        'GITHUB_UPDATE_TOKEN',
                        githubToken,
                        () => setGithubToken(''),
                        'GITHUB_UPDATE_TOKEN'
                      )
                    }
                  >
                    Guardar GitHub
                  </Button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-[color:var(--nx-border)]">
              <div>
                <label htmlFor="nx-settings-ollama-url" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                  URL Ollama Local
                </label>
                <input
                  id="nx-settings-ollama-url"
                  value={settings.ollamaUrl}
                  onChange={(e) => void onSaveSettings({ ollamaUrl: e.target.value })}
                  className="nx-input font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="nx-settings-ollama-model" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                  Modelo Ollama
                </label>
                <input
                  id="nx-settings-ollama-model"
                  value={settings.ollamaModel}
                  onChange={(e) => void onSaveSettings({ ollamaModel: e.target.value })}
                  className="nx-input font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="nx-settings-gemini-model" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                  Modelo Gemini
                </label>
                <input
                  id="nx-settings-gemini-model"
                  value={settings.geminiModel}
                  onChange={(e) => void onSaveSettings({ geminiModel: e.target.value })}
                  className="nx-input font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="nx-settings-theme" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                  Tema Visual
                </label>
                <select
                  id="nx-settings-theme"
                  value={settings.theme}
                  onChange={(e) => void onSaveSettings({ theme: e.target.value as AppSettings['theme'] })}
                  className="nx-input"
                >
                  <option value="system">Seguir Sistema</option>
                  <option value="dark">Escuro (Obsidian)</option>
                  <option value="light">Claro (Mineral)</option>
                </select>
              </div>
            </div>
          </section>
        </div>
      )}

      {subTab === 'modules' && (
        <div
          id="nx-settings-panel-modules"
          role="tabpanel"
          aria-labelledby="nx-settings-tab-modules"
          className="space-y-4"
        >
          <section className="nx-surface p-4 space-y-4" aria-labelledby="nx-section-modules">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Layers className="w-4 h-4 text-[color:var(--nx-accent)]" aria-hidden="true" />
                <h2 id="nx-section-modules">Módulos & Extensões Opcionais</h2>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-[color:var(--nx-text-muted)]" aria-hidden="true" />
                <label htmlFor="nx-modules-search" className="sr-only">
                  Pesquisar módulos
                </label>
                <input
                  id="nx-modules-search"
                  value={moduleQuery}
                  onChange={(e) => setModuleQuery(e.target.value)}
                  placeholder="Filtrar módulo..."
                  className="nx-input pl-8 py-1.5 text-xs w-52"
                />
              </div>
            </div>

            {filteredModules.length === 0 ? (
              <EmptyState
                icon={<Layers className="w-5 h-5" />}
                title="Nenhum módulo corresponde ao filtro"
                description="Limpe o campo de pesquisa acima para visualizar todos os módulos do ecossistema."
              />
            ) : (
              <div className="divide-y divide-[color:var(--nx-border)]">
                {filteredModules.map((m) => (
                  <div key={m.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium flex flex-wrap items-center gap-2">
                        <span>{m.name}</span>
                        <Badge tone={m.optional ? 'neutral' : 'accent'}>
                          {m.optional ? 'Opcional' : 'Core'}
                        </Badge>
                      </div>
                      <div className="text-xs text-[color:var(--nx-text-muted)] mt-0.5">{m.description}</div>
                    </div>
                    <SwitchToggle
                      checked={m.enabled}
                      disabled={!m.optional}
                      label={`Alternar módulo ${m.name}`}
                      onToggle={(next) =>
                        void onSaveSettings({
                          enabledModules: { ...settings.enabledModules, [m.id]: next },
                        })
                          .then(reload)
                          .then(onModulesChanged)
                      }
                    />
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === 'scheduler' && (
        <div
          id="nx-settings-panel-scheduler"
          role="tabpanel"
          aria-labelledby="nx-settings-tab-scheduler"
          className="space-y-4"
        >
          {/* Alertas & Webhook Discord */}
          <section className="nx-surface p-4 space-y-3" aria-labelledby="nx-section-alerts">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Bell className="w-4 h-4 text-[color:var(--nx-info)]" aria-hidden="true" />
                <h2 id="nx-section-alerts">Alertas & Webhook Discord</h2>
              </div>
              <div className="flex items-center gap-2 text-xs text-[color:var(--nx-text-secondary)]">
                <span>Notificações do sistema</span>
                <SwitchToggle
                  checked={settings.notificationsEnabled}
                  label="Ativar notificações do sistema"
                  onToggle={(next) => void onSaveSettings({ notificationsEnabled: next })}
                />
              </div>
            </div>
            <div>
              <label htmlFor="nx-settings-discord" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                URL do Webhook Discord (opcional — envio de alertas de RadarInvest & Auditoria)
              </label>
              <input
                id="nx-settings-discord"
                type="password"
                value={settings.discordWebhook}
                onChange={(e) => void onSaveSettings({ discordWebhook: e.target.value })}
                placeholder="https://discord.com/api/webhooks/..."
                className="nx-input font-mono text-xs"
              />
            </div>
          </section>

          {/* Agendador Central */}
          <section className="nx-surface p-4 space-y-3" aria-labelledby="nx-section-scheduler">
            <div className="flex items-center gap-2 font-semibold text-sm">
              <Clock className="w-4 h-4 text-[color:var(--nx-warning)]" aria-hidden="true" />
              <h2 id="nx-section-scheduler">Agendador de Tarefas Recorrentes</h2>
            </div>
            {jobs.length === 0 ? (
              <EmptyState
                icon={<Clock className="w-5 h-5" />}
                title="Nenhuma tarefa agendada"
                description="Tarefas automáticas do Guardião e RadarInvest aparecerão aqui quando configuradas."
              />
            ) : (
              <div className="divide-y divide-[color:var(--nx-border)]">
                {jobs.map((job) => (
                  <div key={job.id} className="py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-[color:var(--nx-text)]">{job.name}</div>
                      <div className="text-[color:var(--nx-text-muted)] mt-0.5 tabular-nums">
                        A cada {job.intervalMinutes} min • Última execução:{' '}
                        {job.lastRunAt ? formatDateTime(job.lastRunAt) : 'Nunca'} ({job.lastStatus ?? '—'})
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor={`nx-job-interval-${job.id}`} className="sr-only">
                        Intervalo em minutos para {job.name}
                      </label>
                      <input
                        id={`nx-job-interval-${job.id}`}
                        type="number"
                        min={1}
                        max={43200}
                        value={jobIntervals[job.id] ?? job.intervalMinutes}
                        onChange={(e) =>
                          setJobIntervals((prev) => ({
                            ...prev,
                            [job.id]: Math.max(1, Number(e.target.value) || 1),
                          }))
                        }
                        className="nx-input py-1 px-2 text-xs w-20 tabular-nums"
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void window.nexus
                            .schedulerUpdate(job.id, {
                              intervalMinutes: jobIntervals[job.id] ?? job.intervalMinutes,
                            })
                            .then(reload)
                        }
                      >
                        Guardar min
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busyAction === `job:${job.id}`}
                        onClick={async () => {
                          setBusyAction(`job:${job.id}`);
                          try {
                            await window.nexus.schedulerRunNow(job.id);
                            await reload();
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                      >
                        <Play className="w-3 h-3" aria-hidden="true" />
                        <span>Executar</span>
                      </Button>
                      <SwitchToggle
                        checked={job.enabled}
                        label={`Ativar tarefa ${job.name}`}
                        onToggle={(next) => void window.nexus.schedulerToggle(job.id, next).then(reload)}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === 'migration' && (
        <div
          id="nx-settings-panel-migration"
          role="tabpanel"
          aria-labelledby="nx-settings-tab-migration"
          className="space-y-4"
        >
          {/* Migração Legada */}
          <section className="nx-surface p-4 space-y-3" aria-labelledby="nx-section-migration">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Database className="w-4 h-4 text-[color:var(--nx-success)]" aria-hidden="true" />
                <h2 id="nx-section-migration">Assistente de Migração Não-Destrutiva</h2>
              </div>
              <Button
                variant="primary"
                size="sm"
                loading={busyAction === 'migration'}
                onClick={async () => {
                  setBusyAction('migration');
                  try {
                    const res = await window.nexus.runLegacyMigration();
                    setMigrationResult(res);
                    await onRefreshProjects();
                  } finally {
                    setBusyAction(null);
                  }
                }}
              >
                Importar Dados Existentes
              </Button>
            </div>

            {migrationPreview && (
              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-mono text-[color:var(--nx-text-muted)] truncate max-w-md">
                    Pasta raiz (REA / Voz / Migração): {settings.customWorkspaceRoot?.trim() || migrationPreview.rootDir}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        const dir = await window.nexus.selectFolder('Selecionar pasta Projetos (reaproject / clonador_voz)');
                        if (!dir) return;
                        await onSaveSettings({ customWorkspaceRoot: dir });
                        await reload();
                      }}
                    >
                      Alterar Pasta Raiz...
                    </Button>
                    {settings.customWorkspaceRoot && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          await onSaveSettings({ customWorkspaceRoot: '' });
                          await reload();
                        }}
                      >
                        Automática
                      </Button>
                    )}
                  </div>
                </div>
                <div className="divide-y divide-[color:var(--nx-border)] nx-subtle px-3">
                  {migrationPreview.sources.map((s) => (
                    <div key={s.id} className="flex items-center justify-between py-2 gap-3">
                      <span className="text-[color:var(--nx-text-secondary)]">{s.label}</span>
                      <Badge tone={s.exists ? 'success' : 'neutral'}>
                        {s.exists ? `${s.itemCount} registos` : 'Não encontrado'}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {migrationResult && (
              <Notice tone="success">
                Importação concluída: {migrationResult.importedProjects} projetos,{' '}
                {migrationResult.importedAuditLogs} logs.
              </Notice>
            )}
          </section>

          {/* Sincronização Portátil Cifrada (AES-256-GCM) & Atualizações */}
          <section className="nx-surface p-4 space-y-4" aria-labelledby="nx-section-sync">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Cloud className="w-4 h-4 text-[color:var(--nx-info)]" aria-hidden="true" />
                <h2 id="nx-section-sync">Sincronização & Sistema</h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busyAction === 'support-bundle'}
                  onClick={async () => {
                    setBusyAction('support-bundle');
                    try {
                      const result = await window.nexus.exportSupportBundle();
                      if (result.ok) {
                        setSyncNotice({
                          tone: 'success',
                          text: `Diagnóstico sem conteúdo de projetos ou segredos exportado em ${result.filePath}.`,
                        });
                      }
                    } catch (err) {
                      setSyncNotice({
                        tone: 'error',
                        text: err instanceof Error ? err.message : 'Falha ao exportar diagnóstico.',
                      });
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Exportar diagnóstico</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busyAction === 'db-prune'}
                  onClick={async () => {
                    setBusyAction('db-prune');
                    try {
                      const res = await window.nexus.dbPrune();
                      setSyncNotice({
                        tone: 'success',
                        text: `Base SQLite otimizada: ${res.deletedAuditLogs} logs e ${res.deletedTasks} tarefas antigas removidos.`,
                      });
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                >
                  <Database className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Otimizar SQLite</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busyAction === 'updates'}
                  onClick={async () => {
                    setBusyAction('updates');
                    try {
                      const res = await window.nexus.checkUpdates();
                      setUpdateMsg(`${res.currentVersion}: ${res.message}`);
                      setUpdateDownloadReady(Boolean(res.updateAvailable && res.downloadUrl));
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Verificar Atualizações</span>
                </Button>
                {updateDownloadReady && (
                  <Button
                    variant="primary"
                    size="sm"
                    loading={busyAction === 'install-update'}
                    onClick={async () => {
                      setBusyAction('install-update');
                      try {
                        const res = await window.nexus.installUpdate();
                        setUpdateMsg(res.message);
                      } catch (err) {
                        setUpdateMsg(err instanceof Error ? err.message : 'Falha ao descarregar atualização.');
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Atualizar Agora</span>
                  </Button>
                )}
              </div>
            </div>

            <Notice tone="info">
              Os dados do pacote remoto também são cifrados localmente com AES-256-GCM e uma passphrase de pelo
              menos 12 caracteres, antes do envio por HTTPS. A passphrase nunca é enviada nem guardada. O servidor
              ainda vê o horário e o tamanho do pacote; o Cofre de Segredos não é incluído.
            </Notice>

            <div>
              <label htmlFor="nx-sync-passphrase" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                Passphrase de cifragem AES-256-GCM (mín. 6 caracteres)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="nx-sync-passphrase"
                  type="password"
                  value={syncPassphrase}
                  onChange={(e) => setSyncPassphrase(e.target.value)}
                  placeholder="Introduza uma passphrase forte..."
                  className="nx-input flex-1 min-w-[220px]"
                />
                <Button
                  variant="primary"
                  disabled={syncPassphrase.length < 6}
                  loading={busyAction === 'sync-export'}
                  onClick={async () => {
                    setSyncNotice(null);
                    setBusyAction('sync-export');
                    try {
                      const target = await window.nexus.selectSaveFile('astrians-nexus-sync.nexus-bundle.json');
                      if (!target) return;
                      const res = await window.nexus.syncExportEncrypted(target, syncPassphrase);
                      setSyncNotice({ tone: 'success', text: `Exportado com sucesso em ${res.filePath}` });
                    } catch (err) {
                      setSyncNotice({
                        tone: 'error',
                        text: err instanceof Error ? err.message : 'Falha ao exportar pacote cifrado.',
                      });
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Exportar Pacote</span>
                </Button>
                <Button
                  variant="secondary"
                  disabled={syncPassphrase.length < 6}
                  loading={busyAction === 'sync-import'}
                  onClick={async () => {
                    setSyncNotice(null);
                    setBusyAction('sync-import');
                    try {
                      const src = await window.nexus.selectFile('Selecionar pacote .nexus-bundle.json');
                      if (!src) return;
                      const res = await window.nexus.syncImportEncrypted(src, syncPassphrase);
                      setSyncNotice({
                        tone: 'success',
                        text: `Importado: ${res.importedProjects} projetos, ${res.importedReports} relatórios.`,
                      });
                      await onRefreshProjects();
                      await reload();
                    } catch (err) {
                      setSyncNotice({
                        tone: 'error',
                        text: err instanceof Error ? err.message : 'Falha ao importar pacote (verifique a passphrase).',
                      });
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Importar Pacote</span>
                </Button>
              </div>
            </div>

            <div className="space-y-3 border-t border-[color:var(--nx-border)] pt-3">
              <h3 className="text-sm font-semibold">Sincronização remota cifrada</h3>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label htmlFor="nx-sync-provider" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                    Provedor
                  </label>
                  <select
                    id="nx-sync-provider"
                    value={syncProvider}
                    onChange={(e) => setSyncProvider(e.target.value as 'pocketbase' | 'supabase')}
                    className="nx-input w-full"
                  >
                    <option value="supabase">Supabase</option>
                    <option value="pocketbase">PocketBase</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="nx-sync-remote-url" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                    URL do servidor
                  </label>
                  <input
                    id="nx-sync-remote-url"
                    type="url"
                    value={syncRemoteUrl}
                    onChange={(e) => setSyncRemoteUrl(e.target.value)}
                    placeholder={syncProvider === 'supabase' ? 'https://projeto.supabase.co' : 'https://sync.exemplo.com'}
                    className="nx-input w-full font-mono text-xs"
                  />
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="nx-sync-auth-token" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                    Token de acesso {syncProvider === 'supabase' ? '(obrigatório)' : '(opcional)'}
                  </label>
                  <input
                    id="nx-sync-auth-token"
                    type="password"
                    value={syncAuthToken}
                    onChange={(e) => setSyncAuthToken(e.target.value)}
                    autoComplete="off"
                    className="nx-input w-full font-mono text-xs"
                  />
                </div>
              </div>
              <Button
                variant="primary"
                disabled={
                  syncPassphrase.length < 12 ||
                  !syncRemoteUrl.trim() ||
                  (syncProvider === 'supabase' && !syncAuthToken.trim())
                }
                loading={busyAction === 'sync-remote'}
                onClick={async () => {
                  setSyncNotice(null);
                  setBusyAction('sync-remote');
                  try {
                    const status = await window.nexus.syncPushRemote(
                      syncProvider,
                      syncRemoteUrl,
                      syncAuthToken,
                      syncPassphrase
                    );
                    setSyncStatus(status);
                    setSyncAuthToken('');
                    setSyncPassphrase('');
                    setSyncNotice({
                      tone: status.lastResult === 'ok' ? 'success' : 'error',
                      text:
                        status.lastResult === 'ok'
                          ? 'Pacote cifrado enviado ao servidor; a passphrase permanece apenas neste dispositivo.'
                          : `O servidor recusou o pacote: ${status.lastResult}.`,
                    });
                  } catch (err) {
                    setSyncNotice({
                      tone: 'error',
                      text: err instanceof Error ? err.message : 'Falha ao enviar o pacote cifrado.',
                    });
                  } finally {
                    setBusyAction(null);
                  }
                }}
              >
                <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Enviar pacote cifrado</span>
              </Button>
            </div>

            <div className="space-y-3 pt-2 border-t border-[color:var(--nx-border)] text-xs">
              <div className="flex flex-wrap gap-6">
                <div className="flex items-center gap-2.5">
                  <SwitchToggle
                    checked={settings.autoCheckUpdates !== false}
                    label="Verificar atualizações do GitHub automaticamente"
                    onToggle={(next) => void onSaveSettings({ autoCheckUpdates: next })}
                  />
                  <span className="text-[color:var(--nx-text-secondary)]">Auto-verificar atualizações ao iniciar</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <SwitchToggle
                    checked={settings.antiSleep}
                    label="Modo Anti-Suspensão (24/7)"
                    onToggle={(next) => void onSaveSettings({ antiSleep: next })}
                  />
                  <span className="text-[color:var(--nx-text-secondary)]">Modo Anti-Suspensão (24/7)</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <SwitchToggle
                    checked={settings.minimizeToTray}
                    label="Minimizar para Bandeja do Sistema"
                    onToggle={(next) => void onSaveSettings({ minimizeToTray: next })}
                  />
                  <span className="text-[color:var(--nx-text-secondary)]">Minimizar para Bandeja do Sistema</span>
                </div>
              </div>

              <div>
                <label htmlFor="nx-update-feed-url" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                  Canal personalizado de Releases / Manifesto JSON (opcional)
                </label>
                <input
                  id="nx-update-feed-url"
                  type="text"
                  value={settings.updateFeedUrl ?? ''}
                  onChange={(e) => void onSaveSettings({ updateFeedUrl: e.target.value })}
                  placeholder="https://api.github.com/repos/PedroMira2/AStrians/releases/latest"
                  className="nx-input font-mono text-xs w-full"
                />
              </div>
            </div>

            {syncStatus?.lastSyncAt && (
              <div className="text-xs text-[color:var(--nx-text-muted)]">
                Última sincronização remota ({syncStatus.provider}):{' '}
                {formatDateTime(syncStatus.lastSyncAt)} — {syncStatus.lastResult}
              </div>
            )}
            {syncNotice && <Notice tone={syncNotice.tone}>{syncNotice.text}</Notice>}
            {updateMsg && <Notice tone="info">{updateMsg}</Notice>}
          </section>
        </div>
      )}
    </div>
  );
};
