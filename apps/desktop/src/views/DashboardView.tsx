import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  Cpu,
  FileText,
  FolderOpen,
  LayoutDashboard,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AIResponse, AuditLogEntry, HostedProject, ReportsOverview, TaskRecord } from '@nexus/contracts';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { MeterBar } from '../components/ui/MeterBar.js';
import { Notice } from '../components/ui/Notice.js';
import { EmptyState, PageHeader } from '../components/ui/PageHeader.js';
import { Panel } from '../components/ui/Panel.js';
import { RadialGauge } from '../components/charts/RadialGauge.js';
import { Sparkline } from '../components/charts/Sparkline.js';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.js';
import { StaggerGroup } from '../components/motion/StaggerGroup.js';
import { TiltSurface } from '../components/motion/TiltSurface.js';
import { formatTime } from '../lib/format.js';
import { useStatsHistory, useSystemStats } from '../store/systemStats.js';

interface Props {
  projects: HostedProject[];
  tasks: TaskRecord[];
  logs: AuditLogEntry[];
  onNavigate: (tab: 'dashboard' | 'system' | 'cloud' | 'settings') => void;
  onClearAuditLogs?: () => Promise<void>;
}

const AI_QUICK_PROMPTS = [
  'Diagnosticar consumo de memória',
  'Auditar serviços e portas locais',
  'Sugerir otimização de build',
];

