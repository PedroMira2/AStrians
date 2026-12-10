import React, { useMemo } from 'react';
import { scaleLinear } from 'd3-scale';
import { linePath, paddedDomain } from './chartMath.js';

const WIDTH = 640;
const HEIGHT = 240;
const MARGIN = { top: 16, right: 20, bottom: 30, left: 70 };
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

  return (
    <figure className="space-y-3">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full h-auto"
        role="img"
        aria-labelledby={`${titleId} ${descId}`}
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
            <text x={MARGIN.left - 8} y={y(tick) + 3} textAnchor="end" fontSize={11} fill="var(--nx-text-muted)">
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

        <line
          x1={MARGIN.left}
          x2={WIDTH - MARGIN.right}
          y1={y(capital)}
          y2={y(capital)}
          stroke="var(--nx-border-strong)"
          strokeDasharray="4 4"
          strokeWidth={1}
        />

        {series.map((line, index) => {
          const active = index === activeScenario;
          const finalValue = line.values[line.values.length - 1] ?? capital;
          const points = line.values.map((value, pointIndex) => ({ x: x(pointIndex), y: y(value) }));
          return (
            <g key={line.key}>
              <path
                d={linePath(points)}
                fill="none"
                stroke={line.color}
                strokeWidth={active ? 2.5 : 1.5}
                strokeOpacity={active ? 1 : 0.5}
                strokeDasharray={line.key === 'base' ? undefined : '5 4'}
              />
              <circle cx={x(safeMonths)} cy={y(finalValue)} r={active ? 3.5 : 2.5} fill={line.color} />
            </g>
          );
        })}
      </svg>

      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]" style={{ color: 'var(--nx-text-secondary)' }}>
        {series.map((line, index) => {
          const finalValue = line.values[line.values.length - 1] ?? capital;
          return (
            <span key={line.key} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: line.color }} />
              <span>
                {line.label} ({line.rate > 0 ? '+' : ''}
                {line.rate}%) →{' '}
                <strong className="tabular-nums" style={{ color: 'var(--nx-text-primary)' }}>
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
