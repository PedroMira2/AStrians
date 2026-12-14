import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, TrendingUp } from 'lucide-react';
import type { RadarComparisonResult, RadarReport, RadarScanOptions } from '@nexus/contracts';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { FilterPills } from '../components/ui/FilterPills.js';
import { Notice } from '../components/ui/Notice.js';
import { EmptyState, PageHeader } from '../components/ui/PageHeader.js';
import { Panel } from '../components/ui/Panel.js';
import { useToast } from '../components/ui/ToastProvider.js';
import { CapitalBarChart } from '../components/charts/CapitalBarChart.js';
import { ScenarioFanChart } from '../components/charts/ScenarioFanChart.js';
import { horizonMonths } from '../components/charts/chartMath.js';
import { TiltSurface } from '../components/motion/TiltSurface.js';

type MarketFilter = 'all' | 'us' | 'b3' | 'eu';

function classifyMarket(exchange: string, b3Ticker?: string): Exclude<MarketFilter, 'all'> {
  const ex = exchange.toUpperCase();
  if (b3Ticker || ex.includes('B3') || ex.includes('SAO') || ex.includes('BRASIL')) return 'b3';
  if (ex.includes('EUR') || ex.includes('XETRA') || ex.includes('LSE') || ex.includes('PA') || ex.includes('MI')) return 'eu';
  return 'us';
}

const CAPITAL_PRESETS = [500, 2500, 10000];

