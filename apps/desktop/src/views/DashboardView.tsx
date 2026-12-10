import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Bot, FileText, FolderOpen, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { AIResponse, AuditLogEntry, HostedProject, ReportsOverview, TaskRecord } from '@nexus/contracts';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { MeterBar } from '../components/ui/MeterBar.js';
import { Notice } from '../components/ui/Notice.js';
import { EmptyState, PageHeader } from '../components/ui/PageHeader.js';
import { Panel } from '../components/ui/Panel.js';
import { useStatsHistory, useSystemStats } from '../store/systemStats.js';
import { Sparkline } from '../components/charts/Sparkline.js';
import { formatTime } from '../lib/format.js';

interface Props {
  projects: HostedProject[];
  tasks: TaskRecord[];
  logs: AuditLogEntry[];
  onNavigate: (tab: 'dashboard' | 'system' | 'cloud' | 'settings') => void;
  onClearAuditLogs?: () => Promise<void>;
}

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
    // Loaded once per visit; the explicit refresh button covers later changes and
    // avoids a filesystem scan on every audit event.
    void loadReportsOverview();
  }, []);

  const runningSites = projects.filter((p) => p.status === 'running').length;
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Visão Geral"
        description="Telemetria local, serviços ativos e gateway de inteligência artificial."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('system')}>
              Sistema & Proteção
            </Button>
            <Button variant="primary" size="sm" onClick={() => onNavigate('cloud')}>
              Gerir Projetos Cloud
            </Button>
          </>
        }
      />

      {/* Faixa métrica unificada com divisores hairline */}
      <section
        aria-label="Métricas do sistema"
        className="grid grid-cols-2 lg:grid-cols-4 nx-raised divide-y sm:divide-y-0 sm:divide-x overflow-hidden"
        style={{ borderColor: 'var(--nx-border)' }}
      >
        <button
          type="button"
          onClick={() => onNavigate('system')}
          className="group p-4 text-left space-y-1.5 hover:bg-[color:var(--nx-bg-hover)] transition-colors"
          aria-label="Abrir Sistema e Proteção a partir da utilização de CPU"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="nx-kicker">CPU ({stats?.cpuCores ?? '-'} núcleos)</div>
            <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" style={{ color: 'var(--nx-text-muted)' }} aria-hidden="true" />
          </div>
          <div className="flex items-end justify-between gap-2">
            <div className="font-semibold nx-kpi">{stats ? `${stats.cpuUsagePercent}%` : '--'}</div>
            <Sparkline
              values={cpuHistory}
              label="Tendência de CPU"
              tone={(stats?.cpuUsagePercent ?? 0) > 85 ? 'var(--nx-danger)' : (stats?.cpuUsagePercent ?? 0) > 65 ? 'var(--nx-warning)' : 'var(--nx-accent-fg)'}
            />
          </div>
          <MeterBar
            value={stats?.cpuUsagePercent ?? 0}
            tone={(stats?.cpuUsagePercent ?? 0) > 85 ? 'danger' : (stats?.cpuUsagePercent ?? 0) > 65 ? 'warning' : 'accent'}
            label="Utilização de CPU"
          />
          <div className="text-xs truncate pt-0.5" style={{ color: 'var(--nx-text-secondary)' }}>
            {stats?.cpuModel ?? 'A ler hardware...'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('system')}
          className="group p-4 text-left space-y-1.5 hover:bg-[color:var(--nx-bg-hover)] transition-colors"
          aria-label="Abrir Sistema e Proteção a partir da utilização de memória"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="nx-kicker">Memória RAM</div>
            <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" style={{ color: 'var(--nx-text-muted)' }} aria-hidden="true" />
          </div>
          <div className="flex items-end justify-between gap-2">
            <div className="font-semibold nx-kpi">{stats ? `${stats.usedMemPercent}%` : '--'}</div>
            <Sparkline
              values={ramHistory}
              label="Tendência de memória RAM"
              tone={(stats?.usedMemPercent ?? 0) > 85 ? 'var(--nx-danger)' : (stats?.usedMemPercent ?? 0) > 70 ? 'var(--nx-warning)' : 'var(--nx-info)'}
            />
          </div>
          <MeterBar
            value={stats?.usedMemPercent ?? 0}
            tone={(stats?.usedMemPercent ?? 0) > 85 ? 'danger' : (stats?.usedMemPercent ?? 0) > 70 ? 'warning' : 'info'}
            label="Utilização de Memória RAM"
          />
          <div className="text-xs tabular-nums pt-0.5" style={{ color: 'var(--nx-text-secondary)' }}>
            {freeRamGb} GB livres de {totalRamGb} GB
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('cloud')}
          className="group p-4 text-left space-y-1 hover:bg-[color:var(--nx-bg-hover)] transition-colors"
          aria-label="Abrir Cloud e Dev Host a partir dos sites locais"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="nx-kicker">Sites & APIs Locais</div>
            <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" style={{ color: 'var(--nx-text-muted)' }} aria-hidden="true" />
          </div>
          <div className="font-semibold nx-kpi">
            {runningSites} <span className="text-sm font-normal" style={{ color: 'var(--nx-text-muted)' }}>/ {projects.length}</span>
          </div>
          <div className="text-xs font-mono" style={{ color: 'var(--nx-text-secondary)' }}>
            LAN {stats?.localIp ?? '127.0.0.1'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="group p-4 text-left space-y-1 hover:bg-[color:var(--nx-bg-hover)] transition-colors"
          aria-label="Abrir Definições a partir do ambiente ativo"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="nx-kicker">Ambiente Ativo</div>
            <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" style={{ color: 'var(--nx-text-muted)' }} aria-hidden="true" />
          </div>
          <div className="font-semibold capitalize tracking-tight nx-kpi">{stats?.platform ?? '--'}</div>
          <div className="text-xs truncate" style={{ color: 'var(--nx-text-secondary)' }}>
            {stats?.hostname ?? ''} ({stats?.arch ?? ''})
          </div>
        </button>
      </section>

      {/* Bancada AI Gateway */}
      <section className="p-4 nx-raised space-y-3" aria-labelledby="nx-ai-heading">
        <div className="flex items-center justify-between gap-2">
          <h2 id="nx-ai-heading" className="text-sm font-semibold">
            AI Gateway Unificado
          </h2>
          <Badge tone="neutral">Cofre / Ollama / Offline</Badge>
        </div>
        <form onSubmit={handleAskAI} className="flex flex-col sm:flex-row gap-2">
          <label htmlFor="nx-ai-prompt" className="sr-only">
            Pedido técnico para o AI Gateway
          </label>
          <input
            id="nx-ai-prompt"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="Coloque uma questão técnica ou peça diagnóstico..."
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
            className="p-3.5 rounded-md border text-sm space-y-1.5"
            style={{ backgroundColor: 'var(--nx-bg-canvas)', borderColor: 'var(--nx-border)' }}
          >
            <div className="text-xs flex items-center justify-between" style={{ color: 'var(--nx-text-muted)' }}>
              <span>
                Motor: <strong style={{ color: 'var(--nx-text-primary)' }}>{aiReply.providerUsed}</strong> ({aiReply.model})
              </span>
              {!aiReply.ok && <Badge tone="danger">{aiReply.error}</Badge>}
            </div>
            <pre className="whitespace-pre-wrap font-sans leading-relaxed">{aiReply.text}</pre>
          </div>
        )}
      </section>

      {/* Tabelas operacionais divididas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="nx-surface overflow-hidden" aria-labelledby="nx-tasks-heading">
          <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: 'var(--nx-border)' }}>
            <h2 id="nx-tasks-heading" className="text-sm font-semibold">
              Tarefas Recentes
            </h2>
            <span className="text-xs tabular-nums" style={{ color: 'var(--nx-text-muted)' }}>
              {tasks.length} registos
            </span>
          </div>
          {tasks.length === 0 ? (
            <div className="p-4">
              <EmptyState title="Sem tarefas executadas" description="As operações de limpeza, scan ou deploy aparecerão aqui em tempo real." />
            </div>
          ) : (
            <div className="divide-y max-h-64 overflow-y-auto" style={{ borderColor: 'var(--nx-border)' }}>
              {tasks.slice(0, 8).map((t) => (
                <div key={t.id} className="px-4 py-2.5 text-xs space-y-1.5" style={{ borderColor: 'var(--nx-border)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium truncate">{t.title}</span>
                    <Badge tone={t.status === 'failed' ? 'danger' : t.status === 'completed' ? 'success' : 'accent'}>
                      <span className="tabular-nums">{t.progress}%</span>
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
        </section>

        <section className="nx-surface overflow-hidden" aria-labelledby="nx-audit-heading">
          <div className="px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--nx-border)' }}>
            <h2 id="nx-audit-heading" className="text-sm font-semibold">
              Registo de Auditoria (SQLite)
            </h2>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--nx-text-muted)' }} aria-hidden="true" />
                <label htmlFor="nx-audit-filter" className="sr-only">
                  Filtrar registos de auditoria
                </label>
                <input
                  id="nx-audit-filter"
                  value={auditFilter}
                  onChange={(e) => setAuditFilter(e.target.value)}
                  placeholder="Filtrar módulo..."
                  className="nx-input pl-7 py-1 text-xs w-36"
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
            <div className="p-4">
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
            <div className="divide-y max-h-64 overflow-y-auto" style={{ borderColor: 'var(--nx-border)' }}>
              {filteredLogs.slice(0, 12).map((l, idx) => (
                <div
                  key={l.id ?? idx}
                  className="px-4 py-2.5 flex items-start justify-between gap-3 text-xs"
                  style={{ borderColor: 'var(--nx-border)' }}
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">
                      <span className="font-mono text-[11px]" style={{ color: 'var(--nx-accent-fg)' }}>
                        [{l.moduleId}]
                      </span>{' '}
                      {l.action}
                    </div>
                    <div className="truncate" style={{ color: 'var(--nx-text-secondary)' }}>
                      {l.details}
                    </div>
                  </div>
                  <span className="tabular-nums shrink-0" style={{ color: 'var(--nx-text-muted)' }}>
                    {formatTime(l.createdAt)}
                  </span>
                </div>
              ))}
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
                <div key={f.path} className="py-2 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium flex items-center gap-2">
                      <span className="truncate">{f.name}</span>
                      <Badge tone="neutral">{f.category}</Badge>
                    </div>
                    <div className="font-mono text-[11px] truncate max-w-xl" style={{ color: 'var(--nx-text-muted)' }}>
                      {f.path}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 tabular-nums shrink-0">
                    <span style={{ color: 'var(--nx-text-secondary)' }}>{(f.sizeBytes / 1024).toFixed(1)} KB</span>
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
