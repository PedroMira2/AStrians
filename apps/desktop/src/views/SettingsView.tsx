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
  Settings,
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
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { Notice } from '../components/ui/Notice.js';
import { EmptyState, PageHeader } from '../components/ui/PageHeader.js';
import { Tabs, type TabItem } from '../components/ui/Tabs.js';
import { useToast } from '../components/ui/ToastProvider.js';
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

  const secretCards = [
    {
      keyName: 'GEMINI_API_KEY' as const,
      inputId: 'nx-vault-gemini',
      label: 'GEMINI_API_KEY',
      subtitle: 'AI Gateway & RadarInvest',
      value: geminiKey,
      setValue: setGeminiKey,
      placeholderConfigured: 'Configurada no cofre — introduza para substituir ou limpar',
      placeholderEmpty: 'Introduzir chave API Google Gemini...',
      saveLabel: 'Guardar Gemini',
      primary: true,
    },
    {
      keyName: 'ELEVENLABS_API_KEY' as const,
      inputId: 'nx-vault-eleven',
      label: 'ELEVENLABS_API_KEY',
      subtitle: 'Opcional — Estúdio de Voz',
      value: elevenKey,
      setValue: setElevenKey,
      placeholderConfigured: 'Configurada no cofre — introduza para substituir',
      placeholderEmpty: 'Introduzir chave ElevenLabs...',
      saveLabel: 'Guardar ElevenLabs',
      primary: false,
    },
    {
      keyName: 'HF_TOKEN' as const,
      inputId: 'nx-vault-hf',
      label: 'HF_TOKEN',
      subtitle: 'Opcional — Hugging Face Voz',
      value: hfToken,
      setValue: setHfToken,
      placeholderConfigured: 'Configurado no cofre — introduza para substituir',
      placeholderEmpty: 'Introduzir token Hugging Face...',
      saveLabel: 'Guardar HF',
      primary: false,
    },
    {
      keyName: 'GITHUB_UPDATE_TOKEN' as const,
      inputId: 'nx-vault-github',
      label: 'GITHUB_UPDATE_TOKEN',
      subtitle: 'Opcional — Auto-Update Repositório Privado',
      value: githubToken,
      setValue: setGithubToken,
      placeholderConfigured: 'Configurado no cofre — introduza para substituir',
      placeholderEmpty: 'Token GitHub de leitura (releases)...',
      saveLabel: 'Guardar GitHub',
      primary: false,
    },
  ];

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        eyebrow="Cofre Criptográfico & Arquitetura Modular"
        icon={<Settings className="w-4 h-4" />}
        title="Definições, Cofre & Migração"
        description="Arquitetura central de credenciais no Keychain do SO, provedores de IA, extensões modulares e sincronização cifrada."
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
          <section className="nx-surface p-5 space-y-5" aria-labelledby="nx-section-vault">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--nx-border)' }}>
              <div className="flex items-center gap-2.5 font-semibold text-sm nx-display">
                <KeyRound className="w-4 h-4 text-[color:var(--nx-accent-fg)]" aria-hidden="true" />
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

            {!vaultInfo.osEncryptionAvailable && (
              <Notice tone="warning">
                O cofre não consegue guardar chaves enquanto a criptografia do sistema operacional estiver
                indisponível. Chaves antigas sem criptografia não são carregadas. Ative o Keychain/libsecret e
                reinicie o app antes de guardar novos segredos.
              </Notice>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {secretCards.map((card) => {
                const configured = vaultInfo.configuredKeys.includes(card.keyName);
                return (
                  <div key={card.keyName} className="nx-raised p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={card.inputId} className="text-xs font-mono font-semibold text-[color:var(--nx-text-primary)]">
                        {card.label}
                      </label>
                      <Badge tone={configured ? 'success' : 'neutral'}>
                        {configured ? 'Configurada' : 'Por definir'}
                      </Badge>
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--nx-text-muted)' }}>
                      {card.subtitle}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        id={card.inputId}
                        type="password"
                        value={card.value}
                        onChange={(e) => card.setValue(e.target.value)}
                        placeholder={configured ? card.placeholderConfigured : card.placeholderEmpty}
                        className="nx-input flex-1 min-w-[180px] text-xs"
                      />
                      <Button
                        size="sm"
                        variant={card.primary ? 'primary' : 'secondary'}
                        loading={busyAction === card.keyName}
                        onClick={() =>
                          void handleSaveVaultKey(
                            card.keyName,
                            card.value,
                            () => card.setValue(''),
                            card.keyName
                          )
                        }
                      >
                        {card.saveLabel}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[color:var(--nx-border)]">
              <div>
                <label htmlFor="nx-settings-ollama-url" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1.5">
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
                <label htmlFor="nx-settings-ollama-model" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1.5">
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
                <label htmlFor="nx-settings-gemini-model" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1.5">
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
                <label htmlFor="nx-settings-theme" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1.5">
                  Tema Visual
                </label>
                <select
                  id="nx-settings-theme"
                  value={settings.theme}
                  onChange={(e) => void onSaveSettings({ theme: e.target.value as AppSettings['theme'] })}
                  className="nx-input"
                >
                  <option value="system">Seguir Sistema</option>
                  <option value="dark">Escuro (Astral Carbon)</option>
                  <option value="light">Claro (Warm Titanium)</option>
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
          <section className="nx-surface p-5 space-y-4" aria-labelledby="nx-section-modules">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-semibold text-sm nx-display">
                <Layers className="w-4 h-4 text-[color:var(--nx-accent-fg)]" aria-hidden="true" />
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
                  className="nx-input pl-8 py-1.5 text-xs w-56"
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
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredModules.map((m) => (
                  <div
                    key={m.id}
                    className="nx-raised p-4 flex items-start justify-between gap-4"
                    style={{
                      borderColor: m.enabled ? 'rgba(196, 60, 11, 0.22)' : 'var(--nx-border)',
                    }}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-semibold nx-display flex flex-wrap items-center gap-2">
                        <span>{m.name}</span>
                        <Badge tone={m.optional ? 'neutral' : 'accent'}>
                          {m.optional ? 'Opcional' : 'Core'}
                        </Badge>
                      </div>
                      <p className="text-xs leading-relaxed text-[color:var(--nx-text-muted)]">{m.description}</p>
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
          <section className="nx-surface p-5 space-y-3" aria-labelledby="nx-section-alerts">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2 font-semibold text-sm nx-display">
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
              <label htmlFor="nx-settings-discord" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1.5">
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

          <section className="nx-surface p-5 space-y-3" aria-labelledby="nx-section-scheduler">
            <div className="flex items-center gap-2 font-semibold text-sm nx-display">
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
                  <div key={job.id} className="py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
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
                        className="nx-input py-1 px-2 text-xs w-20 font-mono tabular-nums"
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
          <section className="nx-surface p-5 space-y-3" aria-labelledby="nx-section-migration">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-semibold text-sm nx-display">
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
              <div className="space-y-2.5 text-xs">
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
                <div className="divide-y divide-[color:var(--nx-border)] nx-subtle px-4">
                  {migrationPreview.sources.map((s) => (
                    <div key={s.id} className="flex items-center justify-between py-2.5 gap-3">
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

          <section className="nx-surface p-5 space-y-4" aria-labelledby="nx-section-sync">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-semibold text-sm nx-display">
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
              <label htmlFor="nx-sync-passphrase" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1.5">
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

            <div className="space-y-3 border-t border-[color:var(--nx-border)] pt-4">
              <h3 className="text-sm font-semibold nx-display">Sincronização remota cifrada</h3>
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

            <div className="space-y-3 pt-3 border-t border-[color:var(--nx-border)] text-xs">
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