export const RadarInvestView: React.FC = () => {
  const { toast } = useToast();
  const [reports, setReports] = useState<RadarReport[]>([]);
  const [tickerFilter, setTickerFilter] = useState('');
  const [marketFilter, setMarketFilter] = useState<MarketFilter>('all');
  const [capital, setCapital] = useState(500);
  const [scenario, setScenario] = useState<0 | 1 | 2>(1);
  const [providerMode, setProviderMode] = useState<NonNullable<RadarScanOptions['provider']>>('auto');
  const [baselineId, setBaselineId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [comparison, setComparison] = useState<RadarComparisonResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [chartTicker, setChartTicker] = useState('');

  const loadReports = async () => {
    const list: RadarReport[] = await window.nexus.investList();
    setReports(list);
    if (list.length >= 2) {
      setTargetId((prev) => prev || list[0]?.id || '');
      setBaselineId((prev) => prev || list[1]?.id || '');
    }
  };

  useEffect(() => {
    void loadReports();
  }, []);

  useEffect(() => {
    if (!baselineId || !targetId || reports.length < 2) {
      setComparison(null);
      return;
    }
    const baseRep = reports.find((r) => r.id === baselineId);
    const targetRep = reports.find((r) => r.id === targetId);
    if (!baseRep || !targetRep) return;
    void window.nexus.investCompare(baseRep, targetRep).then(setComparison).catch(() => setComparison(null));
  }, [baselineId, targetId, reports]);

  const latest = reports[0] ?? null;

  const filteredOpps = useMemo(() => {
    if (!latest) return [];
    const q = tickerFilter.trim().toLowerCase();
    return latest.opportunities.filter((o) => {
      if (marketFilter !== 'all' && classifyMarket(o.exchange, o.b3Ticker) !== marketFilter) {
        return false;
      }
      if (!q) return true;
      return (
        o.ticker.toLowerCase().includes(q) ||
        o.name.toLowerCase().includes(q) ||
        (o.b3Ticker ?? '').toLowerCase().includes(q)
      );
    });
  }, [latest, tickerFilter, marketFilter]);

  const chartOpportunity = useMemo(
    () => filteredOpps.find((item) => item.ticker === chartTicker) ?? filteredOpps[0] ?? null,
    [filteredOpps, chartTicker]
  );

  const chartRows = useMemo(
    () =>
      filteredOpps.slice(0, 6).map((item) => ({
        ticker: item.ticker,
        name: item.name,
        rate:
          scenario === 0 ? item.returnBearPct : scenario === 1 ? item.returnBasePct : item.returnBullPct,
      })),
    [filteredOpps, scenario]
  );

  const chartMonths = horizonMonths(chartOpportunity?.horizonLabel, 12);

  const handleScan = async () => {
    setScanning(true);
    try {
      const res = await window.nexus.investRunScan(tickerFilter.trim() || undefined, { provider: providerMode });
      if (res.ok) {
        await loadReports();
      } else {
        toast({ tone: 'error', text: res.error ?? 'Falha ao executar scan.' });
      }
    } catch (err) {
      toast({ tone: 'error', text: err instanceof Error ? err.message : 'Erro inesperado ao executar scan.' });
    } finally {
      setScanning(false);
    }
  };

  const scenarioLabel = scenario === 0 ? 'Pessimista' : scenario === 1 ? 'Base' : 'Otimista';

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Inteligência Quantitativa & Cenários"
        icon={<TrendingUp className="w-4 h-4" />}
        title="RadarInvest Global"
        description="Análise probabilística multi-mercado (EUA, Europa e Brasil B3) alimentada pelo AI Gateway & Google Search."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[color:var(--nx-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <label htmlFor="nx-radar-filter" className="sr-only">
                Filtrar ou focar ticker
              </label>
              <input
                id="nx-radar-filter"
                value={tickerFilter}
                onChange={(e) => setTickerFilter(e.target.value)}
                placeholder="Filtrar ou focar ticker..."
                className="nx-input pl-8 w-52"
              />
            </div>
            <select
              aria-label="Motor IA do RadarInvest"
              value={providerMode}
              onChange={(e) => setProviderMode(e.target.value as NonNullable<RadarScanOptions['provider']>)}
              className="nx-input w-44 text-xs"
            >
              <option value="auto">Motor: Auto (Gemini/Ollama)</option>
              <option value="gemini">Gemini Cloud + Web</option>
              <option value="ollama">Ollama Local Offline</option>
            </select>
            <Button variant="primary" loading={scanning} onClick={() => void handleScan()}>
              <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{scanning ? 'A pesquisar...' : 'Novo Radar'}</span>
            </Button>
          </div>
        }
      />

      {!latest ? (
        <EmptyState
          icon={<TrendingUp className="w-5 h-5" />}
          title="Nenhum relatório RadarInvest registado"
          description="Clique em 'Novo Radar' (requer GEMINI_API_KEY no Cofre) ou importe o ficheiro INVEst/radar_today.json em Definições > Migração & Sync."
        />
      ) : (
        <>
          <Notice
            tone={latest.offlineMode ? 'info' : 'warning'}
            title={`Regime Macro & Dias Críticos (${latest.timestamp})`}
          >
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <Badge tone={latest.offlineMode ? 'warning' : 'success'}>
                {latest.offlineMode ? 'Ollama Local (Modo Offline • Sem Pesquisa Web)' : 'Gemini Cloud (Web Grounding)'}
              </Badge>
              {latest.providerUsed && <Badge tone="neutral">{latest.providerUsed}</Badge>}
            </div>
            <p className="font-medium text-[color:var(--nx-text-primary)]">{latest.dangerousDays}</p>
            <p className="text-[color:var(--nx-text-muted)] mt-1">{latest.todaySimple}</p>
          </Notice>

          {/* Simulador de Capital + Filtro Regional */}
          <div className="nx-raised p-5 space-y-4 text-sm">
            <div className="flex flex-wrap items-end justify-between gap-5">
              <div className="space-y-1.5">
                <label htmlFor="nx-radar-capital" className="text-xs font-medium text-[color:var(--nx-text-secondary)] block">
                  Capital Simulado (€ / R$)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="nx-radar-capital"
                    type="number"
                    min={50}
                    step={50}
                    value={capital}
                    onChange={(e) => setCapital(Math.max(50, Number(e.target.value) || 50))}
                    className="nx-input w-36 font-mono tabular-nums"
                  />
                  <div className="flex items-center gap-1">
                    {CAPITAL_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setCapital(preset)}
                        className="px-2.5 py-1.5 rounded-full text-[11px] font-mono border nx-control nx-hover-row"
                        style={{
                          backgroundColor: capital === preset ? 'var(--nx-accent-soft)' : 'var(--nx-bg-surface)',
                          borderColor: capital === preset ? 'var(--nx-accent)' : 'var(--nx-border)',
                          color: capital === preset ? 'var(--nx-accent-fg)' : 'var(--nx-text-secondary)',
                        }}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex-1 min-w-[240px]">
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="nx-radar-scenario" className="text-xs font-medium text-[color:var(--nx-text-secondary)]">
                    Cenário: <strong className="text-[color:var(--nx-text)]">{scenarioLabel}</strong>
                  </label>
                  <div className="flex items-center gap-1" role="group" aria-label="Selecionar cenário rapidamente">
                    {(['Pessimista', 'Base', 'Otimista'] as const).map((lbl, idx) => (
                      <button
                        key={lbl}
                        type="button"
                        aria-pressed={scenario === idx}
                        onClick={() => setScenario(idx as 0 | 1 | 2)}
                        className="px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors"
                        style={{
                          backgroundColor: scenario === idx ? 'var(--nx-accent-soft)' : 'transparent',
                          borderColor: scenario === idx ? 'var(--nx-accent)' : 'var(--nx-border)',
                          color: scenario === idx ? 'var(--nx-text-primary)' : 'var(--nx-text-muted)',
                        }}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  id="nx-radar-scenario"
                  type="range"
                  min={0}
                  max={2}
                  step={1}
                  value={scenario}
                  aria-valuetext={scenarioLabel}
                  onChange={(e) => setScenario(Number(e.target.value) as 0 | 1 | 2)}
                  className="w-full accent-[color:var(--nx-accent)]"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-[color:var(--nx-border)] flex flex-wrap items-center justify-between gap-2">
              <FilterPills<MarketFilter>
                ariaLabel="Filtrar oportunidades por mercado"
                activeId={marketFilter}
                onChange={setMarketFilter}
                items={[
                  { id: 'all', label: 'Todos Mercados', count: latest.opportunities.length },
                  {
                    id: 'us',
                    label: 'EUA',
                    count: latest.opportunities.filter((o) => classifyMarket(o.exchange, o.b3Ticker) === 'us').length,
                  },
                  {
                    id: 'b3',
                    label: 'Brasil B3 / BDR',
                    count: latest.opportunities.filter((o) => classifyMarket(o.exchange, o.b3Ticker) === 'b3').length,
                  },
                  {
                    id: 'eu',
                    label: 'Europa',
                    count: latest.opportunities.filter((o) => classifyMarket(o.exchange, o.b3Ticker) === 'eu').length,
                  },
                ]}
              />
            </div>
          </div>

          <Panel
            title="Projeção de Capital & Cenários"
            titleId="nx-radar-projection-title"
            description={`Evolução do capital simulado e comparação de retorno no cenário ${scenarioLabel.toLowerCase()}. Passe o cursor no gráfico para inspecionar mês a mês.`}
            actions={
              chartOpportunity ? (
                <select
                  aria-label="Selecionar ativo para projeção"
                  value={chartOpportunity.ticker}
                  onChange={(e) => setChartTicker(e.target.value)}
                  className="nx-input py-1 text-xs w-56"
                >
                  {filteredOpps.map((item) => (
                    <option key={`${item.rank}_${item.ticker}`} value={item.ticker}>
                      {item.ticker} — {item.name}
                    </option>
                  ))}
                </select>
              ) : undefined
            }
          >
            {chartOpportunity ? (
              <div className="space-y-6">
                <ScenarioFanChart
                  ticker={chartOpportunity.ticker}
                  capital={capital}
                  months={chartMonths}
                  returns={{
                    bear: chartOpportunity.returnBearPct,
                    base: chartOpportunity.returnBasePct,
                    bull: chartOpportunity.returnBullPct,
                  }}
                  activeScenario={scenario}
                />
                <div className="space-y-2 pt-3 border-t" style={{ borderColor: 'var(--nx-border)' }}>
                  <h3 className="nx-kicker">Capital final por ativo — cenário {scenarioLabel.toLowerCase()}</h3>
                  <CapitalBarChart capital={capital} rows={chartRows} />
                </div>
              </div>
            ) : (
              <EmptyState
                title="Sem ativo selecionado"
                description="Ajuste o filtro ou execute um novo radar para projetar capital."
              />
            )}
          </Panel>

          {filteredOpps.length === 0 ? (
            <EmptyState
              icon={<Search className="w-5 h-5" />}
              title="Sem oportunidades para o filtro atual"
              description="Limpe o campo de pesquisa, mude o mercado ou execute um Novo Radar focado nesse ticker."
            />
          ) : (
            <section aria-labelledby="nx-radar-opps-heading" className="space-y-3">
              <h2 id="nx-radar-opps-heading" className="nx-kicker">
                Oportunidades Analisadas ({filteredOpps.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredOpps.map((op) => {
                  const rate =
                    scenario === 0 ? op.returnBearPct : scenario === 1 ? op.returnBasePct : op.returnBullPct;
                  const projected = capital * (1 + rate / 100);
                  const isFocused = chartOpportunity?.ticker === op.ticker;
                  return (
                    <TiltSurface
                      key={`${op.rank}_${op.ticker}`}
                      className="nx-raised p-5 space-y-3.5"
                      style={{
                        borderColor: isFocused ? 'var(--nx-accent)' : 'var(--nx-border)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className="px-1.5 py-0.5 rounded-[var(--nx-radius-xs)] font-mono text-[10px] font-semibold"
                              style={{ backgroundColor: 'var(--nx-bg-subtle)', color: 'var(--nx-text-secondary)' }}
                            >
                              #{op.rank}
                            </span>
                            <h3 className="font-semibold text-sm nx-display text-[color:var(--nx-text)]">
                              {op.name} ({op.ticker})
                            </h3>
                          </div>
                          <div className="text-xs font-mono text-[color:var(--nx-text-muted)] mt-1">
                            {op.exchange} {op.b3Ticker ? `• BDR: ${op.b3Ticker}` : ''} • {op.horizonLabel}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge tone={op.decision === 'SIM' ? 'success' : 'warning'}>{op.decision}</Badge>
                          <Button size="sm" variant="ghost" onClick={() => setChartTicker(op.ticker)}>
                            Projetar
                          </Button>
                        </div>
                      </div>

                      <p className="text-xs text-[color:var(--nx-text-secondary)] leading-relaxed">{op.simpleWhy}</p>

                      <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[color:var(--nx-border)] text-xs tabular-nums">
                        <div>
                          <span className="nx-kicker block">Cotação</span>
                          <strong className="font-mono text-sm mt-0.5 block text-[color:var(--nx-text)]">
                            {op.currentPriceNative} {op.nativeCurrency}
                          </strong>
                        </div>
                        <div>
                          <span className="nx-kicker block">Retorno</span>
                          <strong
                            className="font-mono text-sm mt-0.5 block"
                            style={{ color: rate >= 0 ? 'var(--nx-success)' : 'var(--nx-danger)' }}
                          >
                            {rate > 0 ? `+${rate}%` : `${rate}%`}
                          </strong>
                        </div>
                        <div>
                          <span className="nx-kicker block">Projeção</span>
                          <strong className="font-mono text-sm mt-0.5 block text-[color:var(--nx-text)]">
                            {projected.toFixed(2)}
                          </strong>
                        </div>
                      </div>
                    </TiltSurface>
                  );
                })}
              </div>
            </section>
          )}

          {reports.length >= 2 && (
            <Panel
              title="Comparador Histórico (invest_runs)"
              titleId="nx-radar-compare-title"
              description="Compare alterações de decisão (SIM/NÃO), variação de preço e retorno base entre relatórios guardados."
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Selecionar relatório base"
                    value={baselineId}
                    onChange={(e) => setBaselineId(e.target.value)}
                    className="nx-input py-1 text-xs w-44"
                  >
                    {reports.map((r) => (
                      <option key={r.id ?? r.timestamp} value={r.id ?? ''}>
                        Base: {r.timestamp}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Selecionar relatório alvo"
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    className="nx-input py-1 text-xs w-44"
                  >
                    {reports.map((r) => (
                      <option key={r.id ?? r.timestamp} value={r.id ?? ''}>
                        Alvo: {r.timestamp}
                      </option>
                    ))}
                  </select>
                </div>
              }
            >
              {comparison && (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap gap-2">
                    <Badge tone="success">Entradas: {comparison.addedTickers.length}</Badge>
                    <Badge tone="warning">Saídas: {comparison.removedTickers.length}</Badge>
                    <Badge tone="neutral">Mantidos: {comparison.retainedTickers.length}</Badge>
                  </div>
                  <div className="overflow-x-auto max-h-60">
                    <table className="w-full border-collapse text-left tabular-nums">
                      <thead>
                        <tr className="border-b border-[color:var(--nx-border)] text-[color:var(--nx-text-secondary)]">
                          <th className="py-2 pr-3">Ticker</th>
                          <th className="py-2 pr-3">Estado</th>
                          <th className="py-2 pr-3">Decisão</th>
                          <th className="py-2 pr-3">Δ Preço</th>
                          <th className="py-2">Δ Retorno Base</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[color:var(--nx-border)]">
                        {comparison.deltas.map((d) => (
                          <tr key={d.ticker} className="nx-hover-row">
                            <td className="py-2 pr-3 font-mono font-medium">{d.ticker}</td>
                            <td className="py-2 pr-3 capitalize">{d.status}</td>
                            <td className="py-2 pr-3">
                              {d.baselineDecision && d.targetDecision
                                ? `${d.baselineDecision} → ${d.targetDecision}`
                                : d.targetDecision || d.baselineDecision || '—'}
                            </td>
                            <td className="py-2 pr-3 font-mono">
                              {d.priceDelta !== undefined
                                ? `${d.priceDelta >= 0 ? '+' : ''}${d.priceDelta}${d.priceDeltaPct !== undefined ? ` (${d.priceDeltaPct}%)` : ''}`
                                : '—'}
                            </td>
                            <td className="py-2 font-mono">
                              {d.returnBaseDeltaPct !== undefined
                                ? `${d.returnBaseDeltaPct >= 0 ? '+' : ''}${d.returnBaseDeltaPct} pp`
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Panel>
          )}
        </>
      )}
    </div>
  );
};
