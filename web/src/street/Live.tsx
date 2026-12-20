/**
 * Maps telemetry to visuals. Reads only the telemetry store (stage + this world's frame) and
 * writes to scene handles from useStreetRefs. Rules (docs/3d-plan.md "Linking the scene"):
 *  - window: heater on -> warm glow; powered, idle -> dim lamp light; queued (queuePos) -> faint blue;
 *    cut or tripped -> dark. Two windows show a faint candle during the cut.
 *  - the 4 homes nearest the camera also get a small orange point light while heating.
 *  - power wires: load colour (blue < 70 %, amber 70-100 %, red > 100 %); dark with no power.
 *  - street lamps (P1, P4): on with power.
 *  - trip (powerOn true -> false during restore): spark burst + flash, flicker, then black out.
 * Colours tween over ~0.5 s so changes feel physical.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  DynamicDrawUsage,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  Vector3,
} from "three";
import { useTelemetry, useWorldFrame } from "../data/store";
import { homeForPane, type StreetFrame } from "../data/adapt";
import type { World } from "../data/telemetry";
import { loadColor, WIRE_IDLE } from "./Infra";
import { useStreetRefs, type PaneRef } from "./refs";
import { createRng } from "./rng";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Window colours (base hex, also used by the legend). */
export const WINDOW_HEX = { heating: "#FF6A3D", on: "#FFD9A8", queued: "#6FA8FF", dark: "#05080B" } as const;

/** HDR colours: values above 1 bloom. */
const C = {
  heat: new Color(WINDOW_HEX.heating).multiplyScalar(2.5),
  light: new Color(WINDOW_HEX.on).multiplyScalar(1.25),
  queued: new Color(WINDOW_HEX.queued).multiplyScalar(0.5),
  rear: new Color("#FFD9A8").multiplyScalar(0.7),
  dark: new Color(WINDOW_HEX.dark),
  candle: new Color("#FF9A3D").multiplyScalar(0.6),
  lamp: new Color("#FFB25A").multiplyScalar(4),
};
const LAMP_INTENSITY = 18;
/** Additive lamp glow colours (pool on the snow, cone in the air). */
const POOL = new Color("#FF9A40").multiplyScalar(0.55);
const CONE = new Color("#FFB25A").multiplyScalar(0.06);

/** Soft radial falloff, white centre to transparent edge. */
function radialTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.45)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

/** Vertical falloff for the light cone: bright at the lamp (top, v = 1), gone at the ground. */
function coneTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(1, "rgba(255,255,255,0.05)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 128);
  return new CanvasTexture(c);
}
const HEATER_INTENSITY = 3;
const TWEEN_S = 0.12; // exp time constant: ~0.5 s to settle
const SPARK_S = 0.6;
const FLICKER_S = 0.9;
const SPARKS = 40;

const FREEZE_FX = (() => {
  const v = new URLSearchParams(location.search).get("tripfx");
  return v !== null && Number.isFinite(Number(v)) ? Number(v) : null;
})();

type Powered = { on: true; frame: StreetFrame | null } | { on: false };

/** Buildings B1-B12 (one home each when telemetry has 12 homes). */
const BUILDINGS = 12;

/** Target colour of one pane. */
function paneTarget(p: PaneRef, power: Powered, lit: (inst: number) => boolean, out: Color): Color {
  if (!power.on) return out.copy(C.dark);
  if (p.home < 0) return out.copy(lit(p.instance) ? C.rear : C.dark);
  const f = power.frame;
  if (!f) return out.copy(lit(p.instance) ? C.light : C.dark); // normal evening: lights only
  const k = homeForPane(p.house, p.home, f.homes.length, BUILDINGS);
  const h = k === null ? undefined : f.homes[k];
  if (!h) return out.copy(lit(p.instance) ? C.rear : C.dark); // more panes than homes: stairwells
  if (h.on) return out.copy(C.heat);
  if (h.queuePos !== null) return out.copy(C.queued);
  return out.copy(C.light);
}

