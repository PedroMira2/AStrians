import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Bot,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  FolderPlus,
  FolderOpen,
  Globe,
  Hammer,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  BackupEntry,
  DevToolStatus,
  HostTemplateId,
  HostedHealthCheckResult,
  HostedProject,
  PocketBaseStatus,
  SqliteTablePreview,
  TunnelInfo,
  WafMetrics,
} from '@nexus/contracts';
import type { EnvPair } from '@nexus/host-engines';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  FilterPills,
  Notice,
  PageHeader,
  Panel,
  Tabs,
  useToast,
  type TabItem,
} from '../components/ui/index.js';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.js';
import { TiltSurface } from '../components/motion/TiltSurface.js';
import { formatDateTime } from '../lib/format.js';

interface Props {
  projects: HostedProject[];
  onRefresh: () => Promise<void>;
  logs: Array<{ time: string; category: string; message: string }>;
}

type HostStatusFilter = 'all' | 'running' | 'stopped';
type CloudSubTab = 'projects' | 'templates' | 'tunnels' | 'db-debug';

const TEMPLATE_CARDS: Array<{ id: HostTemplateId; label: string; stack: string; desc: string }> = [
  { id: 'static-landing', label: 'Site Estático HTML', stack: 'HTML5 + CSS', desc: 'Landing page leve servida diretamente pelo proxy WAF local.' },
  { id: 'node-express-api', label: 'API Node HTTP / JSON', stack: 'Node.js + REST', desc: 'Serviço JSON pronto para protótipos de backend e webhooks.' },
  { id: 'vite-starter', label: 'Starter Vite + dist/', stack: 'Vite + TypeScript', desc: 'Aplicação SPA moderna com build otimizado e hot-reload.' },
];

