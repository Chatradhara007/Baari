/**
 * Camera presets (Hero, Aerial plan, Close TX), Free look and Reset. Presets ease in over
 * 0.8 s. Free look orbits the middle of the street a full 360 deg (Surroundings.tsx fills
 * every direction), kept above the roofs and inside the fog's reach by polar and distance
 * limits. Close TX adds a dim inspection light at the TX.
 * `?cam=px,py,pz,tx,ty,tz` (shot script) overrides the first view.
 */
import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { FogExp2, MathUtils, Spherical, Vector3, type PerspectiveCamera } from "three";
import { useUi, type View } from "../ui/uiStore";
import { TX_POS } from "./Infra";

interface Pose {
  position: Vector3;
  target: Vector3;
  up: Vector3;
  fog: number;
}

const UP = new Vector3(0, 1, 0);
export const FOG_DENSITY = 0.011;

export const POSES: Record<Exclude<View, "free">, Pose> = {
  // High over the south row: the north row's windows, every chimney, the wires and the TX in one frame.
  hero: { position: new Vector3(30, 46, -22), target: new Vector3(30, 0, 5), up: UP, fog: FOG_DENSITY },
  // Straight down on the lane; screen-up is -z so x runs left to right (south row on top).
  aerial: { position: new Vector3(30, 58, 0), target: new Vector3(30, 0, 0), up: new Vector3(0, 0, -1), fog: 0.004 },
  tx: { position: new Vector3(15.5, 6.5, 2.4), target: new Vector3(TX_POS.x, 5.6, TX_POS.z), up: UP, fog: FOG_DENSITY },
};

/** Free look orbits this point: the middle of the lane, a little above it. */
const ORBIT_CENTRE = new Vector3(30, 3, 0);
/** Free look limits: a drone over the roofs, never down among the neighbourhood's houses. */
const ORBIT = { minPolar: MathUtils.degToRad(26), maxPolar: MathUtils.degToRad(64), minDist: 30, maxDist: 64 };

/** Where Free look starts: the given pose's position, moved inside the orbit limits. */
function orbitStart(p: Pose): Pose {
  const s = new Spherical().setFromVector3(p.position.clone().sub(ORBIT_CENTRE));
  s.phi = MathUtils.clamp(s.phi, ORBIT.minPolar, ORBIT.maxPolar);
  s.radius = MathUtils.clamp(s.radius, ORBIT.minDist, ORBIT.maxDist);
  return { position: new Vector3().setFromSpherical(s).add(ORBIT_CENTRE), target: ORBIT_CENTRE.clone(), up: UP, fog: FOG_DENSITY };
}
const EASE_S = 0.8;

function urlPose(): Pose | null {
  const v = new URLSearchParams(location.search).get("cam")?.split(",").map(Number);
  if (v?.length !== 6 || !v.every(Number.isFinite)) return null;
  return { position: new Vector3(v[0], v[1], v[2]), target: new Vector3(v[3], v[4], v[5]), up: UP, fog: FOG_DENSITY };
}

export function CameraRig() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const scene = useThree((s) => s.scene);
  const view = useUi((s) => s.view);
  const seq = useUi((s) => s.viewSeq);
  const target = useMemo(() => new Vector3(), []);
  const tween = useRef<{ from: Pose; to: Pose; t: number } | null>(null);
  const first = useRef(true);
  // The pose Free look starts from.
  const freeFrom = useRef<Pose>(POSES.hero);
  // Free look's controls mount once the camera has eased into the orbit.
  const [orbiting, setOrbiting] = useState(false);

  useEffect(() => {
    setOrbiting(false);
    if (view === "free") {
      const from: Pose = { position: camera.position.clone(), target: target.clone(), up: camera.up.clone(), fog: (scene.fog as FogExp2).density };
      tween.current = { from, to: orbitStart(freeFrom.current), t: 0 };
      return;
    }
    const to = (first.current && urlPose()) || POSES[view];
    // Free look orbits the street from the hero view (or the ?cam view), never from the
    // top-down or the close-up pose, whose orbits would pass through houses.
    freeFrom.current = view === "hero" ? to : POSES.hero;
    if (first.current) {
      first.current = false;
      apply(to, 1, to);
      return;
    }
    const from: Pose = { position: camera.position.clone(), target: target.clone(), up: camera.up.clone(), fog: (scene.fog as FogExp2).density };
    tween.current = { from, to, t: 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, seq]);

  function apply(a: Pose, k: number, b: Pose) {
    camera.position.lerpVectors(a.position, b.position, k);
    target.lerpVectors(a.target, b.target, k);
    camera.up.lerpVectors(a.up, b.up, k).normalize();
    // Avoid a degenerate up when looking straight down mid-tween.
    if (camera.up.lengthSq() < 1e-6) camera.up.copy(b.up);
    camera.lookAt(target);
    if (scene.fog instanceof FogExp2) scene.fog.density = MathUtils.lerp(a.fog, b.fog, k);
  }

  useFrame((_, dt) => {
    const tw = tween.current;
    if (!tw) return;
    tw.t = Math.min(1, tw.t + dt / EASE_S);
    apply(tw.from, MathUtils.smootherstep(tw.t, 0, 1), tw.to);
    if (tw.t >= 1) {
      tween.current = null;
      if (view === "free") setOrbiting(true);
    }
  });

  return (
    <>
      {/* Dim cold fill on the lane side of the TX; on only in Close TX (kept mounted: no shader rebuild). */}
      <pointLight position={[19, 7, 0.5]} color="#9DB7E0" intensity={view === "tx" ? 30 : 0} distance={14} decay={2} />
      {view === "free" && orbiting && <FreeLook key={seq} />}
    </>
  );
}

function FreeLook() {
  return (
    <OrbitControls
      makeDefault
      target={ORBIT_CENTRE.toArray()}
      enablePan={false}
      enableDamping
      minPolarAngle={ORBIT.minPolar}
      maxPolarAngle={ORBIT.maxPolar}
      minDistance={ORBIT.minDist}
      maxDistance={ORBIT.maxDist}
    />
  );
}
