export type MapNodeKind = 'core' | 'project';

export interface MapNode {
  id: string;
  label: string;
  kind: MapNodeKind;
  status: string;
  port?: number;
  path?: string;
  position: [number, number, number];
}

export interface MapEdge {
  id: string;
  from: string;
  to: string;
}

export interface MapGraph {
  nodes: MapNode[];
  edges: MapEdge[];
}

export interface MapProjectInput {
  id: string;
  name: string;
  port: number;
  status: string;
  path?: string;
}

export const CORE_NODE_ID = 'nx-core';

const RING_RADIUS = 3.4;

export function buildMapGraph(projects: MapProjectInput[]): MapGraph {
  const core: MapNode = {
    id: CORE_NODE_ID,
    label: 'Nexus Core',
    kind: 'core',
    status: 'core',
    position: [0, 0, 0],
  };

  const total = projects.length;
  const nodes: MapNode[] = projects.map((project, index) => {
    const angle = (index / Math.max(1, total)) * Math.PI * 2;
    const y = total > 1 ? Math.sin(index * 1.9) * 0.55 : 0;
    return {
      id: project.id,
      label: project.name,
      kind: 'project',
      status: project.status,
      port: project.port,
      path: project.path,
      position: [Math.cos(angle) * RING_RADIUS, y, Math.sin(angle) * RING_RADIUS],
    };
  });

  const edges: MapEdge[] = nodes.map((node) => ({
    id: `${CORE_NODE_ID}->${node.id}`,
    from: CORE_NODE_ID,
    to: node.id,
  }));

  return { nodes: [core, ...nodes], edges };
}
