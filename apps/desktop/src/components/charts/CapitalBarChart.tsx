import React from 'react';
import { scaleLinear } from 'd3-scale';
import { paddedDomain } from './chartMath.js';

const WIDTH = 640;
const ROW_HEIGHT = 34;
const MARGIN = { top: 28, right: 86, bottom: 16, left: 96 };
const fmt = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 0 });

export interface CapitalBarRow {
  ticker: string;
  name: string;
  rate: number;
}

export interface CapitalBarChartProps {
  capital: number;
  rows: CapitalBarRow[];
}

export const CapitalBarChart: React.FC<CapitalBarChartProps> = ({ capital, rows }) => {
  const data = rows.slice(0, 6).map((row) => ({ ...row, value: capital * (1 + row.rate / 100) }));
  if (data.length === 0) return null;

  const height = MARGIN.top + MARGIN.bottom + data.length * ROW_HEIGHT;
  const domain = paddedDomain([...data.map((row) => row.value), capital], [0, capital], 0.06);
  const x = scaleLinear().domain(domain).range([MARGIN.left, WIDTH - MARGIN.right]);
  const baseline = x(capital);
  const titleId = 'nx-capital-bars-title';

  return (
    <figure className="space-y-3">
      <svg viewBox={`0 0 ${WIDTH} ${height}`} className="w-full h-auto" role="img" aria-labelledby={titleId}>
        <title id={titleId}>Capital projetado por ativo no cenário ativo</title>

        <line
          x1={baseline}
          x2={baseline}
          y1={MARGIN.top - 10}
          y2={height - MARGIN.bottom}
          stroke="var(--nx-border-strong)"
          strokeDasharray="4 4"
          strokeWidth={1}
        />
        <text x={baseline} y={MARGIN.top - 14} textAnchor="middle" fontSize={10} fill="var(--nx-text-muted)">
          capital inicial ({fmt.format(capital)})
        </text>

        {data.map((row, index) => {
          const y = MARGIN.top + index * ROW_HEIGHT + 7;
          const end = x(row.value);
          const left = Math.min(baseline, end);
          const width = Math.max(3, Math.abs(end - baseline));
          const positive = row.value >= capital;
          return (
            <g key={row.ticker}>
              <text
                x={MARGIN.left - 10}
                y={y + 13}
                textAnchor="end"
                fontSize={11}
                fontWeight={600}
                fill="var(--nx-text-primary)"
              >
                {row.ticker}
              </text>
              <rect
                x={MARGIN.left}
                y={y + 4}
                width={WIDTH - MARGIN.left - MARGIN.right}
                height={10}
                rx={5}
                fill="var(--nx-bg-subtle)"
              />
              <rect
                x={left}
                y={y + 1}
                width={width}
                height={16}
                rx={6}
                fill={positive ? 'var(--nx-success)' : 'var(--nx-danger)'}
                fillOpacity={0.88}
              >
                <title>
                  {`${row.name} (${row.ticker}): ${fmt.format(row.value)} (${row.rate > 0 ? '+' : ''}${row.rate}%)`}
                </title>
              </rect>
              <text
                x={positive ? end + 8 : end - 8}
                y={y + 13}
                textAnchor={positive ? 'start' : 'end'}
                fontSize={11}
                fontWeight={600}
                fill="var(--nx-text-secondary)"
              >
                {`${fmt.format(row.value)} (${row.rate > 0 ? '+' : ''}${row.rate}%)`}
              </text>
            </g>
          );
        })}
      </svg>

      <table className="sr-only">
        <caption>Capital projetado por ativo no cenário ativo</caption>
        <thead>
          <tr>
            <th scope="col">Ativo</th>
            <th scope="col">Variação</th>
            <th scope="col">Capital final</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.ticker}>
              <td>{row.ticker}</td>
              <td>{row.rate}%</td>
              <td>{fmt.format(row.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
};