export const DashboardView: React.FC<Props> = ({
  projects,
  tasks,
  logs,
  onNavigate,
  onClearAuditLogs,
}) => {
  const stats = useSystemStats();
  const history = useStatsHistory();
  const cpuHistory = history.map((sample) => sample.cpu);
  const ramHistory = history.map((sample) => sample.ram);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiReply, setAiReply] = useState<AIResponse | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState('');
  const [reports, setReports] = useState<ReportsOverview | null>(null);

  const loadReportsOverview = async () => {
    try {
      const overview = await window.nexus.reportsOverview();
      setReports(overview?.summary ? overview : null);
    } catch {
      // ignore offline preview
    }
  };

  useEffect(() => {
    void loadReportsOverview();
  }, []);

  const runningSites = projects.filter((p) => p.status === 'running').length;
  const cpuUsage = stats?.cpuUsagePercent ?? 0;
  const memUsage = stats?.usedMemPercent ?? 0;
  const totalRamGb = stats ? (stats.totalMemBytes / 1024 ** 3).toFixed(1) : '--';
  const freeRamGb = stats ? (stats.freeMemBytes / 1024 ** 3).toFixed(1) : '--';

  const filteredLogs = useMemo(() => {
    const q = auditFilter.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.moduleId.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q)
    );
  }, [logs, auditFilter]);

  const handleAskAI = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim() || aiLoading) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await window.nexus.askAI({
        prompt: aiPrompt,
        systemInstruction: 'És o assistente técnico do AStrians Nexus. Responde de forma direta e prática em Português.',
      });
      setAiReply(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Falha ao consultar o AI Gateway.');
    } finally {
      setAiLoading(false);
    }
  };

  const cpuTone = cpuUsage > 85 ? 'danger' : cpuUsage > 65 ? 'warning' : 'accent';
  const ramTone = memUsage > 85 ? 'danger' : memUsage > 70 ? 'warning' : 'info';

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Núcleo Local • Telemetria em Direto"
        icon={<LayoutDashboard className="w-4 h-4" />}
        title="Visão Geral"
        description="Telemetria de hardware, serviços hospedados localmente e gateway unificado de inteligência artificial."
        actions={
          <>
            {stats?.hostname && (
              <Badge tone="neutral" className="hidden sm:inline-flex font-mono">
                {stats.hostname} · {stats.arch}
              </Badge>
            )}
            <Button variant="secondary" size="sm" onClick={() => onNavigate('system')}>
              Sistema & Proteção
            </Button>
            <Button variant="primary" size="sm" onClick={() => onNavigate('cloud')}>
              Gerir Projetos Cloud
            </Button>
          </>
        }
      />

      {/* Asymmetric Bento Telemetry Grid */}
      <StaggerGroup className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" aria-label="Métricas do sistema">
        <TiltSurface className="nx-raised overflow-hidden">
          <button
            type="button"
            onClick={() => onNavigate('system')}
            className="group w-full h-full p-5 text-left flex flex-col justify-between gap-4"
            aria-label="Abrir Sistema e Proteção a partir da utilização de CPU"
          >
            <div className="flex items-start justify-between gap-2 w-full">
              <div>
                <div className="nx-kicker">Processamento</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--nx-text-secondary)' }}>
                  {stats?.cpuCores ?? '-'} núcleos lógicos
                </div>
              </div>
              <ArrowUpRight
                className="w-4 h-4 opacity-40 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all"
                style={{ color: 'var(--nx-accent-fg)' }}
                aria-hidden="true"
              />
            </div>

            <div className="flex items-center justify-between gap-3 w-full">
              <div className="flex items-center gap-3">
                <RadialGauge
                  value={cpuUsage}
                  size={56}
                  strokeWidth={5}
                  tone={cpuTone}
                  label="Utilização de CPU"
                  centerLabel={
                    <Cpu className="w-4 h-4" style={{ color: `var(--nx-${cpuTone === 'accent' ? 'accent-fg' : cpuTone})` }} aria-hidden="true" />
                  }
                />
                <div className="font-semibold nx-kpi">
                  {stats ? <AnimatedNumber value={cpuUsage} suffix="%" /> : '--'}
                </div>
              </div>
              <Sparkline
                values={cpuHistory}
                label="Tendência de CPU"
                tone={cpuUsage > 85 ? 'var(--nx-danger)' : cpuUsage > 65 ? 'var(--nx-warning)' : 'var(--nx-accent-fg)'}
              />
            </div>

            <div className="text-[11px] font-mono truncate w-full pt-2 border-t" style={{ borderColor: 'var(--nx-border)', color: 'var(--nx-text-muted)' }}>
              {stats?.cpuModel ?? 'A ler arquitetura...'}
            </div>
          </button>
        </TiltSurface>

        <TiltSurface className="nx-raised overflow-hidden">
          <button
            type="button"
            onClick={() => onNavigate('system')}
            className="group w-full h-full p-5 text-left flex flex-col justify-between gap-4"
            aria-label="Abrir Sistema e Proteção a partir da utilização de memória"
          >
            <div className="flex items-start justify-between gap-2 w-full">
              <div>
                <div className="nx-kicker">Memória RAM</div>
                <div className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--nx-text-secondary)' }}>
                  {freeRamGb} GB livres de {totalRamGb} GB
                </div>
              </div>
              <ArrowUpRight
                className="w-4 h-4 opacity-40 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all"
                style={{ color: 'var(--nx-info)' }}
                aria-hidden="true"
              />
            </div>

            <div className="flex items-center justify-between gap-3 w-full">
              <div className="flex items-center gap-3">
                <RadialGauge
                  value={memUsage}
                  size={56}
                  strokeWidth={5}
                  tone={ramTone}
                  label="Utilização de Memória RAM"
                  centerLabel={
                    <span className="text-[10px] font-mono font-semibold tabular-nums" style={{ color: 'var(--nx-text-secondary)' }}>
                      {totalRamGb}G
                    </span>
                  }
                />
                <div className="font-semibold nx-kpi">
                  {stats ? <AnimatedNumber value={memUsage} suffix="%" /> : '--'}
                </div>
              </div>
              <Sparkline
                values={ramHistory}
                label="Tendência de memória RAM"
                tone={memUsage > 85 ? 'var(--nx-danger)' : memUsage > 70 ? 'var(--nx-warning)' : 'var(--nx-info)'}
              />
            </div>

            <MeterBar
              value={memUsage}
              tone={ramTone}
              label="Utilização de Memória RAM"
            />
          </button>
        </TiltSurface>

        <TiltSurface className="nx-raised overflow-hidden">
          <button
            type="button"
            onClick={() => onNavigate('cloud')}
            className="group w-full h-full p-5 text-left flex flex-col justify-between gap-4"
            aria-label="Abrir Cloud e Dev Host a partir dos sites locais"
          >
            <div className="flex items-start justify-between gap-2 w-full">
              <div>
                <div className="nx-kicker">Cloud & Edge Local</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--nx-text-secondary)' }}>
                  Endpoints geridos
                </div>
              </div>
              <ArrowUpRight
                className="w-4 h-4 opacity-40 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all"
                style={{ color: 'var(--nx-success)' }}
                aria-hidden="true"
              />
            </div>

            <div className="flex items-baseline justify-between gap-2 w-full">
              <div className="font-semibold nx-kpi flex items-baseline gap-1.5">
                <AnimatedNumber value={runningSites} />
                <span className="text-sm font-sans font-normal" style={{ color: 'var(--nx-text-muted)' }}>
                  / {projects.length} ativos
                </span>
              </div>
              <div className="flex items-center gap-1.5" aria-hidden="true">
                {projects.slice(0, 5).map((p) => (
                  <span
                    key={p.id}
                    className="w-2 h-2 rounded-full"
                    style={{
                      backgroundColor: p.status === 'running' ? 'var(--nx-success)' : 'var(--nx-border-strong)',
                    }}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono w-full pt-2 border-t" style={{ borderColor: 'var(--nx-border)', color: 'var(--nx-text-muted)' }}>
              <span className="inline-flex items-center gap-1.5">
                <Server className="w-3 h-3" aria-hidden="true" />
                LAN {stats?.localIp ?? '127.0.0.1'}
              </span>
              <span style={{ color: runningSites > 0 ? 'var(--nx-success)' : 'var(--nx-text-muted)' }}>
                {runningSites > 0 ? 'ONLINE' : 'STANDBY'}
              </span>
            </div>
          </button>
        </TiltSurface>

        <TiltSurface className="nx-raised overflow-hidden">
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="group w-full h-full p-5 text-left flex flex-col justify-between gap-4"
            aria-label="Abrir Definições a partir do ambiente ativo"
          >
            <div className="flex items-start justify-between gap-2 w-full">
              <div>
                <div className="nx-kicker">Ambiente Ativo</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--nx-text-secondary)' }}>
                  Plataforma & cofre
                </div>
              </div>
              <ArrowUpRight
                className="w-4 h-4 opacity-40 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all"
                style={{ color: 'var(--nx-iris)' }}
                aria-hidden="true"
              />
            </div>

            <div className="space-y-1">
              <div className="font-semibold capitalize nx-kpi">{stats?.platform ?? '--'}</div>
              <div className="text-xs font-mono truncate" style={{ color: 'var(--nx-text-secondary)' }}>
                {stats?.hostname ?? 'localhost'} ({stats?.arch ?? 'x64'})
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] w-full pt-2 border-t" style={{ borderColor: 'var(--nx-border)', color: 'var(--nx-text-muted)' }}>
              <span>Tarefas recentes</span>
              <Badge tone="neutral">{tasks.length} registos</Badge>
            </div>
          </button>
        </TiltSurface>
      </StaggerGroup>

      {/* Signature AI Gateway Workbench */}
      <section className="nx-ai-workbench p-5 space-y-4" aria-labelledby="nx-ai-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="w-8 h-8 rounded-[var(--nx-radius-sm)] flex items-center justify-center border"
              style={{
                backgroundColor: 'var(--nx-iris-soft)',
                borderColor: 'rgba(167, 139, 250, 0.25)',
                color: 'var(--nx-iris)',
              }}
              aria-hidden="true"
            >
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <h2 id="nx-ai-heading" className="text-sm font-semibold nx-display">
                AI Gateway Unificado
              </h2>
              <p className="text-xs" style={{ color: 'var(--nx-text-muted)' }}>
                Roteamento inteligente entre Google Gemini (Cofre), Ollama local e heurística offline.
              </p>
            </div>
          </div>
          <Badge tone="neutral">Cofre / Ollama / Offline</Badge>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {AI_QUICK_PROMPTS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => setAiPrompt(suggestion)}
              className="px-2.5 py-1 rounded-full text-[11px] font-medium border nx-control nx-hover-row"
              style={{
                backgroundColor: 'var(--nx-bg-surface)',
                borderColor: 'var(--nx-border)',
                color: 'var(--nx-text-secondary)',
              }}
            >
              {suggestion}
            </button>
          ))}
        </div>

        <form onSubmit={handleAskAI} className="flex flex-col sm:flex-row gap-2.5">
          <label htmlFor="nx-ai-prompt" className="sr-only">
            Pedido técnico para o AI Gateway
          </label>
          <input
            id="nx-ai-prompt"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="Coloque uma questão técnica ou peça diagnóstico do sistema..."
            className="nx-input flex-1 min-w-0"
          />
          <Button type="submit" variant="primary" loading={aiLoading} disabled={!aiPrompt.trim()}>
            <Bot className="w-4 h-4" aria-hidden="true" />
            <span>{aiLoading ? 'A processar...' : 'Consultar'}</span>
          </Button>
        </form>
        {aiError && <Notice tone="error">{aiError}</Notice>}
        {aiReply && (
          <div
            className="p-4 rounded-[var(--nx-radius-md)] border text-sm space-y-2"
            style={{ backgroundColor: 'var(--nx-bg-surface)', borderColor: 'var(--nx-border)' }}
          >
            <div className="text-xs flex flex-wrap items-center justify-between gap-2" style={{ color: 'var(--nx-text-muted)' }}>
              <span className="font-mono">
                Motor: <strong style={{ color: 'var(--nx-text-primary)' }}>{aiReply.providerUsed}</strong> ({aiReply.model})
              </span>
              {!aiReply.ok && <Badge tone="danger">{aiReply.error}</Badge>}
            </div>
            <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed">{aiReply.text}</pre>
          </div>
        )}
      </section>

      {/* Operational Split: Live Tasks + Audit Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel
          title="Fila de Tarefas em Tempo Real"
          titleId="nx-tasks-heading"
          actions={
            <Badge tone="neutral" className="font-mono">
              {tasks.length} registos
            </Badge>
          }
          flush
        >
          {tasks.length === 0 ? (
            <div className="p-5">
              <EmptyState title="Sem tarefas executadas" description="As operações de limpeza, scan ou deploy aparecerão aqui em tempo real." />
            </div>
          ) : (
            <div className="divide-y max-h-72 overflow-y-auto" style={{ borderColor: 'var(--nx-border)' }}>
              {tasks.slice(0, 8).map((t) => (
                <div key={t.id} className="px-5 py-3.5 text-xs space-y-2 nx-hover-row" style={{ borderColor: 'var(--nx-border)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[13px] truncate">{t.title}</span>
                    <Badge tone={t.status === 'failed' ? 'danger' : t.status === 'completed' ? 'success' : 'accent'}>
                      <span className="tabular-nums font-mono">{t.progress}%</span>
                    </Badge>
                  </div>
                  <MeterBar
                    value={t.progress}
                    tone={t.status === 'failed' ? 'danger' : t.status === 'completed' ? 'success' : 'accent'}
                    label={t.title}
                  />
                  <div className="truncate" style={{ color: 'var(--nx-text-muted)' }}>
                    {t.message}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <section className="nx-surface overflow-hidden" aria-labelledby="nx-audit-heading">
          <div className="px-5 py-3 border-b flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--nx-border)' }}>
            <h2 id="nx-audit-heading" className="text-sm font-semibold nx-display">
              Linha Temporal de Auditoria (SQLite)
            </h2>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--nx-text-muted)' }} aria-hidden="true" />
                <label htmlFor="nx-audit-filter" className="sr-only">
                  Filtrar registos de auditoria
                </label>
                <input
                  id="nx-audit-filter"
                  value={auditFilter}
                  onChange={(e) => setAuditFilter(e.target.value)}
                  placeholder="Filtrar módulo..."
                  className="nx-input pl-8 py-1 text-xs w-36"
                />
              </div>
              {onClearAuditLogs && logs.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Limpar registos de auditoria"
                  onClick={() => void onClearAuditLogs()}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
          {filteredLogs.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title={logs.length === 0 ? 'Sem eventos registados' : 'Sem correspondências para o filtro'}
                description={
                  logs.length === 0
                    ? 'Eventos de segurança, configuração e servidor serão auditados aqui.'
                    : 'Limpe o campo de filtro acima para ver todos os eventos.'
                }
              />
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto px-5 py-3 space-y-3">
              {filteredLogs.slice(0, 12).map((l, idx) => {
                const sevColor =
                  l.severity === 'critical' || l.severity === 'error'
                    ? 'var(--nx-danger)'
                    : l.severity === 'warning'
                      ? 'var(--nx-warning)'
                      : 'var(--nx-accent-fg)';
                return (
                  <div
                    key={l.id ?? idx}
                    className="relative pl-5 pb-3 border-l text-xs last:pb-0"
                    style={{ borderColor: 'var(--nx-border)' }}
                  >
                    <span
                      className="w-2 h-2 rounded-full absolute -left-[4.5px] top-1.5"
                      style={{ backgroundColor: sevColor }}
                      aria-hidden="true"
                    />
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium truncate">
                          <span className="font-mono text-[11px]" style={{ color: 'var(--nx-accent-fg)' }}>
                            [{l.moduleId}]
                          </span>{' '}
                          {l.action}
                        </div>
                        <div className="truncate mt-0.5" style={{ color: 'var(--nx-text-secondary)' }}>
                          {l.details}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] tabular-nums shrink-0" style={{ color: 'var(--nx-text-muted)' }}>
                        {formatTime(l.createdAt)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Centro Unificado de Relatórios & Métricas Históricas */}
      <Panel
        title="Centro Unificado de Relatórios & Métricas Históricas"
        titleId="nx-reports-center-title"
        description="Consolidação de eventos SQLite, capturas, backups e relatórios HTML gerados localmente."
        actions={
          <Button size="sm" variant="secondary" onClick={() => void loadReportsOverview()}>
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Atualizar</span>
          </Button>
        }
      >
        <div className="space-y-4">
          {reports && (
            <div className="flex flex-wrap gap-2 text-xs tabular-nums">
              <Badge tone="neutral">Auditoria: {reports.summary.auditLogsCount}</Badge>
              <Badge tone="neutral">Tarefas: {reports.summary.tasksCount}</Badge>
              <Badge tone="accent">RadarInvest: {reports.summary.investRunsCount}</Badge>
              <Badge tone="neutral">Capturas: {reports.summary.mediaCapturesCount}</Badge>
              <Badge tone="neutral">Backups: {reports.summary.backupsCount}</Badge>
              <Badge tone={reports.summary.quarantineCount > 0 ? 'warning' : 'neutral'}>
                Quarentena: {reports.summary.quarantineCount}
              </Badge>
              <Badge tone="neutral">Jobs: {reports.summary.scheduledJobsCount}</Badge>
            </div>
          )}
          {!reports || reports.files.length === 0 ? (
            <EmptyState
              icon={<FileText className="w-5 h-5" />}
              title="Sem ficheiros de relatório gerados ainda"
              description="Exporte relatórios HTML no Canivete Suíço / Media Capture ou crie backups no Cloud Host."
            />
          ) : (
            <div className="divide-y divide-[color:var(--nx-border)] max-h-56 overflow-y-auto text-xs">
              {reports.files.slice(0, 12).map((f) => (
                <div key={f.path} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium flex items-center gap-2">
                      <span className="truncate">{f.name}</span>
                      <Badge tone="neutral">{f.category}</Badge>
                    </div>
                    <div className="font-mono text-[11px] truncate max-w-xl mt-0.5" style={{ color: 'var(--nx-text-muted)' }}>
                      {f.path}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 tabular-nums shrink-0">
                    <span className="font-mono" style={{ color: 'var(--nx-text-secondary)' }}>
                      {(f.sizeBytes / 1024).toFixed(1)} KB
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        const parent = f.path.replace(/[\\/][^\\/]+$/, '');
                        if (parent) void window.nexus.mediaOpenFolder(parent);
                      }}
                    >
                      <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Pasta</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
};
