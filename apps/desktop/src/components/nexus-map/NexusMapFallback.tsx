import React from 'react';
import type { TokenColors } from '../../hooks/useTokenColors.js';
import { CORE_NODE_ID, type MapEdge, type MapNode } from './mapLayout.js';

const WIDTH = 640;
const HEIGHT = 360;
const CENTER = { x: WIDTH / 2, y: HEIGHT / 2 };
const RADIUS_X = 220;
const RADIUS_Y = 128;

function project(position: [number, number, number]): { x: number; y: number } {
  const length = Math.hypot(position[0], position[2]) || 1;
  return {
    x: CENTER.x + (position[0] / length) * RADIUS_X,
    y: CENTER.y + (position[2] / length) * RADIUS_Y,
  };
}

interface Props {
  nodes: MapNode[];
  edges: MapEdge[];
  colors: TokenColors;
  selectedId: string;
  onSelect: (id: string) => void;
}

export const NexusMapFallback: React.FC<Props> = ({ nodes, edges, colors, selectedId, onSelect }) => {
  const points = new Map(nodes.map((node) => [node.id, node.id === CORE_NODE_ID ? CENTER : project(node.position)]));

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="w-full h-full"
      role="img"
      aria-labelledby="nx-map-fallback-title nx-map-fallback-desc"
    >
      <title id="nx-map-fallback-title">Topologia estática dos serviços locais</title>
      <desc id="nx-map-fallback-desc">
        {`Nexus Core ligado a ${Math.max(0, nodes.length - 1)} projeto(s). Vista estática usada por preferência de movimento reduzido ou ausência de WebGL.`}
      </desc>

      {edges.map((edge) => {
        const from = points.get(edge.from);
        const to = points.get(edge.to);
        if (!from || !to) return null;
        return (
          <line
            key={edge.id}
            x1={from.x}
            y1={from.y}
            x2={to.x}
            y2={to.y}
            stroke={colors.border}
            strokeWidth={1}
            strokeDasharray="4 4"
            opacity={0.7}
          />
        );
      })}

      {nodes.map((node) => {
        const point = points.get(node.id) ?? CENTER;
        const isCore = node.id === CORE_NODE_ID;
        const selected = node.id === selectedId;
        const fill = isCore
          ? colors.accent
          : node.status === 'running'
            ? colors.success
            : colors.muted;

        return (
          <g
            key={node.id}
            onClick={() => onSelect(node.id)}
            style={{ cursor: 'pointer' }}
            role="presentation"
          >
            <circle
              cx={point.x}
              cy={point.y}
              r={isCore ? 26 : 12}
              fill={fill}
              fillOpacity={selected ? 0.95 : 0.7}
              stroke={selected ? colors.accent : colors.border}
              strokeWidth={selected ? 2 : 1}
            />
            <text
              x={point.x}
              y={point.y + (isCore ? 44 : 26)}
              textAnchor="middle"
              fontSize={11}
              fill={colors.text}
            >
              {node.label.length > 18 ? `${node.label.slice(0, 17)}…` : node.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
};
