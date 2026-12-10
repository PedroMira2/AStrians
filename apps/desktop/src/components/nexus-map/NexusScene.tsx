import React, { useEffect, useMemo, useState } from 'react';
import { Canvas, invalidate, type ThreeEvent } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import type { TokenColors } from '../../hooks/useTokenColors.js';
import { FresnelNode } from './FresnelNode.js';
import { CORE_NODE_ID, type MapEdge, type MapNode } from './mapLayout.js';

interface WorldProps {
  nodes: MapNode[];
  edges: MapEdge[];
  colors: TokenColors;
  selectedId: string;
  onSelect: (id: string) => void;
  active: boolean;
}

const NexusWorld: React.FC<WorldProps> = ({ nodes, edges, colors, selectedId, onSelect, active }) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);

  useEffect(() => {
    if (active) invalidate();
  }, [active]);

  useEffect(() => {
    invalidate();
  }, [colors, selectedId, nodes, edges]);

  useEffect(
    () => () => {
      document.body.style.cursor = '';
    },
    []
  );

  return (
    <>
      <ambientLight intensity={0.65} />
      <pointLight position={[6, 8, 6]} intensity={40} color={colors.accent} />
      <pointLight position={[-6, -4, -6]} intensity={22} color={colors.success} />

      {edges.map((edge) => {
        const from = nodeById.get(edge.from);
        const to = nodeById.get(edge.to);
        if (!from || !to) return null;
        const highlighted = edge.to === selectedId;
        return (
          <Line
            key={edge.id}
            points={[from.position, to.position]}
            color={highlighted ? colors.accent : colors.muted}
            lineWidth={highlighted ? 1.6 : 1}
            transparent
            opacity={highlighted ? 0.9 : 0.45}
          />
        );
      })}

      {nodes.map((node) => {
        const isCore = node.id === CORE_NODE_ID;
        const selected = node.id === selectedId;
        const hovered = node.id === hoveredId;
        const radius = isCore ? 0.82 : 0.4;
        const color = isCore
          ? colors.accent
          : node.status === 'running'
            ? colors.success
            : colors.muted;

        return (
          <group key={node.id} position={node.position}>
            <group scale={selected ? 1.16 : hovered ? 1.07 : 1}>
              <FresnelNode
                radius={radius}
                color={color}
                rim={isCore ? colors.text : colors.accent}
                intensity={selected ? 1.7 : hovered ? 1.3 : 0.9}
                detail={1}
                onClick={(event: ThreeEvent<MouseEvent>) => {
                  event.stopPropagation();
                  onSelect(node.id);
                  invalidate();
                }}
                onPointerOver={(event: ThreeEvent<PointerEvent>) => {
                  event.stopPropagation();
                  setHoveredId(node.id);
                  document.body.style.cursor = 'pointer';
                  invalidate();
                }}
                onPointerOut={() => {
                  setHoveredId(null);
                  document.body.style.cursor = '';
                  invalidate();
                }}
              />
            </group>

            {isCore && (
              <mesh>
                <icosahedronGeometry args={[1.14, 1]} />
                <meshBasicMaterial wireframe color={colors.accent} transparent opacity={0.14} />
              </mesh>
            )}

            {selected && (
              <mesh rotation={[-Math.PI / 2, 0, 0]}>
                <torusGeometry args={[radius * 1.8, 0.012, 6, 48]} />
                <meshBasicMaterial color={colors.accent} transparent opacity={0.75} />
              </mesh>
            )}

            <Html
              position={[0, radius + 0.42, 0]}
              center
              distanceFactor={9}
              zIndexRange={[4, 0]}
              style={{ pointerEvents: 'none', userSelect: 'none' }}
            >
              <span className="nx-map-label" data-kind={isCore ? 'core' : 'project'}>
                {node.label}
              </span>
            </Html>
          </group>
        );
      })}

      <OrbitControls
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minDistance={4.4}
        maxDistance={11.5}
        minPolarAngle={Math.PI / 6}
        maxPolarAngle={(Math.PI * 5) / 6}
        onChange={() => invalidate()}
      />
    </>
  );
};

export interface NexusSceneProps extends Omit<WorldProps, 'active'> {
  active: boolean;
  onContextLost?: () => void;
}

export const NexusScene: React.FC<NexusSceneProps> = ({ active, onContextLost, ...world }) => (
  <Canvas
    frameloop={active ? 'demand' : 'never'}
    dpr={[1, 1.75]}
    gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
    camera={{ position: [0, 2.4, 7.6], fov: 42, near: 0.1, far: 60 }}
    style={{ background: 'transparent' }}
    onCreated={({ gl }) => {
      gl.domElement.addEventListener(
        'webglcontextlost',
        (event) => {
          event.preventDefault();
          onContextLost?.();
        },
        { once: true }
      );
    }}
    onPointerMissed={() => {
      world.onSelect(CORE_NODE_ID);
      invalidate();
    }}
    aria-label="Topologia 3D dos serviços locais. Use a lista de serviços para navegar por teclado."
  >
    <NexusWorld {...world} active={active} />
    <EffectComposer multisampling={0}>
      <Bloom intensity={0.45} luminanceThreshold={0.78} luminanceSmoothing={0.25} mipmapBlur />
      <Vignette offset={0.28} darkness={0.55} eskil={false} />
    </EffectComposer>
  </Canvas>
);
