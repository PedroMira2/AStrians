import { describe, expect, it } from 'vitest';
import { CORE_NODE_ID, buildMapGraph } from '../src/components/nexus-map/mapLayout.js';

describe('nexus map layout', () => {
  it('keeps the core node when there are no projects', () => {
    const graph = buildMapGraph([]);
    expect(graph.nodes).toHaveLength(1);
    expect(graph.nodes[0]?.id).toBe(CORE_NODE_ID);
    expect(graph.nodes[0]?.position).toEqual([0, 0, 0]);
    expect(graph.edges).toEqual([]);
  });

  it('places projects on a deterministic ring and connects them to the core', () => {
    const projects = [
      { id: 'a', name: 'alpha', port: 4100, status: 'running', path: '/srv/alpha' },
      { id: 'b', name: 'beta', port: 4101, status: 'stopped' },
      { id: 'c', name: 'gamma', port: 4102, status: 'running' },
    ];
    const graph = buildMapGraph(projects);

    expect(graph.nodes).toHaveLength(4);
    expect(graph.edges).toHaveLength(3);
    expect(graph.nodes.map((node) => node.id)).toEqual([CORE_NODE_ID, 'a', 'b', 'c']);

    for (const node of graph.nodes.slice(1)) {
      const [x, y, z] = node.position;
      expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
      expect(Math.hypot(x, z)).toBeCloseTo(3.4, 5);
      expect(Math.abs(y)).toBeLessThanOrEqual(0.55);
    }

    const uniquePositions = new Set(graph.nodes.slice(1).map((node) => node.position.join(',')));
    expect(uniquePositions.size).toBe(3);

    expect(graph.edges.every((edge) => edge.from === CORE_NODE_ID)).toBe(true);
    expect(graph.edges.map((edge) => edge.to)).toEqual(['a', 'b', 'c']);
    expect(graph.nodes[1]?.port).toBe(4100);
    expect(graph.nodes[1]?.path).toBe('/srv/alpha');
  });

  it('produces the same layout for the same input', () => {
    const projects = [
      { id: 'a', name: 'alpha', port: 4100, status: 'running' },
      { id: 'b', name: 'beta', port: 4101, status: 'stopped' },
    ];
    expect(buildMapGraph(projects)).toEqual(buildMapGraph(projects));
  });
});