export function Live({ world }: { world: World }) {
  const stage = useTelemetry((s) => s.stage);
  const frame = useWorldFrame(world);
  const refs = useStreetRefs();
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);

  // Which non-home panes have a light on: fixed per pane (seeded), so it never flickers.
  const litRear = useMemo(() => {
    const r = createRng(7);
    const set = new Set<number>();
    for (const p of refs.panes) if (r() < 0.45) set.add(p.instance);
    return (i: number) => set.has(i);
  }, [refs.panes]);
  const candles = useMemo(() => refs.panes.filter((p) => p.home >= 0).slice(5, 6).concat(refs.panes.filter((p) => p.home >= 0).slice(40, 41)), [refs.panes]);

  // Heater lights for the 4 home panes nearest the camera; lamp lights at P1 and P4; flash.
  const lights = useMemo(() => {
    const cam = camera.position.clone();
    const near = refs.panes
      .filter((p) => p.home >= 0)
      .sort((a, b) => a.at.distanceTo(cam) - b.at.distanceTo(cam))
      .slice(0, 4);
    const heaters = near.map((p) => {
      const l = new PointLight("#FF7A45", 0, 5, 2);
      l.position.copy(p.at).addScaledVector(p.normal, 0.6);
      return { l, pane: p };
    });
    const lamps = refs.lamps.map((v) => {
      const l = new PointLight("#FFB25A", LAMP_INTENSITY, 18, 2);
      l.position.copy(v).add(new Vector3(0, -0.3, 0));
      return l;
    });
    const flash = new PointLight("#FFFFFF", 0, 30, 2);
    // Sodium glow: a soft pool on the snow and a faint cone through the falling snow, additive.
    const poolMat = new MeshBasicMaterial({ map: radialTexture(), color: POOL, blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false });
    const coneMat = new MeshBasicMaterial({ map: coneTexture(), color: CONE, blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide, fog: false });
    const glow = new Group();
    glow.name = "lamp-glow";
    if (refs.lamps.length) {
      // One mesh for all pools and one for all cones (2 draw calls).
      const pool = new Mesh(mergeGeometries(refs.lamps.map((v) => new PlaneGeometry(9, 9).rotateX(-Math.PI / 2).translate(v.x, 0.03, v.z))), poolMat);
      pool.renderOrder = 2;
      const cone = new Mesh(
        mergeGeometries(refs.lamps.map((v) => new CylinderGeometry(0.15, 2.6, v.y - 0.3, 24, 1, true).translate(v.x, (v.y - 0.3) / 2, v.z))),
        coneMat,
      );
      cone.renderOrder = 3;
      glow.add(pool, cone);
    }
    return { heaters, lamps, flash, glow, poolMat, coneMat };
  }, [camera, refs.panes, refs.lamps]);
  useEffect(() => {
    const all = [...lights.heaters.map((h) => h.l), ...lights.lamps, lights.flash, lights.glow];
    scene.add(...all);
    return () => {
      scene.remove(...all);
      for (const m of lights.glow.children) (m as Mesh).geometry.dispose();
      lights.poolMat.map?.dispose();
      lights.coneMat.map?.dispose();
      lights.poolMat.dispose();
      lights.coneMat.dispose();
    };
  }, [scene, lights]);

  // Spark particles: one instanced mesh of small additive quads.
  const sparks = useMemo(() => {
    const mat = new MeshBasicMaterial({ color: new Color("#FFB04A").multiplyScalar(6), blending: AdditiveBlending, transparent: true, depthWrite: false });
    const mesh = new InstancedMesh(new PlaneGeometry(0.06, 0.06), mat, SPARKS);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.name = "sparks";
    const r = createRng(99);
    const vel = Array.from({ length: SPARKS }, () => new Vector3(r() - 0.5, r() * 0.9 + 0.2, r() - 0.5).normalize().multiplyScalar(2 + r() * 4));
    return { mesh, vel };
  }, []);
  useEffect(() => {
    scene.add(sparks.mesh);
    return () => void scene.remove(sparks.mesh);
  }, [scene, sparks]);

  // Mutable state across frames.
  const st = useRef({ wasOn: false, tripAt: -1, held: null as StreetFrame | null, cur: [] as Color[] });
  const tmp = useMemo(() => ({ c: new Color(), o: new Object3D(), v: new Vector3() }), []);

  useFrame(({ clock }, dt) => {
    const { glass, panes, powerWires, lampGlass, spark } = refs;
    if (!glass || !panes.length) return;
    const now = clock.elapsedTime;
    const s = st.current;
    if (s.cur.length !== glass.count) s.cur = Array.from({ length: glass.count }, () => C.dark.clone());

    // Power state from the store.
    let power: Powered;
    if (stage === "normal") power = { on: true, frame: null };
    else if (stage === "cut") power = { on: false };
    else power = frame && frame.powerOn ? { on: true, frame } : frame ? { on: false } : { on: true, frame: null };

    // Trip: powered -> unpowered while restoring. Hold the last lit frame through the flicker.
    if (stage === "restore" && s.wasOn && !power.on) {
      s.tripAt = now;
      sparks.mesh.visible = true;
      document.body.dataset.trip = String(frame?.t ?? ""); // for the shot script
    }
    if (stage !== "restore") s.tripAt = -1;
    if (power.on) s.held = power.on ? power.frame : null;
    s.wasOn = power.on;

    // `?tripfx=0.12` (debug/shots) holds the effect at that many seconds after the trip.
    const since = s.tripAt < 0 ? Infinity : FREEZE_FX ?? now - s.tripAt;
    const flickering = since < FLICKER_S;
    // During the flicker the street shows the held frame, randomly on/off (a pure function of
    // the time since the trip, so a held moment always looks the same).
    const flickerOn = flickering && Math.sin(since * 160) * Math.sin(since * 97) > -0.1 && since < FLICKER_S * 0.85;
    const shown: Powered = flickering ? (flickerOn ? { on: true, frame: s.held } : { on: false }) : power;
    const instant = flickering; // no tween while flickering

    const k = instant ? 1 : 1 - Math.exp(-dt / TWEEN_S);
    for (const p of panes) {
      const target = paneTarget(p, shown, litRear, tmp.c);
      const cur = s.cur[p.instance];
      cur.lerp(target, k);
      glass.setColorAt(p.instance, cur);
    }
    if (stage === "cut") {
      for (const p of candles) {
        const f = 0.6 + 0.4 * Math.sin(now * 13 + p.instance) * Math.sin(now * 7.3);
        glass.setColorAt(p.instance, tmp.c.copy(C.candle).multiplyScalar(f));
      }
    }
    if (glass.instanceColor) glass.instanceColor.needsUpdate = true;

    // Heater point lights follow their home's state.
    for (const { l, pane } of lights.heaters) {
      const f = shown.on ? shown.frame : null;
      const hk = f ? homeForPane(pane.house, pane.home, f.homes.length, BUILDINGS) : null;
      const target = f && hk !== null && f.homes[hk]?.on ? HEATER_INTENSITY : 0;
      l.intensity += (target - l.intensity) * k;
    }
    // Lamps.
    const lampOn = shown.on ? 1 : 0;
    for (const l of lights.lamps) l.intensity += (lampOn * LAMP_INTENSITY - l.intensity) * k;
    const glowK = (lights.lamps[0]?.intensity ?? 0) / LAMP_INTENSITY;
    lights.poolMat.color.copy(POOL).multiplyScalar(glowK);
    lights.coneMat.color.copy(CONE).multiplyScalar(glowK);
    lights.glow.visible = glowK > 0.01;
    // A cone seen from inside or close up reads as a solid wedge: fade it out within 9 m.
    let near = Infinity;
    for (const v of refs.lamps) near = Math.min(near, Math.hypot(camera.position.x - v.x, camera.position.z - v.z));
    lights.coneMat.color.multiplyScalar(Math.min(1, Math.max(0, (near - 5) / 4)));
    if (lampGlass) (lampGlass.material as MeshBasicMaterial).color.copy(shown.on ? C.lamp : C.dark);

    // Wires.
    if (powerWires) {
      const f = shown.on ? shown.frame : null;
      const target = tmp.c.set(shown.on && f ? loadColor(f.loadPct) : WIRE_IDLE);
      powerWires.color.lerp(target, k);
      powerWires.emissive.lerp(target, k);
      powerWires.emissiveIntensity = shown.on && f ? 0.6 : 0.1;
    }

    // Spark burst and flash at the HT bushing.
    if (spark && since < SPARK_S) {
      const origin = spark.getWorldPosition(tmp.v);
      lights.flash.position.copy(origin);
      lights.flash.intensity = since < 0.15 ? 150 : 0;
      for (let i = 0; i < SPARKS; i++) {
        const v = sparks.vel[i];
        tmp.o.position.set(origin.x + v.x * since, origin.y + v.y * since - 4.9 * since * since, origin.z + v.z * since);
        tmp.o.quaternion.copy(camera.quaternion);
        tmp.o.scale.setScalar(Math.max(0.01, 1 - since / SPARK_S) * (1 + (i % 3)));
        tmp.o.updateMatrix();
        sparks.mesh.setMatrixAt(i, tmp.o.matrix);
      }
      sparks.mesh.instanceMatrix.needsUpdate = true;
    } else {
      sparks.mesh.visible = false;
      lights.flash.intensity = 0;
    }
  });
  return null;
}
