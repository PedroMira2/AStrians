import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Battery,
  Cpu,
  FileText,
  HardDrive,
  Network,
  Play,
  RefreshCw,
  Search,
  Wrench,
} from 'lucide-react';
import type {
  ToolkitActionResult,
  ToolkitDiskInfo,
  ToolkitDriverEntry,
  ToolkitHealthReport,
  ToolkitNetDiagResult,
  ToolkitProgramEntry,
} from '@nexus/contracts';
import {
  Badge,
  Button,
  EmptyState,
  FilterPills,
  MeterBar,
  Notice,
  PageHeader,
  Panel,
  Tabs,
  type TabItem,
  useToast,
} from '../components/ui/index.js';

type ToolkitSubTab = 'actions' | 'health' | 'disks-net' | 'inventory';

const MAINTENANCE_ACTIONS: Array<{ id: string; label: string; description: string }> = [
  { id: 'cleanup-caches', label: 'Limpeza de Caches', description: 'Remove ficheiros temporários e caches seguros de navegadores.' },
  { id: 'clear-icon-thumb', label: 'Miniaturas & Ícones', description: 'Limpa cache de thumbnails do ambiente gráfico.' },
  { id: 'flush-dns', label: 'Flush Cache DNS', description: 'Reinicia resolução DNS local (systemd-resolved / ipconfig).' },
  { id: 'optimize-disk', label: 'Estado TRIM / Discos', description: 'Verifica capacidade DISCARD/TRIM e saúde dos volumes.' },
  { id: 'repair-packages-check', label: 'Auditoria de Pacotes', description: 'Executa verificação dpkg --audit (Linux) ou DISM CheckHealth (Win).' },
  { id: 'privacy-telemetry-audit', label: 'Auditoria Privacidade', description: 'Inspeciona entradas de arranque e serviços de telemetria.' },
  { id: 'export-html-report', label: 'Exportar Relatório HTML', description: 'Gera relatório completo em Downloads/Nexus_Relatorios.' },
];

