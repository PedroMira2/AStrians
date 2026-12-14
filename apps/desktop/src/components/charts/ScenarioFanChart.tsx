import React, { useMemo, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import { linePath, paddedDomain } from './chartMath.js';

const WIDTH = 640;
const HEIGHT = 246;
const MARGIN = { top: 18, right: 24, bottom: 32, left: 70 };
const fmt = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 0 });

export interface ScenarioFanChartProps {
  ticker: string;
  capital: number;
  months: number;
  returns: { bear: number; base: number; bull: number };
  activeScenario: 0 | 1 | 2;
}

export const ScenarioFanChart: React.FC<ScenarioFanChartProps> = ({
  ticker,
  capital,
  months,
  returns,
  activeScenario,
}) => {
  const safeMonths = Math.max(1, months);
  const [hoverMonth, setHoverMonth] = useState<number | null>(null);
  const titleId = `nx-fan-title-${ticker.replace(/[^a-zA-Z0-9]+/g, '-')}`;
  const descId = `${titleId}-desc`;

  const series = useMemo(() => {
    const build = (ratePct: number) =>
      Array.from(
        { length: safeMonths + 1 },
        (_, index) => capital * (1 + (ratePct / 100) * (index / safeMonths))
      );
    return [
      { key: 'bear', label: 'Pessimista', rate: returns.bear, color: 'var(--nx-danger)', values: build(returns.bear) },
      { key: 'base', label: 'Base', rate: returns.base, color: 'var(--nx-accent-fg)', values: build(returns.base) },
      { key: 'bull', label: 'Otimista', rate: returns.bull, color: 'var(--nx-success)', values: build(returns.bull) },
    ] as const;
  }, [capital, returns.bear, returns.base, returns.bull, safeMonths]);

  const x = scaleLinear().domain([0, safeMonths]).range([MARGIN.left, WIDTH - MARGIN.right]);
  const yDomain = paddedDomain([
    ...series[0].values,
    ...series[1].values,
    ...series[2].values,
    capital,
  ]);
  const y = scaleLinear().domain(yDomain).range([HEIGHT - MARGIN.bottom, MARGIN.top]);

  const yTicks = y.ticks(4);
  const xTicks = Array.from(new Set(x.ticks(4).map((value) => Math.round(value))));

  const fanPolygon = useMemo(() => {
    const bullPts = series[2].values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
    const bearPts = [...series[0].values]
      .reverse()
      .map((v, idx) => `${x(safeMonths - idx).toFixed(1)},${y(v).toFixed(1)}`);
    return [...bullPts, ...bearPts].join(' ');
  }, [series, safeMonths, x, y]);

  const inspectedMonth = hoverMonth ?? safeMonths;

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * WIDTH;
    const raw = x.invert(svgX);
    const snapped = Math.max(0, Math.min(safeMonths, Math.round(raw)));
    setHoverMonth(snapped);
  };

  return (
    <figure className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
        <span className="nx-kicker">
          {hoverMonth !== null ? `Inspeção — Mês ${inspectedMonth} de ${safeMonths}` : `Horizonte completo (${safeMonths} meses)`}
        </span>
        <div className="flex flex-wrap items-center gap-3 tabular-nums">
          {series.map((line, index) => (
            <span
              key={line.key}
              className="inline-flex items-center gap-1.5"
              style={{ opacity: index === activeScenario ? 1 : 0.72 }}
            >
              <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ backgroundColor: line.color }} />
              <span style={{ color: 'var(--nx-text-muted)' }}>{line.label}:</span>
              <strong className="font-mono" style={{ color: 'var(--nx-text-primary)' }}>
                {fmt.format(line.values[inspectedMonth] ?? capital)}
              </strong>
            </span>
          ))}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full h-auto cursor-crosshair select-none"
        role="img"
        aria-labelledby={`${titleId} ${descId}`}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHoverMonth(null)}
      >
        <title id={titleId}>Projeção de capital para {ticker}</title>
        <desc id={descId}>
          {`Capital inicial de ${fmt.format(capital)} em três cenários ao longo de ${safeMonths} meses.`}
        </desc>

        {yTicks.map((tick) => (
          <g key={`y-${tick}`}>
            <line
              x1={MARGIN.left}
              x2={WIDTH - MARGIN.right}
              y1={y(tick)}
              y2={y(tick)}
              stroke="var(--nx-border)"
              strokeWidth={1}
            />
            <text x={MARGIN.left - 10} y={y(tick) + 3.5} textAnchor="end" fontSize={11} fill="var(--nx-text-muted)">
              {fmt.format(tick)}
            </text>
          </g>
        ))}

        {xTicks.map((tick) => (
          <text
            key={`x-${tick}`}
            x={x(tick)}
            y={HEIGHT - 8}
            textAnchor="middle"
            fontSize={11}
            fill="var(--nx-text-muted)"
          >
            {tick}m
          </text>
        ))}

        <polygon points={fanPolygon} fill="var(--nx-accent-fg)" fillOpacity={0.07} />

        <line
          x1={MARGIN.left}
          x2={WIDTH - MARGIN.right}
          y1={y(capital)}
          y2={y(capital)}
          stroke="var(--nx-border-strong)"
          strokeDasharray="4 4"
          strokeWidth={1}
        />

        {hoverMonth !== null && (
          <line
            x1={x(inspectedMonth)}
            x2={x(inspectedMonth)}
            y1={MARGIN.top}
            y2={HEIGHT - MARGIN.bottom}
            stroke="var(--nx-border-strong)"
            strokeWidth={1}
          />
        )}

        {series.map((line, index) => {
          const active = index === activeScenario;
          const inspectVal = line.values[inspectedMonth] ?? capital;
          const points = line.values.map((value, pointIndex) => ({ x: x(pointIndex), y: y(value) }));
          return (
            <g key={line.key}>
              <path
                d={linePath(points)}
                fill="none"
                stroke={line.color}
                strokeWidth={active ? 2.8 : 1.5}
                strokeOpacity={active ? 1 : 0.48}
                strokeDasharray={line.key === 'base' ? undefined : '5 4'}
                strokeLinecap="round"
              />
              <circle
                cx={x(inspectedMonth)}
                cy={y(inspectVal)}
                r={active ? 4.5 : 3}
                fill={line.color}
                stroke="var(--nx-bg-raised)"
                strokeWidth={1.5}
              />
            </g>
          );
        })}
      </svg>

      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]" style={{ color: 'var(--nx-text-secondary)' }}>
        {series.map((line, index) => {
          const finalValue = line.values[line.values.length - 1] ?? capital;
          return (
            <span key={line.key} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: line.color }} />
              <span>
                {line.label} ({line.rate > 0 ? '+' : ''}
                {line.rate}%) →{' '}
                <strong className="tabular-nums font-mono" style={{ color: 'var(--nx-text-primary)' }}>
                  {fmt.format(finalValue)}
                </strong>
              </span>
              {index === activeScenario && <span className="nx-kicker">ativo</span>}
            </span>
          );
        })}
      </figcaption>

      <table className="sr-only">
        <caption>
          Projeção de capital para {ticker} em {safeMonths} meses
        </caption>
        <thead>
          <tr>
            <th scope="col">Cenário</th>
            <th scope="col">Retorno</th>
            <th scope="col">Capital final</th>
          </tr>
        </thead>
        <tbody>
          {series.map((line) => (
            <tr key={line.key}>
              <td>{line.label}</td>
              <td>{line.rate}%</td>
              <td>{fmt.format(line.values[line.values.length - 1] ?? capital)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
};
