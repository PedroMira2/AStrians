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
  Terminal,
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
import { RadialGauge } from '../components/charts/RadialGauge.js';
import { StaggerGroup } from '../components/motion/StaggerGroup.js';
import { TiltSurface } from '../components/motion/TiltSurface.js';

type ToolkitSubTab = 'actions' | 'health' | 'disks-net' | 'inventory';

const MAINTENANCE_ACTIONS: Array<{ id: string; code: string; label: string; description: string }> = [
  { id: 'cleanup-caches', code: '01', label: 'Limpeza de Caches', description: 'Remove ficheiros temporários e caches seguros de navegadores.' },
  { id: 'clear-icon-thumb', code: '02', label: 'Miniaturas & Ícones', description: 'Limpa cache de thumbnails do ambiente gráfico.' },
  { id: 'flush-dns', code: '03', label: 'Flush Cache DNS', description: 'Reinicia resolução DNS local (systemd-resolved / ipconfig).' },
  { id: 'optimize-disk', code: '04', label: 'Estado TRIM / Discos', description: 'Verifica capacidade DISCARD/TRIM e saúde dos volumes.' },
  { id: 'repair-packages-check', code: '05', label: 'Auditoria de Pacotes', description: 'Executa verificação dpkg --audit (Linux) ou DISM CheckHealth (Win).' },
  { id: 'privacy-telemetry-audit', code: '06', label: 'Auditoria Privacidade', description: 'Inspeciona entradas de arranque e serviços de telemetria.' },
  { id: 'export-html-report', code: '07', label: 'Exportar Relatório HTML', description: 'Gera relatório completo em Downloads/Nexus_Relatorios.' },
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

  const maxProcMem = useMemo(
    () => Math.max(1, ...(health?.topProcesses.map((p) => p.memMb) ?? [1])),
    [health]
  );

  const tabs: TabItem<ToolkitSubTab>[] = [
    { id: 'actions', label: 'Ações & Manutenção', icon: Wrench },
    { id: 'health', label: 'Saúde, Bateria & Processos', icon: Activity },
    { id: 'disks-net', label: 'Discos SMART & Rede', icon: HardDrive },
    { id: 'inventory', label: 'Programas & Drivers', icon: FileText, count: programs.length },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Bancada de Hardware & Diagnóstico"
        icon={<Wrench className="w-4 h-4" />}
        title="Canivete Suíço Pro"
        description="Suite de diagnóstico de hardware, otimização de discos NVMe/SMART, fluidez de rede, inventário de software e manutenção automatizada."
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
          className="space-y-5"
        >
          <StaggerGroup className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {MAINTENANCE_ACTIONS.map((item) => (
              <TiltSurface key={item.id} className="nx-raised p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="nx-kicker">Módulo</span>
                    <span className="font-mono text-xs font-semibold" style={{ color: 'var(--nx-accent-fg)' }}>
                      {item.code}
                    </span>
                  </div>
                  <div className="text-sm font-semibold nx-display" style={{ color: 'var(--nx-text-primary)' }}>
                    {item.label}
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--nx-text-secondary)' }}>
                    {item.description}
                  </p>
                </div>
                <div className="pt-2 border-t flex justify-end" style={{ borderColor: 'var(--nx-border)' }}>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={runningAction === item.id}
                    disabled={runningAction !== null && runningAction !== item.id}
                    onClick={() => void handleRunAction(item.id)}
                  >
                    <Play className="w-3 h-3" aria-hidden="true" />
                    <span>Executar</span>
                  </Button>
                </div>
              </TiltSurface>
            ))}
          </StaggerGroup>

          {actionResult && (
            <section className="nx-terminal overflow-hidden" aria-label="Consola do Canivete Suíço">
              <div
                className="px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs font-sans"
                style={{ borderColor: 'rgba(255,255,255,0.08)' }}
              >
                <span className="flex items-center gap-2 font-semibold">
                  <Terminal className="w-3.5 h-3.5" style={{ color: 'var(--nx-accent-fg)' }} aria-hidden="true" />
                  <span>{actionResult.title}</span>
                </span>
                <Badge tone="neutral">{actionResult.durationMs} ms</Badge>
              </div>
              <pre className="p-4 text-xs max-h-60 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                {actionResult.logs.join('\n')}
              </pre>
              {actionResult.reportPath && (
                <div
                  className="px-4 py-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs font-sans"
                  style={{ borderColor: 'rgba(255,255,255,0.08)' }}
                >
                  <span className="truncate font-mono opacity-85">{actionResult.reportPath}</span>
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
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="nx-raised p-4 flex items-center gap-4">
                  <RadialGauge
                    value={health.cpuPercent}
                    size={58}
                    strokeWidth={5}
                    tone={health.cpuPercent > 85 ? 'danger' : 'accent'}
                    label="Carga de CPU"
                    centerLabel={<Cpu className="w-4 h-4" style={{ color: 'var(--nx-accent-fg)' }} aria-hidden="true" />}
                  />
                  <div>
                    <div className="nx-kicker">CPU</div>
                    <div className="font-semibold nx-kpi text-2xl">{health.cpuPercent}%</div>
                  </div>
                </div>

                <div className="nx-raised p-4 flex items-center gap-4">
                  <RadialGauge
                    value={health.ramUsedPercent}
                    size={58}
                    strokeWidth={5}
                    tone="info"
                    label="Uso de RAM"
                    centerLabel={<span className="text-[10px] font-mono font-semibold">{health.totalMemGb}G</span>}
                  />
                  <div className="min-w-0">
                    <div className="nx-kicker">Memória RAM</div>
                    <div className="font-semibold nx-kpi text-2xl">{health.ramUsedPercent}%</div>
                    <div className="text-[11px] tabular-nums truncate" style={{ color: 'var(--nx-text-muted)' }}>
                      {health.freeMemGb} GB livres / {health.totalMemGb} GB
                    </div>
                  </div>
                </div>

                <div className="nx-raised p-4 space-y-1.5">
                  <div className="nx-kicker flex items-center gap-1.5">
                    <Battery className="w-3.5 h-3.5" aria-hidden="true" /> Bateria & Sessão
                  </div>
                  <div className="font-semibold nx-kpi text-2xl">
                    {health.battery.present ? `${health.battery.percent ?? '--'}%` : `${health.uptimeHours}h`}
                  </div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--nx-text-muted)' }}>
                    {health.battery.present
                      ? `${health.battery.status ?? 'Ativa'} • Uptime ${health.uptimeHours}h`
                      : `Alimentação AC • ${health.hostname}`}
                  </div>
                </div>

                <div className="nx-raised p-4 space-y-2">
                  <div className="nx-kicker">Sistema & Updates</div>
                  <div className="font-semibold nx-kpi text-2xl">{health.pendingUpdatesCount} pendentes</div>
                  <Badge tone={health.pendingReboot ? 'warning' : 'success'}>
                    {health.pendingReboot ? 'Reinício pendente' : 'Sem reinício pendente'}
                  </Badge>
                </div>
              </div>

              <Panel title="Processos com Maior Consumo de Memória" titleId="nx-tk-procs" flush>
                <div className="divide-y divide-[color:var(--nx-border)] text-xs tabular-nums">
                  {health.topProcesses.map((p) => {
                    const ratio = Math.max(4, Math.min(100, (p.memMb / maxProcMem) * 100));
                    return (
                      <div key={p.pid} className="px-5 py-3 flex items-center justify-between gap-4 nx-hover-row">
                        <div className="min-w-0 flex items-center gap-3 flex-1">
                          <span className="font-mono text-[color:var(--nx-text-muted)] w-16 shrink-0">PID {p.pid}</span>
                          <span className="font-medium text-[13px] truncate">{p.name}</span>
                        </div>
                        <div className="hidden sm:block w-36 shrink-0">
                          <div className="h-1.5 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--nx-bg-subtle)' }}>
                            <div className="h-full rounded-full" style={{ width: `${ratio}%`, backgroundColor: 'var(--nx-info)' }} />
                          </div>
                        </div>
                        <div className="flex items-center gap-4 shrink-0">
                          <span className="font-mono" style={{ color: 'var(--nx-text-muted)' }}>CPU {p.cpu}</span>
                          <strong className="font-mono w-20 text-right">{p.memMb} MB</strong>
                        </div>
                      </div>
                    );
                  })}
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
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {disks.map((d) => (
                  <div key={`${d.device}_${d.mount}`} className="nx-raised p-4 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <strong className="font-mono text-sm">{d.mount}</strong>
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--nx-text-muted)' }}>
                          {d.device} • {d.model}
                        </div>
                      </div>
                      <Badge tone={d.usePercent > 90 ? 'danger' : 'success'}>{d.smartStatus}</Badge>
                    </div>
                    <MeterBar
                      value={d.usePercent}
                      tone={d.usePercent > 90 ? 'danger' : d.usePercent > 75 ? 'warning' : 'accent'}
                      label={`Utilização de disco em ${d.mount}`}
                    />
                    <div className="flex justify-between tabular-nums font-mono text-[11px]" style={{ color: 'var(--nx-text-secondary)' }}>
                      <span>{d.usedLabel} / {d.sizeLabel}</span>
                      <span>{d.availLabel} livre ({d.usePercent}%)</span>
                    </div>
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
              <div className="space-y-4 text-xs">
                <Notice tone={netDiag.dnsOk ? 'success' : 'warning'}>{netDiag.summary}</Notice>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                  <div className="nx-subtle p-3">
                    <span className="nx-kicker block">Gateway</span>
                    <strong className="font-mono text-sm mt-0.5 block">{netDiag.gateway}</strong>
                  </div>
                  <div className="nx-subtle p-3">
                    <span className="nx-kicker block">IP Principal</span>
                    <strong className="font-mono text-sm mt-0.5 block">{netDiag.localIp}</strong>
                  </div>
                  <div className="nx-subtle p-3">
                    <span className="nx-kicker block">Latência HTTPS</span>
                    <strong className="font-mono text-sm mt-0.5 block">{netDiag.latencyMs !== null ? `${netDiag.latencyMs} ms` : 'Sem resposta'}</strong>
                  </div>
                  <div className="nx-subtle p-3">
                    <span className="nx-kicker block">Portas Expostas</span>
                    <strong className="font-mono text-sm mt-0.5 block">{netDiag.openPortsCount}</strong>
                  </div>
                </div>
                {netDiag.interfaces.length > 0 && (
                  <div className="pt-3 border-t border-[color:var(--nx-border)] space-y-1.5 font-mono">
                    {netDiag.interfaces.map((iface) => (
                      <div key={`${iface.name}_${iface.address}`} className="flex justify-between py-1">
                        <span className="font-semibold">{iface.name}</span>
                        <span style={{ color: 'var(--nx-text-secondary)' }}>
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
                <div className="p-5">
                  <EmptyState title="Nenhum programa encontrado" description="Altere o filtro acima ou atualize o inventário." />
                </div>
              ) : (
                filteredPrograms.map((p, idx) => (
                  <div key={`${p.name}_${idx}`} className="px-5 py-3 flex items-center justify-between gap-4 nx-hover-row">
                    <div className="min-w-0">
                      <div className="font-medium text-[13px] truncate">{p.name}</div>
                      <div className="font-mono text-[color:var(--nx-text-muted)] truncate mt-0.5">{p.version}</div>
                    </div>
                    <Badge tone="neutral">{p.source}</Badge>
                  </div>
                ))
              )
            ) : filteredDrivers.length === 0 ? (
              <div className="p-5">
                <EmptyState title="Nenhum módulo ou driver listado" description="Verifique permissões de leitura do sistema." />
              </div>
            ) : (
              filteredDrivers.map((d, idx) => (
                <div key={`${d.name}_${idx}`} className="px-5 py-3 flex items-center justify-between gap-4 nx-hover-row">
                  <div className="min-w-0">
                    <div className="font-mono font-medium text-[13px] truncate">{d.name}</div>
                    <div className="text-[color:var(--nx-text-muted)] truncate mt-0.5">{d.description}</div>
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
