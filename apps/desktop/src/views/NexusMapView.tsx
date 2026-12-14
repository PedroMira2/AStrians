import React, { useEffect, useMemo, useState } from 'react';
import { Orbit, RotateCcw } from 'lucide-react';
import type { HostedProject } from '@nexus/contracts';
import { Badge } from '../components/ui/Badge.js';
import { Button } from '../components/ui/Button.js';
import { Notice } from '../components/ui/Notice.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { Panel } from '../components/ui/Panel.js';
import { NexusMapFallback } from '../components/nexus-map/NexusMapFallback.js';
import { NexusScene } from '../components/nexus-map/NexusScene.js';
import { CORE_NODE_ID, buildMapGraph } from '../components/nexus-map/mapLayout.js';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion.js';
import { useTokenColors } from '../hooks/useTokenColors.js';
import { useInViewport, usePageVisible } from '../hooks/useViewportState.js';
import { supportsWebGL2 } from '../lib/webgl.js';

interface Props {
  projects: HostedProject[];
  onNavigate: (target: 'cloud') => void;
}

export const NexusMapView: React.FC<Props> = ({ projects, onNavigate }) => {
  const reducedMotion = usePrefersReducedMotion();
  const colors = useTokenColors();
  const containerRef = React.useRef<HTMLDivElement>(null);
  const inViewport = useInViewport(containerRef);
  const pageVisible = usePageVisible();
  const [webglAvailable] = useState(supportsWebGL2);
  const [contextLost, setContextLost] = useState(false);
  const [selectedId, setSelectedId] = useState(CORE_NODE_ID);
  const [resetNonce, setResetNonce] = useState(0);

  const graph = useMemo(() => buildMapGraph(projects), [projects]);
  const selectedNode = graph.nodes.find((node) => node.id === selectedId) ?? graph.nodes[0];
  const use3d = webglAvailable && !reducedMotion && !contextLost;

  useEffect(() => {
    if (!graph.nodes.some((node) => node.id === selectedId)) setSelectedId(CORE_NODE_ID);
  }, [graph, selectedId]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Observatório Espacial de Topologia"
        icon={<Orbit className="w-4 h-4" />}
        title="Mapa Nexus"
        description="Topologia 3D dos serviços locais: projetos alojados, portas ativas e ligações ao núcleo em tempo real."
        actions={
          <Button variant="secondary" size="sm" onClick={() => onNavigate('cloud')}>
            Abrir Cloud & Dev Host
          </Button>
        }
      />

      {!webglAvailable && (
        <Notice tone="warning" title="WebGL 2 indisponível">
          Esta máquina não expõe WebGL 2. O mapa é apresentado em modo estático, com a mesma informação.
        </Notice>
      )}

      {contextLost && (
        <Notice tone="warning" title="Contexto WebGL perdido">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>O mapa mudou para a vista estática para proteger o desempenho.</span>
            <Button size="sm" variant="secondary" onClick={() => setContextLost(false)}>
              Tentar novamente
            </Button>
          </div>
        </Notice>
      )}

      {webglAvailable && reducedMotion && !contextLost && (
        <Notice tone="info" title="Movimento reduzido ativo">
          Respeitámos a sua preferência de sistema: a topologia é estática e sem animação.
        </Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section
          ref={containerRef}
          aria-label="Topologia dos serviços"
          className="nx-raised relative h-[540px] overflow-hidden"
        >
          {use3d ? (
            <NexusScene
              nodes={graph.nodes}
              edges={graph.edges}
              colors={colors}
              selectedId={selectedNode?.id ?? CORE_NODE_ID}
              onSelect={setSelectedId}
              active={inViewport && pageVisible}
              resetNonce={resetNonce}
              onContextLost={() => setContextLost(true)}
            />
          ) : (
            <NexusMapFallback
              nodes={graph.nodes}
              edges={graph.edges}
              colors={colors}
              selectedId={selectedNode?.id ?? CORE_NODE_ID}
              onSelect={setSelectedId}
            />
          )}

          {/* Floating HUD Legend */}
          <div
            className="absolute left-3.5 top-3.5 rounded-[var(--nx-radius-md)] px-3 py-2.5 text-[11px] space-y-1.5 pointer-events-none"
            style={{
              backgroundColor: 'var(--nx-bg-elevated)',
              border: '1px solid var(--nx-border-strong)',
              color: 'var(--nx-text-secondary)',
              boxShadow: 'var(--nx-shadow-card)',
            }}
          >
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--nx-accent)' }} />
              Nexus Core
            </div>
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--nx-success)' }} />
              Em execução
            </div>
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--nx-text-muted)' }} />
              Parado
            </div>
          </div>

          {use3d && (
            <div className="absolute right-3.5 top-3.5">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setSelectedId(CORE_NODE_ID);
                  setResetNonce((n) => n + 1);
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Centrar Órbita</span>
              </Button>
            </div>
          )}

          {projects.length === 0 && (
            <div
              className="absolute inset-x-4 bottom-4 rounded-[var(--nx-radius-md)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{
                backgroundColor: 'var(--nx-bg-elevated)',
                border: '1px solid var(--nx-border-strong)',
                color: 'var(--nx-text-secondary)',
                boxShadow: 'var(--nx-shadow-card)',
              }}
            >
              <span>Sem projetos alojados. Adicione um projeto para o ver no mapa.</span>
              <Button size="sm" variant="primary" onClick={() => onNavigate('cloud')}>
                Adicionar projeto
              </Button>
            </div>
          )}

          <p className="sr-only">
            Arraste para orbitar e use a roda para aproximar. Para navegação por teclado, use a lista de serviços ao lado.
          </p>
        </section>

        <Panel
          title="Serviços"
          titleId="nx-map-services-title"
          description={`${Math.max(0, graph.nodes.length - 1)} projeto(s) ligados ao núcleo`}
          flush
        >
          <ul className="divide-y" style={{ borderColor: 'var(--nx-border)' }}>
            {graph.nodes.map((node) => {
              const selected = node.id === selectedNode?.id;
              const isCore = node.id === CORE_NODE_ID;
              const statusLabel = isCore ? 'Núcleo' : node.status === 'running' ? 'Ativo' : 'Parado';
              return (
                <li key={node.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedId(node.id)}
                    className="w-full flex items-center gap-3 px-4 py-3 text-left nx-hover-row transition-colors"
                    style={{
                      backgroundColor: selected ? 'var(--nx-accent-soft)' : 'transparent',
                      borderLeft: `3px solid ${selected ? 'var(--nx-accent)' : 'transparent'}`,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: isCore
                          ? 'var(--nx-accent)'
                          : node.status === 'running'
                            ? 'var(--nx-success)'
                            : 'var(--nx-text-muted)',
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-medium truncate" style={{ color: 'var(--nx-text-primary)' }}>
                        {node.label}
                      </span>
                      <span className="block text-[11px] font-mono tabular-nums truncate" style={{ color: 'var(--nx-text-muted)' }}>
                        {isCore ? 'Serviços locais' : `:${node.port ?? '—'} · ${statusLabel}`}
                      </span>
                    </span>
                    {!isCore && (
                      <Badge tone={node.status === 'running' ? 'success' : 'neutral'}>{statusLabel}</Badge>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          {selectedNode && (
            <div className="p-4 space-y-2.5 border-t text-xs" style={{ borderColor: 'var(--nx-border)' }}>
              <div className="nx-kicker">Detalhe selecionado</div>
              <dl className="space-y-1.5">
                <div className="flex justify-between gap-3">
                  <dt style={{ color: 'var(--nx-text-muted)' }}>Nome</dt>
                  <dd className="font-medium truncate">{selectedNode.label}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt style={{ color: 'var(--nx-text-muted)' }}>Tipo</dt>
                  <dd>{selectedNode.kind === 'core' ? 'Núcleo' : 'Projeto alojado'}</dd>
                </div>
                {selectedNode.port !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt style={{ color: 'var(--nx-text-muted)' }}>Porta</dt>
                    <dd className="font-mono tabular-nums">:{selectedNode.port}</dd>
                  </div>
                )}
                {selectedNode.path && (
                  <div className="space-y-0.5 pt-1">
                    <dt style={{ color: 'var(--nx-text-muted)' }}>Caminho</dt>
                    <dd className="font-mono text-[11px] break-all">{selectedNode.path}</dd>
                  </div>
                )}
              </dl>
            </div>
          )}

          <div className="px-4 py-3 border-t text-[11px]" style={{ borderColor: 'var(--nx-border)', color: 'var(--nx-text-muted)' }}>
            {use3d
              ? 'Arraste para orbitar · roda para zoom · clique num nó'
              : 'Vista estática · clique num nó para ver detalhes'}
          </div>
        </Panel>
      </div>
    </div>
  );
};