const CloudHostViewInner: React.FC<Props> = ({ projects, onRefresh, logs }) => {
  const { toast } = useToast();
  const [subTab, setSubTab] = useState<CloudSubTab>('projects');
  const [selected, setSelected] = useState<HostedProject | null>(null);
  const [envPairs, setEnvPairs] = useState<EnvPair[]>([]);
  const [envTemplates, setEnvTemplates] = useState<Array<{ id: string; label: string; pairs: EnvPair[] }>>([]);
  const [showSecrets, setShowSecrets] = useState(false);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [backupVerifyId, setBackupVerifyId] = useState<string | null>(null);
  const [backupRestoreId, setBackupRestoreId] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<WafMetrics | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<HostStatusFilter>('all');
  const [projectQuery, setProjectQuery] = useState('');
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    run: () => Promise<void>;
  } | null>(null);

  const [devTools, setDevTools] = useState<DevToolStatus[]>([]);
  const [tplId, setTplId] = useState<HostTemplateId>('static-landing');
  const [tplName, setTplName] = useState('meu-site-nexus');
  const [tplBusy, setTplBusy] = useState(false);
  const [tunnel, setTunnel] = useState<TunnelInfo | null>(null);
  const [pocketbase, setPocketbase] = useState<PocketBaseStatus | null>(null);
  const [tables, setTables] = useState<string[]>([]);
  const [selectedTable, setSelectedTable] = useState('');
  const [tableData, setTableData] = useState<SqliteTablePreview | null>(null);
  const [aiDebugReply, setAiDebugReply] = useState<string | null>(null);
  const [aiDebugBusy, setAiDebugBusy] = useState(false);
  const [autoRestart, setAutoRestart] = useState(false);
  const [healthResults, setHealthResults] = useState<HostedHealthCheckResult[]>([]);
  const [healthBusy, setHealthBusy] = useState(false);
  const [binaryBusy, setBinaryBusy] = useState<'cloudflared' | 'pocketbase' | null>(null);

  const refreshAux = async () => {
    try {
      const [b, m, envTpl, tools, tun, pb, tbls, cfg] = await Promise.all([
        window.nexus.listBackups(),
        window.nexus.getHostMetrics(),
        window.nexus.hostEnvTemplates(),
        window.nexus.hostDevDiagnosis(),
        window.nexus.hostTunnelStatus(),
        window.nexus.hostPocketBaseStatus(),
        window.nexus.dbListTables(),
        window.nexus.getSettings(),
      ]);
      setBackups(Array.isArray(b) ? b : []);
      setMetrics(m ?? null);
      setEnvTemplates(Array.isArray(envTpl) ? envTpl : []);
      setDevTools(Array.isArray(tools) ? tools : []);
      setTunnel(tun ?? null);
      setPocketbase(pb ?? null);
      setTables(Array.isArray(tbls) ? tbls : []);
      setAutoRestart(Boolean(cfg?.hostAutoRestart));
      if (!selectedTable && Array.isArray(tbls) && tbls[0]) {
        setSelectedTable(tbls[0]);
        setTableData((await window.nexus.dbQueryTable(tbls[0], 30)) ?? null);
      }
    } catch (err) {
      toast({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Falha ao carregar métricas e backups do host.',
      });
    }
  };

  useEffect(() => {
    void refreshAux();
  }, []);

  useEffect(() => {
    if (selected) {
      window.nexus
        .readProjectEnv(selected.projectPath)
        .then((pairs) => setEnvPairs(Array.isArray(pairs) ? pairs : []))
        .catch(() => setEnvPairs([]));
    }
  }, [selected]);

  const filteredProjects = useMemo(() => {
    const q = projectQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter === 'running' && p.status !== 'running') return false;
      if (statusFilter === 'stopped' && p.status === 'running') return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.projectPath.toLowerCase().includes(q) ||
        String(p.port).includes(q)
      );
    });
  }, [projects, statusFilter, projectQuery]);

  const handleAddProject = async () => {
    const dir = await window.nexus.selectFolder('Selecionar pasta do projeto web/API');
    if (!dir) return;
    try {
      await window.nexus.addHostedProject(dir);
      await onRefresh();
      toast({ tone: 'success', text: `Projeto registado a partir de ${dir}.` });
    } catch (err) {
      toast({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Falha ao adicionar projeto.',
      });
    }
  };

  const handleToggleProject = async (p: HostedProject) => {
    setBusyId(p.id);
    try {
      if (p.status === 'running') {
        await window.nexus.stopHostedProject(p.id);
        toast({ tone: 'info', text: `Projeto "${p.name}" parado.` });
      } else {
        await window.nexus.startHostedProject(p.id);
        toast({ tone: 'success', text: `Projeto "${p.name}" ativo na porta :${p.port}.` });
      }
      await onRefresh();
      await refreshAux();
    } catch (err) {
      toast({
        tone: 'error',
        text: err instanceof Error ? err.message : `Falha ao alterar estado de "${p.name}".`,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveEnv = async () => {
    if (!selected) return;
    try {
      await window.nexus.writeProjectEnv(selected.projectPath, envPairs);
      toast({ tone: 'success', text: `Variáveis .env guardadas em "${selected.name}".` });
    } catch (err) {
      toast({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Falha ao gravar ficheiro .env.',
      });
    }
  };

  const handleCreateFromTemplate = async () => {
    if (!tplName.trim() || tplBusy) return;
    const parent = await window.nexus.selectFolder('Selecionar pasta onde criar o projeto template');
    if (!parent) return;
    setTplBusy(true);
    try {
      const created = await window.nexus.hostInstallTemplate(parent, tplId, tplName.trim());
      await onRefresh();
      setSubTab('projects');
      toast({ tone: 'success', text: `Projeto "${created.name}" criado e registado na porta :${created.port}.` });
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Falha ao gerar template.' });
    } finally {
      setTplBusy(false);
    }
  };

  const handleAiDebugLogs = async () => {
    if (aiDebugBusy) return;
    setAiDebugBusy(true);
    try {
      const snippet = logs.slice(-20).map((l) => `[${l.time}] [${l.category}] ${l.message}`).join('\n') || 'Sem erros na consola.';
      const res = await window.nexus.askAI({
        prompt: `Analisa estes logs do Cloud Host e explica eventuais causas de erro e correções práticas:\n${snippet}`,
        systemInstruction: 'És o AI Debugger de DevOps do AStrians Nexus. Responde de forma objetiva em Português.',
      });
      setAiDebugReply(res.text);
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Erro ao consultar AI Debugger.' });
    } finally {
      setAiDebugBusy(false);
    }
  };

  const runningCount = projects.filter((p) => p.status === 'running').length;
  const hostTabs: TabItem<CloudSubTab>[] = [
    { id: 'projects', label: 'Projetos & WAF', icon: Server, count: projects.length },
    { id: 'templates', label: 'Templates & Ambiente Dev', icon: Wrench },
    { id: 'tunnels', label: 'Túneis & PocketBase', icon: Globe },
    { id: 'db-debug', label: 'Explorador SQLite & AI Debug', icon: Database },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Alojamento Local & Edge Proxy"
        icon={<Server className="w-4 h-4" />}
        title="Cloud & Dev Host"
        description="Alojamento multi-site local com WAF integrado, templates de projeto, túneis Cloudflare, PocketBase embutido e gestão .env."
        actions={
          <Button variant="primary" onClick={() => void handleAddProject()}>
            <FolderPlus className="w-4 h-4" aria-hidden="true" />
            <span>Adicionar Projeto</span>
          </Button>
        }
      />

      <Tabs
        items={hostTabs}
        activeId={subTab}
        onChange={setSubTab}
        ariaLabel="Secções do Cloud & Dev Host"
        idPrefix="nx-host"
      />

      {subTab === 'projects' && (
        <div id="nx-host-panel-projects" role="tabpanel" aria-labelledby="nx-host-tab-projects" className="space-y-5">
          {metrics && (
            <div className="nx-raised overflow-hidden">
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[color:var(--nx-border)] text-sm tabular-nums">
                <div className="p-4">
                  <span className="nx-kicker block">Requisições WAF</span>
                  <strong className="font-semibold nx-kpi text-2xl mt-1 block">
                    <AnimatedNumber value={metrics.totalRequests} />
                  </strong>
                </div>
                <div className="p-4">
                  <span className="nx-kicker block">Taxa de Erros</span>
                  <strong className="font-semibold nx-kpi text-2xl mt-1 block">
                    <AnimatedNumber value={metrics.errorRatePercent} decimals={1} suffix="%" />
                  </strong>
                </div>
                <div className="p-4">
                  <span className="nx-kicker block">Latência Média</span>
                  <strong className="font-semibold nx-kpi text-2xl mt-1 block">
                    <AnimatedNumber value={metrics.avgLatencyMs} suffix=" ms" />
                  </strong>
                </div>
                <div className="p-4">
                  <span className="nx-kicker block">Backups Portáveis</span>
                  <strong className="font-semibold nx-kpi text-2xl mt-1 block">
                    <AnimatedNumber value={backups.length} />
                  </strong>
                </div>
              </div>

              {metrics.totalRequests > 0 && (
                <div className="px-4 py-3 border-t border-[color:var(--nx-border)] space-y-2 text-xs tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="nx-kicker">Distribuição HTTP (WAF)</span>
                    <div className="flex flex-wrap items-center gap-3 text-[color:var(--nx-text-secondary)] font-mono">
                      <span>2xx: <strong style={{ color: 'var(--nx-success)' }}>{metrics.statusCounts['2xx']}</strong></span>
                      <span>3xx: <strong style={{ color: 'var(--nx-info)' }}>{metrics.statusCounts['3xx']}</strong></span>
                      <span>4xx: <strong style={{ color: 'var(--nx-warning)' }}>{metrics.statusCounts['4xx']}</strong></span>
                      <span>5xx: <strong style={{ color: 'var(--nx-danger)' }}>{metrics.statusCounts['5xx']}</strong></span>
                    </div>
                  </div>
                  <div
                    className="h-2 w-full rounded-full overflow-hidden flex gap-0.5"
                    style={{ backgroundColor: 'var(--nx-bg-subtle)' }}
                    aria-label="Distribuição proporcional de códigos HTTP"
                  >
                    {(
                      [
                        ['2xx', 'var(--nx-success)'],
                        ['3xx', 'var(--nx-info)'],
                        ['4xx', 'var(--nx-warning)'],
                        ['5xx', 'var(--nx-danger)'],
                      ] as const
                    ).map(([bucket, color]) => {
                      const pct = (metrics.statusCounts[bucket] / metrics.totalRequests) * 100;
                      if (pct <= 0) return null;
                      return <div key={bucket} style={{ width: `${pct}%`, backgroundColor: color }} />;
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {projects.length > 0 && (
            <Panel
              title="Monitorização 24/7 & Auto-Restart"
              titleId="nx-host-health-title"
              description="Verifica o estado HTTP dos projetos ativos e reinicia automaticamente em caso de falha."
              actions={
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer text-[color:var(--nx-text-secondary)]">
                    <input
                      id="nx-host-autorestart"
                      type="checkbox"
                      checked={autoRestart}
                      onChange={async (e) => {
                        const next = e.target.checked;
                        setAutoRestart(next);
                        await window.nexus.saveSettings({ hostAutoRestart: next });
                      }}
                    />
                    <span>Auto-Restart em Falha</span>
                  </label>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={healthBusy}
                    onClick={async () => {
                      setHealthBusy(true);
                      try {
                        const res = await window.nexus.hostCheckHealth();
                        if (Array.isArray(res)) setHealthResults(res);
                        await onRefresh();
                      } finally {
                        setHealthBusy(false);
                      }
                    }}
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Verificar Saúde</span>
                  </Button>
                </div>
              }
            >
              {healthResults.length === 0 ? (
                <div className="text-xs text-[color:var(--nx-text-muted)]">
                  Clique em “Verificar Saúde” ou ative o job periódico em Definições &gt; Agenda &amp; Alertas.
                </div>
              ) : (
                <div className="divide-y divide-[color:var(--nx-border)] text-xs tabular-nums">
                  {healthResults.map((h) => (
                    <div key={h.projectId} className="py-2 flex items-center justify-between gap-3">
                      <span className="font-medium">
                        {h.name ?? h.projectId} <span className="font-mono opacity-70">(:{h.port ?? '?'})</span>
                      </span>
                      <div className="flex items-center gap-2">
                        {h.latencyMs !== undefined && (
                          <span className="font-mono text-[color:var(--nx-text-muted)]">{h.latencyMs} ms</span>
                        )}
                        <Badge tone={h.ok ? 'success' : h.restarted ? 'warning' : 'danger'}>
                          {h.ok ? `HTTP ${h.statusCode ?? 200}` : h.restarted ? 'Reiniciado' : (h.error ?? 'Falha')}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          )}

          {projects.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <FilterPills<HostStatusFilter>
                ariaLabel="Filtrar projetos por estado"
                activeId={statusFilter}
                onChange={setStatusFilter}
                items={[
                  { id: 'all', label: 'Todos', count: projects.length },
                  { id: 'running', label: 'Ativos', count: runningCount },
                  { id: 'stopped', label: 'Parados', count: projects.length - runningCount },
                ]}
              />
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-[color:var(--nx-text-muted)]" aria-hidden="true" />
                <label htmlFor="nx-host-search" className="sr-only">
                  Filtrar projetos por nome ou porta
                </label>
                <input
                  id="nx-host-search"
                  value={projectQuery}
                  onChange={(e) => setProjectQuery(e.target.value)}
                  placeholder="Filtrar nome ou porta..."
                  className="nx-input pl-8 py-1.5 text-xs w-56"
                />
              </div>
            </div>
          )}

          <section aria-label="Projetos alojados" className="space-y-3">
            {filteredProjects.length === 0 ? (
              <div className="nx-surface p-6">
                <EmptyState
                  icon={<Server className="w-5 h-5" />}
                  title={projects.length === 0 ? 'Nenhum projeto registado' : 'Sem projetos para este filtro'}
                  description={
                    projects.length === 0
                      ? 'Adicione uma pasta local, crie um template ou importe projetos existentes em Definições > Migração & Sync.'
                      : 'Limpe o campo de pesquisa ou selecione "Todos" acima.'
                  }
                  action={
                    projects.length === 0 ? (
                      <Button variant="secondary" size="sm" onClick={() => void handleAddProject()}>
                        <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Adicionar primeiro projeto</span>
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              filteredProjects.map((p) => {
                const running = p.status === 'running';
                return (
                  <TiltSurface key={p.id} className="nx-raised p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span
                          className={running ? 'nx-beacon w-2.5 h-2.5 rounded-full shrink-0' : 'w-2.5 h-2.5 rounded-full shrink-0'}
                          style={{
                            backgroundColor: running
                              ? 'var(--nx-success)'
                              : p.status === 'error'
                                ? 'var(--nx-danger)'
                                : 'var(--nx-text-muted)',
                            color: running ? 'var(--nx-success)' : 'transparent',
                          }}
                          aria-hidden="true"
                        />
                        <span className="font-semibold text-sm nx-display text-[color:var(--nx-text)]">{p.name}</span>
                        <Badge tone={running ? 'success' : p.status === 'error' ? 'danger' : 'neutral'}>
                          {p.typeName}
                        </Badge>
                        <span
                          className="px-2 py-0.5 rounded-full text-[11px] font-mono tabular-nums border"
                          style={{
                            backgroundColor: 'var(--nx-bg-subtle)',
                            borderColor: 'var(--nx-border)',
                            color: 'var(--nx-text-primary)',
                          }}
                        >
                          :{p.port}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-[color:var(--nx-text-muted)] truncate max-w-2xl">
                        {p.projectPath}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {running && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void window.nexus.openExternalUrl(`http://127.0.0.1:${p.port}`)}
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Abrir</span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant={selected?.id === p.id ? 'primary' : 'secondary'}
                        onClick={() => setSelected(p)}
                      >
                        .env
                      </Button>
                      {p.buildRequired && p.buildCommand && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busyId === `build:${p.id}`}
                          onClick={async () => {
                            setBusyId(`build:${p.id}`);
                            try {
                              const res = await window.nexus.buildHostedProject(p.id);
                              toast({
                                tone: res.success ? 'success' : 'error',
                                text: res.success
                                  ? `Build de "${p.name}" concluído em ${res.durationMs} ms.`
                                  : res.error ?? `Falha ao compilar "${p.name}".`,
                              });
                            } catch (err) {
                              toast({
                                tone: 'error',
                                text: err instanceof Error ? err.message : 'Falha no build do projeto.',
                              });
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        >
                          <Hammer className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Build</span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={async () => {
                          try {
                            await window.nexus.createBackup(p.projectPath, p.name);
                            await refreshAux();
                            toast({ tone: 'success', text: `Backup .tar.gz criado para "${p.name}".` });
                          } catch (err) {
                            toast({
                              tone: 'error',
                              text: err instanceof Error ? err.message : 'Erro ao criar backup.',
                            });
                          }
                        }}
                      >
                        <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Backup</span>
                      </Button>
                      <Button
                        size="sm"
                        variant={running ? 'danger' : 'primary'}
                        loading={busyId === p.id}
                        onClick={() => void handleToggleProject(p)}
                      >
                        {running ? (
                          <Square className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{running ? 'Parar' : 'Iniciar'}</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remover ${p.name}`}
                        onClick={() =>
                          setConfirmAction({
                            title: 'Remover projeto do Host?',
                            description: `O projeto "${p.name}" será removido da lista de alojamento local. Os ficheiros originais no disco não serão apagados.`,
                            confirmLabel: 'Remover projeto',
                            run: async () => {
                              await window.nexus.removeHostedProject(p.id);
                              if (selected?.id === p.id) setSelected(null);
                              await onRefresh();
                              toast({ tone: 'info', text: `Projeto "${p.name}" removido do catálogo.` });
                            },
                          })
                        }
                      >
                        <Trash2 className="w-4 h-4" style={{ color: 'var(--nx-danger)' }} aria-hidden="true" />
                      </Button>
                    </div>
                  </TiltSurface>
                );
              })
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="nx-surface p-5 space-y-3" aria-labelledby="nx-env-editor-title">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="nx-env-editor-title" className="text-sm font-semibold nx-display">
                  Editor .env {selected ? `— ${selected.name}` : ''}
                </h2>
                {selected && (
                  <div className="flex items-center gap-2">
                    {envTemplates.length > 0 && (
                      <select
                        aria-label="Aplicar preset de variáveis .env"
                        defaultValue=""
                        onChange={(e) => {
                          const tpl = envTemplates.find((t) => t.id === e.target.value);
                          if (tpl) {
                            setEnvPairs((prev) => {
                              const map = new Map(prev.filter((p) => p.key.trim()).map((p) => [p.key.trim(), p.value]));
                              for (const item of tpl.pairs) {
                                map.set(item.key, item.value);
                              }
                              return Array.from(map.entries()).map(([key, value]) => ({ key, value }));
                            });
                          }
                          e.target.value = '';
                        }}
                        className="nx-input py-1 text-xs w-44"
                      >
                        <option value="">+ Aplicar Template .env</option>
                        {envTemplates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setShowSecrets((v) => !v)}>
                      {showSecrets ? (
                        <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{showSecrets ? 'Ocultar' : 'Mostrar'}</span>
                    </Button>
                  </div>
                )}
              </div>

              {!selected ? (
                <EmptyState
                  title="Nenhum projeto selecionado"
                  description='Clique no botão ".env" num projeto acima para inspecionar ou editar variáveis locais.'
                />
              ) : (
                <div className="space-y-2.5">
                  {envPairs.map((pair, i) => (
                    <div key={i} className="flex flex-col sm:flex-row gap-2 sm:items-center">
                      <input
                        value={pair.key}
                        aria-label={`Chave da variável ${i + 1}`}
                        onChange={(e) =>
                          setEnvPairs((prev) =>
                            prev.map((it, idx) => (idx === i ? { ...it, key: e.target.value } : it))
                          )
                        }
                        placeholder="CHAVE"
                        className="nx-input w-full sm:w-40 font-mono text-xs shrink-0"
                      />
                      <div className="flex gap-2 items-center flex-1 min-w-0">
                        <input
                          type={showSecrets ? 'text' : 'password'}
                          value={pair.value}
                          aria-label={`Valor da variável ${pair.key || i + 1}`}
                          onChange={(e) =>
                            setEnvPairs((prev) =>
                              prev.map((it, idx) => (idx === i ? { ...it, value: e.target.value } : it))
                            )
                          }
                          placeholder="valor"
                          className="nx-input flex-1 min-w-0 font-mono text-xs"
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Remover variável ${pair.key || i + 1}`}
                          onClick={() => setEnvPairs((prev) => prev.filter((_, idx) => idx !== i))}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setEnvPairs((prev) => [...prev, { key: '', value: '' }])}
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Variável</span>
                    </Button>
                    <Button size="sm" variant="primary" onClick={() => void handleSaveEnv()}>
                      Guardar .env
                    </Button>
                  </div>
                </div>
              )}
            </section>

            <section className="nx-terminal overflow-hidden flex flex-col" aria-labelledby="nx-host-console-title">
              <div
                className="px-4 py-3 border-b flex items-center justify-between font-sans"
                style={{ borderColor: 'rgba(255,255,255,0.08)' }}
              >
                <h2 id="nx-host-console-title" className="text-sm font-semibold flex items-center gap-2">
                  <Terminal className="w-3.5 h-3.5" style={{ color: 'var(--nx-accent-fg)' }} aria-hidden="true" />
                  <span>Consola de Eventos do Host</span>
                </h2>
                <span className="text-[11px] font-mono opacity-65 tabular-nums">{logs.length} eventos</span>
              </div>
              <div
                className="p-4 h-48 overflow-y-auto font-mono text-xs space-y-1 flex-1"
                style={{ color: 'var(--nx-terminal-text)' }}
              >
                {logs.length === 0 ? (
                  <span className="opacity-60">Sem registos de execução ainda.</span>
                ) : (
                  logs.slice(-40).map((l, i) => (
                    <div key={i}>
                      <span className="opacity-55">[{l.time}]</span>{' '}
                      <span style={{ color: 'var(--nx-accent-fg)' }}>[{l.category}]</span> {l.message}
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {backups.length > 0 && (
            <Panel
              title="Backups Portáveis (.tar.gz)"
              titleId="nx-backups-title"
              actions={<Badge tone="neutral">{backups.length} arquivo(s)</Badge>}
              flush
            >
              <div className="divide-y divide-[color:var(--nx-border)]">
                {backups.map((b) => (
                  <div key={b.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs nx-hover-row">
                    <div className="min-w-0">
                      <div className="font-medium text-[color:var(--nx-text)]">
                        {b.projectName} — <span className="font-mono">{b.fileName}</span>
                      </div>
                      <div className="text-[color:var(--nx-text-muted)] font-mono truncate max-w-2xl mt-0.5">
                        {b.filePath}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 tabular-nums">
                      <span className="font-mono text-[color:var(--nx-text-secondary)]">
                        {(b.sizeBytes / 1024).toFixed(1)} KB
                      </span>
                      <span className="text-[color:var(--nx-text-muted)]">
                        {formatDateTime(b.createdAt)}
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={backupVerifyId === b.id}
                        aria-label={`Verificar integridade do backup ${b.fileName}`}
                        onClick={async () => {
                          setBackupVerifyId(b.id);
                          try {
                            const result = await window.nexus.verifyBackup(b.id);
                            toast({
                              tone: 'success',
                              text: `Backup íntegro: ${result.entryCount} itens. Pode restaurá-lo para uma nova pasta.`,
                            });
                          } catch (err) {
                            toast({
                              tone: 'error',
                              text: err instanceof Error ? err.message : 'Falha ao verificar o backup.',
                            });
                          } finally {
                            setBackupVerifyId(null);
                          }
                        }}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Verificar</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={backupRestoreId === b.id}
                        aria-label={`Restaurar backup ${b.fileName}`}
                        onClick={async () => {
                          setBackupRestoreId(b.id);
                          try {
                            const destination = await window.nexus.selectFolder(
                              'Selecionar a pasta onde será criada uma cópia restaurada'
                            );
                            if (!destination) return;
                            const result = await window.nexus.restoreBackup(b.id, destination);
                            toast({
                              tone: 'success',
                              text: `Backup restaurado com ${result.entryCount} itens em ${result.restorePath}.`,
                            });
                          } catch (err) {
                            toast({
                              tone: 'error',
                              text: err instanceof Error ? err.message : 'Falha ao restaurar o backup.',
                            });
                          } finally {
                            setBackupRestoreId(null);
                          }
                        }}
                      >
                        <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Restaurar</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Eliminar backup ${b.fileName}`}
                        onClick={() =>
                          setConfirmAction({
                            title: 'Eliminar arquivo de backup?',
                            description: `O backup "${b.fileName}" será eliminado permanentemente do disco.`,
                            confirmLabel: 'Eliminar backup',
                            run: async () => {
                              await window.nexus.deleteBackup(b.id);
                              await refreshAux();
                              toast({ tone: 'info', text: `Backup ${b.fileName} eliminado.` });
                            },
                          })
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5" style={{ color: 'var(--nx-danger)' }} aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          )}
        </div>
      )}

      {subTab === 'templates' && (
        <div id="nx-host-panel-templates" role="tabpanel" aria-labelledby="nx-host-tab-templates" className="space-y-4">
          <Panel
            title="Gerador Rápido de Projetos"
            titleId="nx-tpl-title"
            description="Escolha uma arquitetura base para gerar e registar automaticamente no Cloud & Dev Host."
          >
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {TEMPLATE_CARDS.map((card) => {
                  const active = tplId === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => setTplId(card.id)}
                      className="nx-raised p-4 text-left space-y-1.5 nx-control"
                      style={{
                        borderColor: active ? 'var(--nx-accent)' : 'var(--nx-border)',
                        backgroundColor: active ? 'var(--nx-accent-soft)' : 'var(--nx-bg-raised)',
                      }}
                    >
                      <Badge tone={active ? 'accent' : 'neutral'}>{card.stack}</Badge>
                      <div className="text-sm font-semibold nx-display pt-1">{card.label}</div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--nx-text-secondary)' }}>
                        {card.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end pt-2 border-t" style={{ borderColor: 'var(--nx-border)' }}>
                <div>
                  <label htmlFor="nx-tpl-kind" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                    Template Base
                  </label>
                  <select
                    id="nx-tpl-kind"
                    value={tplId}
                    onChange={(e) => setTplId(e.target.value as HostTemplateId)}
                    className="nx-input"
                  >
                    <option value="static-landing">Site Estático HTML</option>
                    <option value="node-express-api">API Node HTTP / JSON</option>
                    <option value="vite-starter">Starter Vite + dist/</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="nx-tpl-name" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block mb-1">
                    Nome da Pasta do Projeto
                  </label>
                  <input
                    id="nx-tpl-name"
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    className="nx-input font-mono text-xs"
                  />
                </div>
                <Button variant="primary" loading={tplBusy} onClick={() => void handleCreateFromTemplate()}>
                  <FolderPlus className="w-4 h-4" aria-hidden="true" />
                  <span>Criar na Pasta...</span>
                </Button>
              </div>
            </div>
          </Panel>

          <Panel
            title="Diagnóstico do Ambiente Dev"
            titleId="nx-dev-tools"
            actions={
              <Button size="sm" variant="secondary" onClick={() => void refreshAux()}>
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reverificar PATH</span>
              </Button>
            }
            flush
          >
            <div className="divide-y divide-[color:var(--nx-border)] text-xs">
              {devTools.map((tool) => (
                <div key={tool.id} className="px-5 py-3.5 flex items-center justify-between gap-4 nx-hover-row">
                  <div>
                    <div className="font-semibold text-sm">{tool.name}</div>
                    <div className="font-mono mt-0.5" style={{ color: 'var(--nx-text-muted)' }}>
                      {tool.version || tool.hint}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {(tool.id === 'cloudflared' || tool.id === 'pocketbase') && !tool.available && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={binaryBusy === tool.id}
                        onClick={async () => {
                          setBinaryBusy(tool.id as 'cloudflared' | 'pocketbase');
                          try {
                            const res = await window.nexus.hostBinaryInstall(tool.id as 'cloudflared' | 'pocketbase');
                            toast({
                              tone: res.ok ? 'success' : 'error',
                              text: res.ok
                                ? `${tool.name} instalado em ${res.binaryPath}`
                                : (res.error ?? `Falha ao instalar ${tool.name}`),
                            });
                            await refreshAux();
                          } finally {
                            setBinaryBusy(null);
                          }
                        }}
                      >
                        Instalar
                      </Button>
                    )}
                    <Badge tone={tool.available ? 'success' : 'neutral'}>
                      {tool.available ? 'Instalado' : 'Não encontrado'}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}

      {subTab === 'tunnels' && (
        <div id="nx-host-panel-tunnels" role="tabpanel" aria-labelledby="nx-host-tab-tunnels" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Panel
            title="Túneis Públicos Temporários (Cloudflare Tunnel)"
            titleId="nx-tun-title"
            description="Exponha temporariamente um projeto ativo via HTTPS (.trycloudflare.com)."
            actions={
              <div className="flex items-center gap-2">
                {!tunnel?.available && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={binaryBusy === 'cloudflared'}
                    onClick={async () => {
                      setBinaryBusy('cloudflared');
                      try {
                        const res = await window.nexus.hostBinaryInstall('cloudflared');
                        toast({
                          tone: res.ok ? 'success' : 'error',
                          text: res.ok ? `cloudflared pronto em ${res.binaryPath}` : (res.error ?? 'Erro ao instalar'),
                        });
                        await refreshAux();
                      } finally {
                        setBinaryBusy(null);
                      }
                    }}
                  >
                    Instalar cloudflared
                  </Button>
                )}
                {tunnel?.active && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={async () => setTunnel(await window.nexus.hostTunnelStop())}
                  >
                    Parar Túnel
                  </Button>
                )}
              </div>
            }
          >
            <div className="space-y-3 text-xs">
              {tunnel && (
                <Notice tone={tunnel.active && tunnel.publicUrl ? 'success' : 'info'}>
                  {tunnel.message}
                  {tunnel.publicUrl && (
                    <div className="mt-1 font-mono">{tunnel.publicUrl}</div>
                  )}
                </Notice>
              )}
              {projects.filter((p) => p.status === 'running').length === 0 ? (
                <EmptyState title="Sem projetos ativos" description="Inicie um projeto em Projetos & WAF para abrir um túnel público." />
              ) : (
                <div className="flex flex-wrap gap-2">
                  {projects
                    .filter((p) => p.status === 'running')
                    .map((p) => (
                      <Button
                        key={p.id}
                        size="sm"
                        variant="secondary"
                        disabled={!tunnel?.available}
                        onClick={async () => setTunnel(await window.nexus.hostTunnelStart(p.id, p.port))}
                      >
                        Expor {p.name} (:{p.port})
                      </Button>
                    ))}
                </div>
              )}
            </div>
          </Panel>

          <Panel
            title="PocketBase Local Embutido"
            titleId="nx-pb-title"
            description="Base de dados em tempo real e autenticação local gerida pelo núcleo."
            actions={
              pocketbase?.available ? (
                <Button
                  size="sm"
                  variant={pocketbase.running ? 'danger' : 'primary'}
                  onClick={async () =>
                    setPocketbase(
                      pocketbase.running
                        ? await window.nexus.hostPocketBaseStop()
                        : await window.nexus.hostPocketBaseStart()
                    )
                  }
                >
                  {pocketbase.running ? 'Parar PocketBase' : 'Iniciar PocketBase'}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={binaryBusy === 'pocketbase'}
                  onClick={async () => {
                    setBinaryBusy('pocketbase');
                    try {
                      const res = await window.nexus.hostBinaryInstall('pocketbase');
                      toast({
                        tone: res.ok ? 'success' : 'error',
                        text: res.ok ? `PocketBase pronto em ${res.binaryPath}` : (res.error ?? 'Erro ao instalar'),
                      });
                      await refreshAux();
                    } finally {
                      setBinaryBusy(null);
                    }
                  }}
                >
                  Instalar PocketBase
                </Button>
              )
            }
          >
            {pocketbase && (
              <div className="space-y-3 text-xs">
                <Notice tone={pocketbase.running ? 'success' : 'info'}>{pocketbase.message}</Notice>
                {pocketbase.url && (
                  <Button size="sm" variant="secondary" onClick={() => void window.nexus.openExternalUrl(pocketbase.url!)}>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Abrir Painel PocketBase</span>
                  </Button>
                )}
              </div>
            )}
          </Panel>
        </div>
      )}

      {subTab === 'db-debug' && (
        <div id="nx-host-panel-db-debug" role="tabpanel" aria-labelledby="nx-host-tab-db-debug" className="space-y-4">
          <Panel
            title="AI Debugger da Consola do Host"
            titleId="nx-aidbg-title"
            actions={
              <Button size="sm" variant="primary" loading={aiDebugBusy} onClick={() => void handleAiDebugLogs()}>
                <Bot className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Analisar Logs com IA</span>
              </Button>
            }
          >
            {aiDebugReply ? (
              <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed">{aiDebugReply}</pre>
            ) : (
              <EmptyState title="Pronto a diagnosticar" description="Clique em 'Analisar Logs com IA' para receber diagnóstico dos eventos recentes do Host." />
            )}
          </Panel>

          <Panel
            title="Explorador SQLite (nexus.sqlite)"
            titleId="nx-sqlite-title"
            actions={
              <select
                aria-label="Selecionar tabela SQLite"
                value={selectedTable}
                onChange={async (e) => {
                  const t = e.target.value;
                  setSelectedTable(t);
                  if (t) setTableData(await window.nexus.dbQueryTable(t, 30));
                }}
                className="nx-input py-1 text-xs w-48 font-mono"
              >
                {tables.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            }
          >
            {!tableData || tableData.rows.length === 0 ? (
              <EmptyState title="Tabela vazia" description="Ainda não existem registos armazenados nesta tabela." />
            ) : (
              <div className="overflow-x-auto max-h-72 text-xs font-mono">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[color:var(--nx-border)]">
                      {tableData.columns.map((c) => (
                        <th key={c} className="py-2 pr-4 font-semibold text-[color:var(--nx-text-secondary)]">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--nx-border)]">
                    {tableData.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="nx-hover-row">
                        {tableData.columns.map((c) => (
                          <td key={c} className="py-2 pr-4 truncate max-w-[220px] text-[color:var(--nx-text-muted)]">
                            {String(row[c] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        title={confirmAction?.title ?? ''}
        description={confirmAction?.description ?? ''}
        confirmLabel={confirmAction?.confirmLabel ?? 'Confirmar'}
        danger
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          const action = confirmAction;
          setConfirmAction(null);
          if (action) await action.run();
        }}
      />
    </div>
  );
};

export const CloudHostView = React.memo(CloudHostViewInner);
