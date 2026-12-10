import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';

const VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDirection;

  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDirection = normalize(-viewPosition.xyz);
    gl_Position = projectionMatrix * viewPosition;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uRim;
  uniform float uIntensity;
  uniform float uOpacity;

  varying vec3 vNormal;
  varying vec3 vViewDirection;

  void main() {
    float fresnel = pow(1.0 - max(dot(vNormal, vViewDirection), 0.0), 2.2);
    vec3 color = mix(uColor, uRim, clamp(fresnel * uIntensity, 0.0, 1.0));
    gl_FragColor = vec4(color, uOpacity);
  }
`;

export interface FresnelNodeProps {
  radius: number;
  color: string;
  rim: string;
  intensity?: number;
  opacity?: number;
  detail?: number;
  onClick?: (event: ThreeEvent<MouseEvent>) => void;
  onPointerOver?: (event: ThreeEvent<PointerEvent>) => void;
  onPointerOut?: (event: ThreeEvent<PointerEvent>) => void;
}

export const FresnelNode: React.FC<FresnelNodeProps> = ({
  radius,
  color,
  rim,
  intensity = 1,
  opacity = 1,
  detail = 1,
  onClick,
  onPointerOver,
  onPointerOut,
}) => {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        uniforms: {
          uColor: { value: new THREE.Color(color) },
          uRim: { value: new THREE.Color(rim) },
          uIntensity: { value: intensity },
          uOpacity: { value: opacity },
        },
        transparent: opacity < 1,
      }),
    // Uniforms are synchronised below; the material instance is created once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    material.uniforms.uColor?.value.set(color);
    material.uniforms.uRim?.value.set(rim);
    if (material.uniforms.uIntensity) material.uniforms.uIntensity.value = intensity;
    if (material.uniforms.uOpacity) material.uniforms.uOpacity.value = opacity;
    material.transparent = opacity < 1;
    material.needsUpdate = true;
  }, [material, color, rim, intensity, opacity]);

  useEffect(() => () => material.dispose(), [material]);

  return (
    <mesh
      onClick={onClick}
      onPointerOver={onPointerOver}
      onPointerOut={onPointerOut}
      castShadow={false}
      receiveShadow={false}
    >
      <icosahedronGeometry args={[Math.max(0.05, radius), detail]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
};
