/**
 * Bukhari stovepipes on every building, and smoke from the ones whose homes are cold.
 *
 * An electric heater makes no smoke, so smoke does not mean "heater on". It means a home
 * wants heat (sim `want`) and has no electric heat (sim `on` false): in Kashmir that is when
 * the wood bukhari gets lit. A visual reading of the sim state only: the sim does not model
 * wood burning, and nothing here is counted anywhere.
 *  - normal evening: no smoke. Power cut, or a tripped transformer: every chimney.
 *  - restore: per building, the share of its homes with want && !on.
 * A puff takes its strength when it leaves the pipe, so a plume drifts off when a home's
 * turn starts instead of vanishing. One Points draw call, one mesh for the pipes.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Mesh,
  MeshStandardMaterial,
  NormalBlending,
  Points,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector2,
  Vector3,
  type PerspectiveCamera,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useTelemetry, useWorldFrame } from "../data/store";
import { homeForPane } from "../data/adapt";
import type { World } from "../data/telemetry";
import { useStreetRefs } from "./refs";
import { createRng, range } from "./rng";

const PUFFS = 26; // per chimney
const LIFE_S = 7;
const RISE_M = 6;
const WIND = new Vector3(0.45, 0, 0.12); // m/s, gentle, down the valley
const TWEEN_S = 1.2;
/** Label points sit 1.2 m above the ridge (Houses.tsx). */
const LABEL_ABOVE_RIDGE = 1.2;

const vert = /* glsl */ `
  attribute float aAlpha;
  attribute float aSize;
  uniform float uScale;
  varying float vAlpha;
  #include <fog_pars_vertex>
  void main() {
    vAlpha = aAlpha;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const frag = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  #include <fog_pars_fragment>
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = vAlpha * smoothstep(0.5, 0.05, d);
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

interface Chimney {
  id: string;
  top: Vector3;
  /** Telemetry home indices in this building. */
  homes: number[];
  strength: number;
}

export function Smoke({ world }: { world: World }) {
  const stage = useTelemetry((s) => s.stage);
  const frame = useWorldFrame(world);
  const houseTops = useStreetRefs((s) => s.houseTops);
  const panes = useStreetRefs((s) => s.panes);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;

  const built = useMemo(() => {
    const ids = Object.keys(houseTops);
    if (!ids.length) return null;
    const rand = createRng(5150);
    const pipes: BufferGeometry[] = [];
    const chimneys: Chimney[] = ids.map((id) => {
      const at = houseTops[id];
      const ridge = at.y - LABEL_ABOVE_RIDGE;
      const x = at.x + (rand() < 0.5 ? -1 : 1) * range(rand, 1.0, 2.0);
      const len = range(rand, 2.4, 3.0); // base hidden in the roof, about 1 m showing
      pipes.push(new CylinderGeometry(0.09, 0.09, len, 8, 1, true).translate(x, ridge - 1.6 + len / 2, at.z));
      // Rain cap.
      pipes.push(new CylinderGeometry(0.02, 0.2, 0.12, 8).translate(x, ridge - 1.6 + len + 0.12, at.z));
      return { id, top: new Vector3(x, ridge - 1.6 + len + 0.1, at.z), homes: [], strength: 0 };
    });
    const pipeMesh = new Mesh(mergeGeometries(pipes), new MeshStandardMaterial({ color: "#2B2F33", metalness: 0.6, roughness: 0.5 }));
    pipeMesh.name = "stovepipes";
    pipes.forEach((g) => g.dispose());

    const n = chimneys.length * PUFFS;
    const geo = new BufferGeometry();
    const pos = new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage);
    const alpha = new BufferAttribute(new Float32Array(n), 1).setUsage(DynamicDrawUsage);
    const size = new BufferAttribute(new Float32Array(n), 1).setUsage(DynamicDrawUsage);
    geo.setAttribute("position", pos);
    geo.setAttribute("aAlpha", alpha);
    geo.setAttribute("aSize", size);
    const puffs = Array.from({ length: n }, (_, i) => ({
      c: Math.floor(i / PUFFS),
      phase: (i % PUFFS) / PUFFS + range(rand, -0.01, 0.01),
      sway: range(rand, 0, Math.PI * 2),
      spread: range(rand, 0.6, 1.4),
      s: 0,
      prevAge: 1,
    }));
    const mat = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uColor: { value: new Color("#8E9AA8") }, uScale: { value: 500 } }]),
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      fog: true,
    });
    const points = new Points(geo, mat);
    points.name = "smoke";
    points.frustumCulled = false;
    points.renderOrder = 2;
    return { chimneys, pipeMesh, points, puffs, pos, alpha, size, geo, mat };
  }, [houseTops]);

  // Which telemetry homes live in which building (one each on the 12-home street).
  useEffect(() => {
    if (!built) return;
    const homes = frame?.homes.length ?? 0;
    for (const ch of built.chimneys) {
      const set = new Set<number>();
      for (const p of panes) {
        if (p.house !== ch.id) continue;
        const k = homeForPane(p.house, p.home, homes, built.chimneys.length);
        if (k !== null) set.add(k);
      }
      ch.homes = [...set];
    }
  }, [built, panes, frame?.homes.length]);

  useEffect(
    () => () => {
      if (!built) return;
      built.geo.dispose();
      built.mat.dispose();
      built.pipeMesh.geometry.dispose();
      (built.pipeMesh.material as MeshStandardMaterial).dispose();
    },
    [built],
  );

  const buf = useMemo(() => new Vector2(), []);
  useFrame(({ clock }, dt) => {
    if (!built) return;
    gl.getDrawingBufferSize(buf);
    built.mat.uniforms.uScale.value = buf.y / (2 * Math.tan((camera.fov * Math.PI) / 360));

    const allCold = stage === "cut" || (stage === "restore" && !!frame && !frame.powerOn);
    const k = 1 - Math.exp(-dt / TWEEN_S);
    for (const ch of built.chimneys) {
      let target = 0;
      if (allCold) target = 1;
      else if (stage === "restore" && frame && ch.homes.length) {
        target = ch.homes.filter((i) => frame.homes[i] && frame.homes[i].want && !frame.homes[i].on).length / ch.homes.length;
      }
      ch.strength += (target - ch.strength) * k;
    }

    const t = clock.elapsedTime;
    built.puffs.forEach((p, i) => {
      const ch = built.chimneys[p.c];
      const age = (t / LIFE_S + p.phase) % 1;
      if (age < p.prevAge) p.s = ch.strength; // a new puff leaves the pipe
      p.prevAge = age;
      const life = age * LIFE_S;
      const up = RISE_M * (1 - (1 - age) * (1 - age)); // fast out of the pipe, slowing
      const wobble = Math.sin(t * 0.7 + p.sway) * 0.35 * age * p.spread;
      built.pos.setXYZ(
        i,
        ch.top.x + WIND.x * life + wobble,
        ch.top.y + up,
        ch.top.z + WIND.z * life + Math.cos(t * 0.5 + p.sway) * 0.3 * age * p.spread,
      );
      built.size.setX(i, 0.35 + 2.6 * Math.sqrt(age) * p.spread);
      built.alpha.setX(i, p.s * 0.42 * Math.min(1, age * 8) * (1 - age) * (1 - age));
    });
    built.pos.needsUpdate = built.alpha.needsUpdate = built.size.needsUpdate = true;
  });

  if (!built) return null;
  return (
    <>
      <primitive object={built.pipeMesh} />
      <primitive object={built.points} />
    </>
  );
}
