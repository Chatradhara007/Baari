/**
 * Camera presets (Hero, Aerial plan, Close TX), Free look and Reset. Presets ease in over
 * 0.8 s. Free look orbits the middle of the street a full 360 deg (Surroundings.tsx fills
 * every direction), kept above the roofs and inside the fog's reach by polar and distance
 * limits. Walk puts you in the lane at eye height. Close TX adds a dim inspection light at the TX.
 * `?cam=px,py,pz,tx,ty,tz` (shot script) overrides the first view.
 */
import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { FogExp2, MathUtils, Spherical, Vector3, type PerspectiveCamera } from "three";
import { useTelemetry } from "../data/store";
import { useUi, type View } from "../ui/uiStore";
import { TX_POS } from "./Infra";

interface Pose {
  position: Vector3;
  target: Vector3;
  up: Vector3;
  fog: number;
  /** Vertical field of view in degrees; DEFAULT_FOV when left out. */
  fov?: number;
}

export const DEFAULT_FOV = 45;

const UP = new Vector3(0, 1, 0);
/** Fog density for the street-centred fog in Street.tsx (depth there is metres outside the street, plus a little camera distance). */
export const FOG_DENSITY = 0.1;
/** Walk: eye height and the part of the lane you can walk (the street is x 0..60, the lane z +-3). */
const EYE_Y = 1.7;
const WALK = { minX: -4, maxX: 64, halfZ: 2.4, speed: 4, turn: 1.6 };

export const POSES: Record<Exclude<View, "free">, Pose> = {
  // High over the south row: the north row's windows, every chimney, the wires and the TX in one frame. Far back
  // with a long lens (32°), so the near roofs aren't stretched and the whole street fits.
  hero: { position: new Vector3(30, 62, -31.5), target: new Vector3(30, 0, 5), up: UP, fog: FOG_DENSITY, fov: 32 },
  // Straight down on the lane; screen-up is -z so x runs left to right (south row on top).
  aerial: { position: new Vector3(30, 58, 0), target: new Vector3(30, 0, 0), up: new Vector3(0, 0, -1), fog: 0.05 },
  tx: { position: new Vector3(15.5, 6.5, 2.4), target: new Vector3(TX_POS.x, 5.6, TX_POS.z), up: UP, fog: FOG_DENSITY },
  // Standing in the lane at the west end, eye height, looking east down the street.
  walk: { position: new Vector3(3, EYE_Y, 0), target: new Vector3(13, EYE_Y, 0), up: UP, fog: FOG_DENSITY },
};

/**
 * Landing window: standing on a roof at the west end, looking down the lane to the mountains, the
 * sodium lamps and the transformer in one frame. The camera drifts slowly around it while the
 * landing shows, and eases to the story's pose once the story starts.
 */
