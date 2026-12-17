/** Falling snow: one instanced quad mesh (2,400 flakes, under the 3k budget), animated on the GPU. */
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from "three";
import { createRng } from "./rng";

export const SNOW_COUNT = 2400;
const BOX_MIN = new Vector3(-12, 0, -14);
const BOX_SIZE = new Vector3(76, 20, 28);

const vertex = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uTime;
  uniform vec3 uMin;
  uniform vec3 uSize;
  varying vec2 vUv;
  varying float vNear;
  #include <fog_pars_vertex>
  void main() {
    vec3 p = uMin + aSeed.xyz * uSize;
    float speed = 0.7 + aSeed.w * 0.6;
    p.y = uMin.y + mod(p.y - uMin.y - uTime * speed, uSize.y);
    p.x = uMin.x + mod(p.x - uMin.x + uTime * 0.35 + sin(uTime * 0.8 + aSeed.w * 40.0) * 0.4, uSize.x);
    p.z += sin(uTime * 0.6 + aSeed.w * 25.0) * 0.3;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    mvPosition.xy += position.xy * (0.035 + aSeed.w * 0.035);
    gl_Position = projectionMatrix * mvPosition;
    vUv = uv;
    vNear = smoothstep(2.0, 6.0, -mvPosition.z); // flakes right at the lens would be blobs
    #include <fog_vertex>
  }
`;
const fragment = /* glsl */ `
  varying vec2 vUv;
  varying float vNear;
  #include <fog_pars_fragment>
  void main() {
    float d = length(vUv - 0.5);
    float a = smoothstep(0.5, 0.1, d) * 0.85 * vNear;
    gl_FragColor = vec4(vec3(0.86, 0.9, 0.97), a);
    #include <fog_fragment>
  }
`;

export function Snow() {
  const mesh = useMemo(() => {
    const quad = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute("position", quad.getAttribute("position"));
    g.setAttribute("uv", quad.getAttribute("uv"));
    const r = createRng(1234);
    const seeds = new Float32Array(SNOW_COUNT * 4).map(() => r());
    g.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 4));
    g.instanceCount = SNOW_COUNT;
    const mat = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uTime: { value: 0 }, uMin: { value: BOX_MIN }, uSize: { value: BOX_SIZE } }]),
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    const m = new Mesh(g, mat);
    m.frustumCulled = false;
    m.name = "snowfall";
    return m;
  }, []);
  useEffect(() => () => {
    mesh.geometry.dispose();
    (mesh.material as ShaderMaterial).dispose();
  }, [mesh]);
  useFrame(({ clock }) => {
    (mesh.material as ShaderMaterial).uniforms.uTime.value = clock.elapsedTime;
  });
  return <primitive object={mesh} />;
}