export const ToolkitView: React.FC = () => {
  const { toast } = useToast();
  const [subTab, setSubTab] = useState<ToolkitSubTab>('actions');
  const [health, setHealth] = useState<ToolkitHealthReport | null>(null);
  const [disks, setDisks] = useState<ToolkitDiskInfo[]>([]);
  const [netDiag, setNetDiag] = useState<ToolkitNetDiagResult | null>(null);
  const [programs, setPrograms] = useState<ToolkitProgramEntry[]>([]);
  const [drivers, setDrivers] = useState<ToolkitDriverEntry[]>([]);
  const [invMode, setInvMode] = useState<'programs' | 'drivers'>('programs');
  const [invQuery, setInvQuery] = useState('');
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [actionResult, setActionResult] = useState<ToolkitActionResult | null>(null);

  const loadHealthAndDisks = async () => {
    try {
      const [h, d, n] = await Promise.all([
        window.nexus.toolkitHealth(),
        window.nexus.toolkitDisks(),
        window.nexus.toolkitNetDiag(),
      ]);
      setHealth(h ?? null);
      setDisks(Array.isArray(d) ? d : []);
      setNetDiag(n ?? null);
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Falha ao recolher telemetria do sistema.' });
    }
  };

  const loadInventory = async () => {
    try {
      const [progs, drv] = await Promise.all([
        window.nexus.toolkitPrograms(),
        window.nexus.toolkitDrivers(),
      ]);
      setPrograms(Array.isArray(progs) ? progs : []);
      setDrivers(Array.isArray(drv) ? drv : []);
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Falha ao carregar inventário.' });
    }
  };

  useEffect(() => {
    void loadHealthAndDisks();
    void loadInventory();
  }, []);

  const handleRunAction = async (actionId: string) => {
    if (runningAction) return;
    setRunningAction(actionId);
        try {
      const res = await window.nexus.toolkitRun(actionId);
      setActionResult(res);
      await loadHealthAndDisks();
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : `Erro ao executar ${actionId}.` });
    } finally {
      setRunningAction(null);
    }
  };

  const filteredPrograms = useMemo(() => {
    const q = invQuery.trim().toLowerCase();
    if (!q) return programs;
    return programs.filter((p) => p.name.toLowerCase().includes(q) || p.source.toLowerCase().includes(q));
  }, [programs, invQuery]);

  const filteredDrivers = useMemo(() => {
    const q = invQuery.trim().toLowerCase();
    if (!q) return drivers;
    return drivers.filter((d) => d.name.toLowerCase().includes(q) || d.description.toLowerCase().includes(q));
  }, [drivers, invQuery]);

  const tabs: TabItem<ToolkitSubTab>[] = [
    { id: 'actions', label: 'Ações & Manutenção', icon: Wrench },
    { id: 'health', label: 'Saúde, Bateria & Processos', icon: Activity },
    { id: 'disks-net', label: 'Discos SMART & Rede', icon: HardDrive },
    { id: 'inventory', label: 'Programas & Drivers', icon: FileText, count: programs.length },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Canivete Suíço Pro"
        description="Suite completa de diagnóstico, otimização de discos, fluidez de rede, inventário de software/drivers e manutenção automatizada para Linux e Windows."
        actions={
          <Button
            variant="primary"
            loading={runningAction === 'full'}
            disabled={runningAction !== null && runningAction !== 'full'}
            onClick={() => void handleRunAction('full')}
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>{runningAction === 'full' ? 'A executar fluxo...' : 'Executar Fluxo Completo'}</span>
          </Button>
        }
      />


      <Tabs
        items={tabs}
        activeId={subTab}
        onChange={setSubTab}
        ariaLabel="Secções do Canivete Suíço Pro"
        idPrefix="nx-tk"
      />

      {subTab === 'actions' && (
        <div
          id="nx-tk-panel-actions"
          role="tabpanel"
          aria-labelledby="nx-tk-tab-actions"
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {MAINTENANCE_ACTIONS.map((item) => (
              <div key={item.id} className="nx-surface p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold" style={{ color: 'var(--nx-text-primary)' }}>
                    {item.label}
                  </div>
                  <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--nx-text-secondary)' }}>
                    {item.description}
                  </p>
                </div>
                <div>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={runningAction === item.id}
                    disabled={runningAction !== null && runningAction !== item.id}
                    onClick={() => void handleRunAction(item.id)}
                  >
                    Executar
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {actionResult && (
            <section className="nx-terminal p-4 space-y-2" aria-label="Consola do Canivete Suíço">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold font-sans">{actionResult.title}</span>
                <span className="tabular-nums opacity-75">{actionResult.durationMs} ms</span>
              </div>
              <pre className="text-xs max-h-60 overflow-y-auto whitespace-pre-wrap">
                {actionResult.logs.join('\n')}
              </pre>
              {actionResult.reportPath && (
                <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs font-sans">
                  <span className="truncate font-mono">{actionResult.reportPath}</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const parent = actionResult.reportPath!.replace(/[\\/][^\\/]+$/, '');
                      if (parent) void window.nexus.mediaOpenFolder(parent);
                    }}
                  >
                    Abrir Pasta de Relatórios
                  </Button>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {subTab === 'health' && (
        <div
          id="nx-tk-panel-health"
          role="tabpanel"
          aria-labelledby="nx-tk-tab-health"
          className="space-y-4"
        >
          <div className="flex justify-end">
            <Button size="sm" variant="secondary" onClick={() => void loadHealthAndDisks()}>
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Atualizar Telemetria</span>
            </Button>
          </div>

          {health && (
            <>
              <div className="nx-surface grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[color:var(--nx-border)]">
                <div className="p-4 space-y-1.5">
                  <div className="nx-kicker flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5" aria-hidden="true" /> CPU
                  </div>
                  <div className="font-semibold nx-kpi">{health.cpuPercent}%</div>
                  <MeterBar value={health.cpuPercent} label="Carga de CPU" />
                </div>
                <div className="p-4 space-y-1.5">
                  <div className="nx-kicker">Memória RAM</div>
                  <div className="font-semibold nx-kpi">{health.ramUsedPercent}%</div>
                  <MeterBar value={health.ramUsedPercent} tone="info" label="Uso de RAM" />
                  <div className="text-xs tabular-nums" style={{ color: 'var(--nx-text-muted)' }}>
                    {health.freeMemGb} GB livres / {health.totalMemGb} GB
                  </div>
                </div>
                <div className="p-4 space-y-1">
                  <div className="nx-kicker flex items-center gap-1.5">
                    <Battery className="w-3.5 h-3.5" aria-hidden="true" /> Bateria & Sessão
                  </div>
                  <div className="font-semibold nx-kpi">
                    {health.battery.present ? `${health.battery.percent ?? '--'}%` : `${health.uptimeHours}h`}
                  </div>
                  <div className="text-xs" style={{ color: 'var(--nx-text-muted)' }}>
                    {health.battery.present
                      ? `${health.battery.status ?? 'Ativa'} • Uptime ${health.uptimeHours}h`
                      : `Sem bateria (Desktop/AC) • ${health.hostname}`}
                  </div>
                </div>
                <div className="p-4 space-y-1">
                  <div className="nx-kicker">Sistema & Updates</div>
                  <div className="font-semibold nx-kpi">{health.pendingUpdatesCount} pendentes</div>
                  <div className="pt-0.5">
                    <Badge tone={health.pendingReboot ? 'warning' : 'success'}>
                      {health.pendingReboot ? 'Reinício pendente' : 'Sem reinício pendente'}
                    </Badge>
                  </div>
                </div>
              </div>

              <Panel title="Processos com Maior Consumo de Memória" titleId="nx-tk-procs" flush>
                <div className="divide-y divide-[color:var(--nx-border)] text-xs tabular-nums">
                  {health.topProcesses.map((p) => (
                    <div key={p.pid} className="px-4 py-2.5 flex items-center justify-between gap-4">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-mono text-[color:var(--nx-text-muted)] w-14 shrink-0">PID {p.pid}</span>
                        <span className="font-medium truncate">{p.name}</span>
                      </div>
                      <div className="flex items-center gap-4 shrink-0">
                        <span style={{ color: 'var(--nx-text-muted)' }}>CPU {p.cpu}</span>
                        <strong className="w-20 text-right">{p.memMb} MB</strong>
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>
            </>
          )}
        </div>
      )}

      {subTab === 'disks-net' && (
        <div
          id="nx-tk-panel-disks-net"
          role="tabpanel"
          aria-labelledby="nx-tk-tab-disks-net"
          className="space-y-4"
        >
          <Panel
            title="Discos, Partições & Estado de Espaço"
            titleId="nx-tk-disks"
            actions={
              <Button size="sm" variant="secondary" loading={runningAction === 'optimize-disk'} onClick={() => void handleRunAction('optimize-disk')}>
                Verificar TRIM / Otimização
              </Button>
            }
          >
            {disks.length === 0 ? (
              <EmptyState title="Sem volumes detetados" description="Clique em Atualizar Telemetria para reler discos locais." />
            ) : (
              <div className="space-y-3">
                {disks.map((d) => (
                  <div key={`${d.device}_${d.mount}`} className="space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <strong className="font-mono">{d.mount}</strong>{' '}
                        <span style={{ color: 'var(--nx-text-muted)' }}>
                          ({d.device} • {d.model})
                        </span>
                      </div>
                      <div className="flex items-center gap-2 tabular-nums">
                        <span>
                          {d.usedLabel} / {d.sizeLabel} ({d.availLabel} livre)
                        </span>
                        <Badge tone={d.usePercent > 90 ? 'danger' : 'success'}>{d.smartStatus}</Badge>
                      </div>
                    </div>
                    <MeterBar
                      value={d.usePercent}
                      tone={d.usePercent > 90 ? 'danger' : d.usePercent > 75 ? 'warning' : 'accent'}
                      label={`Utilização de disco em ${d.mount}`}
                    />
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title="Diagnóstico Avançado de Rede & DNS"
            titleId="nx-tk-net"
            actions={
              <Button size="sm" variant="secondary" loading={runningAction === 'flush-dns'} onClick={() => void handleRunAction('flush-dns')}>
                <Network className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Limpar Cache DNS</span>
              </Button>
            }
          >
            {netDiag ? (
              <div className="space-y-3 text-xs">
                <Notice tone={netDiag.dnsOk ? 'success' : 'warning'}>{netDiag.summary}</Notice>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                  <div>
                    <span className="nx-kicker block">Gateway</span>
                    <strong>{netDiag.gateway}</strong>
                  </div>
                  <div>
                    <span className="nx-kicker block">IP Principal</span>
                    <strong>{netDiag.localIp}</strong>
                  </div>
                  <div>
                    <span className="nx-kicker block">Latência HTTPS</span>
                    <strong>{netDiag.latencyMs !== null ? `${netDiag.latencyMs} ms` : 'Sem resposta'}</strong>
                  </div>
                  <div>
                    <span className="nx-kicker block">Portas Expostas</span>
                    <strong>{netDiag.openPortsCount}</strong>
                  </div>
                </div>
                {netDiag.interfaces.length > 0 && (
                  <div className="pt-2 border-t border-[color:var(--nx-border)] space-y-1 font-mono">
                    {netDiag.interfaces.map((iface) => (
                      <div key={`${iface.name}_${iface.address}`} className="flex justify-between">
                        <span>{iface.name}</span>
                        <span>
                          {iface.address} ({iface.mac})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <EmptyState title="A analisar interfaces de rede..." description="Aguarde um momento ou clique em Atualizar." />
            )}
          </Panel>
        </div>
      )}

      {subTab === 'inventory' && (
        <div
          id="nx-tk-panel-inventory"
          role="tabpanel"
          aria-labelledby="nx-tk-tab-inventory"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FilterPills<'programs' | 'drivers'>
              ariaLabel="Alternar entre programas e drivers"
              activeId={invMode}
              onChange={setInvMode}
              items={[
                { id: 'programs', label: 'Programas Instalados', count: programs.length },
                { id: 'drivers', label: 'Drivers & Módulos Kernel', count: drivers.length },
              ]}
            />
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-[color:var(--nx-text-muted)]" aria-hidden="true" />
              <label htmlFor="nx-tk-inv-search" className="sr-only">
                Filtrar inventário de programas e drivers
              </label>
              <input
                id="nx-tk-inv-search"
                value={invQuery}
                onChange={(e) => setInvQuery(e.target.value)}
                placeholder="Filtrar nome..."
                className="nx-input pl-8 py-1.5 text-xs w-56"
              />
            </div>
          </div>

          <div className="nx-surface overflow-hidden divide-y divide-[color:var(--nx-border)] max-h-[28rem] overflow-y-auto text-xs">
            {invMode === 'programs' ? (
              filteredPrograms.length === 0 ? (
                <div className="p-4">
                  <EmptyState title="Nenhum programa encontrado" description="Altere o filtro acima ou atualize o inventário." />
                </div>
              ) : (
                filteredPrograms.map((p, idx) => (
                  <div key={`${p.name}_${idx}`} className="px-4 py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{p.name}</div>
                      <div className="font-mono text-[color:var(--nx-text-muted)] truncate">{p.version}</div>
                    </div>
                    <Badge tone="neutral">{p.source}</Badge>
                  </div>
                ))
              )
            ) : filteredDrivers.length === 0 ? (
              <div className="p-4">
                <EmptyState title="Nenhum módulo ou driver listado" description="Verifique permissões de leitura do sistema." />
              </div>
            ) : (
              filteredDrivers.map((d, idx) => (
                <div key={`${d.name}_${idx}`} className="px-4 py-2.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="font-mono font-medium truncate">{d.name}</div>
                    <div className="text-[color:var(--nx-text-muted)] truncate">{d.description}</div>
                  </div>
                  <Badge tone="success">{d.state}</Badge>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