export const LANDING: Pose = { position: new Vector3(-10, 13, -3.5), target: new Vector3(28, 2, 0.5), up: UP, fog: FOG_DENSITY, fov: 55 };
const REDUCED_MOTION = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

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
  const intro = useUi((s) => s.story && s.intro);
  const replaying = useTelemetry((s) => s.mode) === "replay";
  const landing = intro && replaying;
  const size = useThree((s) => s.size);
  const target = useMemo(() => new Vector3(), []);
  const tmpDrift = useMemo(() => new Vector3(), []);
  const tween = useRef<{ from: Pose; to: Pose; t: number } | null>(null);
  const first = useRef(true);
  // The pose Free look starts from.
  const freeFrom = useRef<Pose>(POSES.hero);
  // Free look's controls mount once the camera has eased into the orbit.
  const [orbiting, setOrbiting] = useState(false);
  const [walking, setWalking] = useState(false);

  useEffect(() => {
    setOrbiting(false);
    setWalking(false);
    if (view === "free") {
      const from: Pose = { position: camera.position.clone(), target: target.clone(), up: camera.up.clone(), fog: (scene.fog as FogExp2).density, fov: camera.fov };
      tween.current = { from, to: orbitStart(freeFrom.current), t: 0 };
      return;
    }
    const to = landing ? LANDING : (first.current && urlPose()) || POSES[view];
    // Free look orbits the street from the hero view (or the ?cam view), never from the
    // top-down or the close-up pose, whose orbits would pass through houses.
    freeFrom.current = view === "hero" && !landing ? to : POSES.hero;
    if (first.current) {
      first.current = false;
      apply(to, 1, to);
      return;
    }
    const from: Pose = { position: camera.position.clone(), target: target.clone(), up: camera.up.clone(), fog: (scene.fog as FogExp2).density, fov: camera.fov };
    tween.current = { from, to, t: 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, seq, landing]);

  function apply(a: Pose, k: number, b: Pose) {
    camera.position.lerpVectors(a.position, b.position, k);
    target.lerpVectors(a.target, b.target, k);
    camera.up.lerpVectors(a.up, b.up, k).normalize();
    // Avoid a degenerate up when looking straight down mid-tween.
    if (camera.up.lengthSq() < 1e-6) camera.up.copy(b.up);
    camera.lookAt(target);
    if (scene.fog instanceof FogExp2) scene.fog.density = MathUtils.lerp(a.fog, b.fog, k);
    const fov = MathUtils.lerp(a.fov ?? DEFAULT_FOV, b.fov ?? DEFAULT_FOV, k);
    if (Math.abs(camera.fov - fov) > 1e-3) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  useFrame(({ clock }, dt) => {
    const tw = tween.current;
    if (!tw && landing) {
      // Centre the projection on the landing's framed window, so the shot is composed for it.
      const win = document.querySelector("[data-landing-window]")?.getBoundingClientRect();
      if (win && win.width > 0) {
        const dx = win.left + win.width / 2 - size.width / 2;
        const dy = win.top + win.height / 2 - size.height / 2;
        camera.setViewOffset(size.width, size.height, -dx, -dy, size.width, size.height);
      }
      // A slow drift (all offsets start at 0, so there is no jump on the first frame).
      const t = REDUCED_MOTION ? 0 : clock.elapsedTime;
      camera.position.copy(LANDING.position).add(tmpDrift.set(2.5 * Math.sin(t * 0.07), 0.8 * Math.sin(t * 0.05), 1.2 * Math.sin(t * 0.09)));
      camera.lookAt(LANDING.target);
      target.copy(LANDING.target);
      return;
    }
    if (!landing && camera.view?.enabled) camera.clearViewOffset();
    if (!tw) return;
    tw.t = Math.min(1, tw.t + dt / EASE_S);
    apply(tw.from, MathUtils.smootherstep(tw.t, 0, 1), tw.to);
    if (tw.t >= 1) {
      tween.current = null;
      if (view === "free") setOrbiting(true);
      if (view === "walk") setWalking(true);
    }
  });

  return (
    <>
      {/* Dim cold fill on the lane side of the TX; on only in Close TX (kept mounted: no shader rebuild). */}
      <pointLight position={[19, 7, 0.5]} color="#9DB7E0" intensity={view === "tx" ? 30 : 0} distance={14} decay={2} />
      {view === "free" && orbiting && <FreeLook key={seq} />}
      {view === "walk" && walking && <Walk key={seq} />}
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

/**
 * Walk the lane at eye height: W/S or up/down move, A/D or left/right turn (with Shift they step
 * sideways), drag to look. Kept inside the lane, so you can't walk through the houses.
 */
function Walk() {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const keys = useRef(new Set<string>());
  const look = useMemo(() => {
    const d = new Vector3();
    camera.getWorldDirection(d);
    return { yaw: Math.atan2(d.x, d.z), pitch: Math.asin(MathUtils.clamp(d.y, -1, 1)) };
  }, [camera]);
  useEffect(() => {
    const el = gl.domElement;
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(k)) {
        keys.current.add(k);
        if (k.startsWith("arrow")) e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    const blur = () => keys.current.clear();
    let drag: { x: number; y: number } | null = null;
    const pDown = (e: PointerEvent) => (drag = { x: e.clientX, y: e.clientY });
    const pMove = (e: PointerEvent) => {
      if (!drag) return;
      look.yaw -= (e.clientX - drag.x) * 0.004;
      look.pitch = MathUtils.clamp(look.pitch - (e.clientY - drag.y) * 0.004, -0.6, 0.9);
      drag = { x: e.clientX, y: e.clientY };
    };
    const pUp = () => (drag = null);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    el.addEventListener("pointerdown", pDown);
    window.addEventListener("pointermove", pMove);
    window.addEventListener("pointerup", pUp);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      el.removeEventListener("pointerdown", pDown);
      window.removeEventListener("pointermove", pMove);
      window.removeEventListener("pointerup", pUp);
    };
  }, [gl, look]);
  const tmp = useMemo(() => new Vector3(), []);
  useFrame((_, dt) => {
    const k = keys.current;
    const step = Math.min(dt, 0.1);
    const fwd = (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0);
    const side = (k.has("d") || k.has("arrowright") ? 1 : 0) - (k.has("a") || k.has("arrowleft") ? 1 : 0);
    let strafe = 0;
    if (k.has("shift")) strafe = side;
    else look.yaw -= side * WALK.turn * step;
    const sx = Math.sin(look.yaw);
    const sz = Math.cos(look.yaw);
    camera.position.x = MathUtils.clamp(camera.position.x + (sx * fwd - sz * strafe) * WALK.speed * step, WALK.minX, WALK.maxX);
    camera.position.z = MathUtils.clamp(camera.position.z + (sz * fwd + sx * strafe) * WALK.speed * step, -WALK.halfZ, WALK.halfZ);
    camera.position.y = EYE_Y;
    const cp = Math.cos(look.pitch);
    tmp.set(camera.position.x + sx * cp, EYE_Y + Math.sin(look.pitch), camera.position.z + sz * cp);
    camera.up.copy(UP);
    camera.lookAt(tmp);
  });
  return null;
}
