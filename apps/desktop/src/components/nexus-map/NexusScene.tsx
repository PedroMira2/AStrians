import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, invalidate, useFrame, type ThreeEvent } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import type { ComponentRef } from 'react';
import type { TokenColors } from '../../hooks/useTokenColors.js';
import { FresnelNode } from './FresnelNode.js';
import { CORE_NODE_ID, type MapEdge, type MapNode } from './mapLayout.js';

type MeshRef = ComponentRef<'mesh'>;
type GroupRef = ComponentRef<'group'>;

interface WorldProps {
  nodes: MapNode[];
  edges: MapEdge[];
  colors: TokenColors;
  selectedId: string;
  onSelect: (id: string) => void;
  active: boolean;
  resetNonce?: number;
}

function buildRingPoints(radius: number, segments = 72): Array<[number, number, number]> {
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    pts.push([Math.cos(theta) * radius, 0, Math.sin(theta) * radius]);
  }
  return pts;
}

const RING_INNER = buildRingPoints(1.9, 64);
const RING_ORBIT = buildRingPoints(3.4, 84);
const RING_OUTER = buildRingPoints(4.75, 96);

const NexusWorld: React.FC<WorldProps> = ({
  nodes,
  edges,
  colors,
  selectedId,
  onSelect,
  active,
  resetNonce = 0,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
  const coreCageRef = useRef<MeshRef | null>(null);
  const coreHaloRef = useRef<MeshRef | null>(null);
  const runningNodeRefs = useRef<Map<string, GroupRef>>(new Map());
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);

  useFrame(({ clock }, delta) => {
    if (!active) return;
    const t = clock.getElapsedTime();
    if (coreCageRef.current) {
      coreCageRef.current.rotation.y += delta * 0.16;
      coreCageRef.current.rotation.x += delta * 0.06;
    }
    if (coreHaloRef.current) {
      coreHaloRef.current.rotation.z += delta * 0.24;
    }
    let idx = 0;
    for (const node of nodes) {
      if (node.id !== CORE_NODE_ID && node.status === 'running') {
        const grp = runningNodeRefs.current.get(node.id);
        if (grp) {
          grp.position.y = node.position[1] + Math.sin(t * 1.15 + idx * 1.3) * 0.045;
        }
        idx += 1;
      }
    }
  });

  useEffect(() => {
    if (active) invalidate();
  }, [active]);

  useEffect(() => {
    invalidate();
  }, [colors, selectedId, nodes, edges]);

  useEffect(() => {
    if (resetNonce > 0 && controlsRef.current) {
      controlsRef.current.reset();
      invalidate();
    }
  }, [resetNonce]);

  useEffect(
    () => () => {
      document.body.style.cursor = '';
    },
    []
  );

  return (
    <>
      <ambientLight intensity={0.68} />
      <pointLight position={[6, 8, 6]} intensity={42} color={colors.accent} />
      <pointLight position={[-6, -4, -6]} intensity={24} color={colors.success} />

      {/* Concentric astrolabe reference rings */}
      <Line points={RING_INNER} color={colors.border} lineWidth={0.8} transparent opacity={0.35} />
      <Line points={RING_ORBIT} color={colors.accent} lineWidth={1} transparent opacity={0.28} />
      <Line points={RING_OUTER} color={colors.border} lineWidth={0.7} transparent opacity={0.22} />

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
            lineWidth={highlighted ? 1.8 : 1}
            transparent
            opacity={highlighted ? 0.92 : 0.45}
          />
        );
      })}

      {nodes.map((node) => {
        const isCore = node.id === CORE_NODE_ID;
        const selected = node.id === selectedId;
        const hovered = node.id === hoveredId;
        const radius = isCore ? 0.84 : 0.42;
        const color = isCore
          ? colors.accent
          : node.status === 'running'
            ? colors.success
            : colors.muted;

        return (
          <group
            key={node.id}
            position={node.position}
            ref={(el) => {
              if (el) runningNodeRefs.current.set(node.id, el);
              else runningNodeRefs.current.delete(node.id);
            }}
          >
            <group scale={selected ? 1.18 : hovered ? 1.08 : 1}>
              <FresnelNode
                radius={radius}
                color={color}
                rim={isCore ? colors.text : colors.accent}
                intensity={selected ? 1.75 : hovered ? 1.35 : 0.92}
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
              <>
                <mesh ref={coreCageRef}>
                  <icosahedronGeometry args={[1.18, 1]} />
                  <meshBasicMaterial wireframe color={colors.accent} transparent opacity={0.16} />
                </mesh>
                <mesh ref={coreHaloRef} rotation={[Math.PI / 2.8, 0.3, 0]}>
                  <torusGeometry args={[1.45, 0.01, 6, 64]} />
                  <meshBasicMaterial color={colors.accent} transparent opacity={0.42} />
                </mesh>
              </>
            )}

            {selected && (
              <mesh rotation={[-Math.PI / 2, 0, 0]}>
                <torusGeometry args={[radius * 1.85, 0.014, 6, 48]} />
                <meshBasicMaterial color={colors.accent} transparent opacity={0.82} />
              </mesh>
            )}

            <Html
              position={[0, isCore ? radius + 0.62 : radius + 0.42, 0]}
              center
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
        ref={controlsRef}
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
    frameloop={active ? 'always' : 'never'}
    dpr={[1, 1.75]}
    gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
    camera={{ position: [0, 3.1, 8.2], fov: 42, near: 0.1, far: 60 }}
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
