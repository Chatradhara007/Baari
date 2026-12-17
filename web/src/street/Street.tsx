import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { ACESFilmicToneMapping, DirectionalLight, FogExp2, SRGBColorSpace, Vector3 } from "three";
import { useWorldFrame } from "../data/store";
import { Houses } from "./Houses";
import { Infra } from "./Infra";
import { Live } from "./Live";
import { Snow } from "./Snow";
import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { createKitMaterials, disposeKitMaterials } from "./kit/materials";
import { STREET_SEED } from "./rng";
import type { World } from "../data/telemetry";

/** Units are metres. Lane runs along X from 0 to 60, Z is across the lane, Y is up (docs plan). */
export const LANE_LENGTH = 60;
export const LANE_WIDTH = 6;

export const FOG_COLOR = "#0E1820";
export const FOG_DENSITY = 0.018;

/** Hero view: elevated three-quarter view down the lane. */
export const HERO_CAMERA = {
  position: new Vector3(-6, 14, -16),
  target: new Vector3(24, 3, 2),
  fov: 45,
} as const;

/** Debug: `?cam=px,py,pz,tx,ty,tz` overrides the hero camera. */
function cameraFromUrl(): { position: Vector3; target: Vector3 } {
  const v = new URLSearchParams(location.search).get("cam")?.split(",").map(Number);
  if (v?.length === 6 && v.every(Number.isFinite)) {
    return { position: new Vector3(v[0], v[1], v[2]), target: new Vector3(v[3], v[4], v[5]) };
  }
  return HERO_CAMERA;
}

function HeroCamera() {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    const { position, target } = cameraFromUrl();
    camera.position.copy(position);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  }, [camera]);
  return null;
}

function Ground() {
  return (
    <mesh
      name="ground"
      rotation={[-Math.PI / 2, 0, 0]}
      position={[LANE_LENGTH / 2, 0, 0]}
      receiveShadow
    >
      <planeGeometry args={[LANE_LENGTH, LANE_WIDTH]} />
      <meshStandardMaterial color="#C9D3DC" roughness={0.95} />
    </mesh>
  );
}

/** Cold moonlight with soft shadows over the hero area only (2048 px map). */
function Moon() {
  const scene = useThree((st) => st.scene);
  const light = useMemo(() => {
    const l = new DirectionalLight("#9DB7E0", 0.35); // dim moon
    l.position.set(40, 30, -20);
    l.target.position.set(30, 0, 0);
    l.castShadow = true;
    l.shadow.mapSize.set(2048, 2048);
    Object.assign(l.shadow.camera, { left: -38, right: 38, top: 22, bottom: -22, near: 1, far: 120 });
    l.shadow.camera.updateProjectionMatrix();
    l.shadow.bias = -0.0005;
    l.shadow.normalBias = 0.02;
    return l;
  }, []);
  useEffect(() => {
    scene.add(light.target);
    return () => void scene.remove(light.target);
  }, [scene, light]);
  return <primitive object={light} />;
}

/** Houses, poles, transformer and wires, sharing one set of kit materials. */
function Built({ world }: { world: World }) {
  const mats = useMemo(() => createKitMaterials(STREET_SEED), []);
  useEffect(() => () => disposeKitMaterials(mats), [mats]);
  return (
    <>
      <Houses mats={mats} />
      <Infra mats={mats} />
      <Live world={world} />
    </>
  );
}

/** Placeholder ground under the house rows until kit/ground() exists (snowbanks, drain). */
function Lots() {
  return (
    <>
      {[-1, 1].map((s) => (
        <mesh key={s} name="lot" rotation={[-Math.PI / 2, 0, 0]} position={[LANE_LENGTH / 2, -0.01, s * 8]} receiveShadow>
          <planeGeometry args={[LANE_LENGTH + 20, 10]} />
          <meshStandardMaterial color="#B9C4CE" roughness={0.95} />
        </mesh>
      ))}
    </>
  );
}

/** Budget, per street (plan: < 150 draw calls; < 300k triangles for both twins). */
export const BUDGET = { calls: 150, triangles: 150_000 } as const;

/** Writes last frame's draw calls and triangles to <body data-*> for the shot script. */
function BudgetProbe() {
  const gl = useThree((s) => s.gl);
  // The composer renders several passes per frame, so count them all: reset once per frame.
  useEffect(() => {
    gl.info.autoReset = false;
    return () => void (gl.info.autoReset = true);
  }, [gl]);
  useFrame(() => {
    const { calls, triangles } = gl.info.render;
    document.body.dataset.drawCalls = String(calls);
    document.body.dataset.triangles = String(triangles);
    gl.info.reset();
  }, -1);
  return null;
}

/** Bloom on HDR emissives only (threshold 1: windows heating, lamps, sparks), vignette, ACES. */
function Post() {
  return (
    <EffectComposer multisampling={4}>
      <Bloom mipmapBlur luminanceThreshold={1} luminanceSmoothing={0.2} intensity={0.9} radius={0.7} />
      <Vignette offset={0.3} darkness={0.55} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}

/** Marks the page ready for the screenshot script once the first frames have drawn. */
function ReadyFlag() {
  useEffect(() => {
    let frames = 0;
    let id = 0;
    const tick = () => {
      frames += 1;
      if (frames >= 3) {
        document.body.dataset.streetReady = "true";
        return;
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);
  return null;
}

/**
 * The street is a pure function of the telemetry store: it reads its world's frame from
 * `useTelemetry` and nothing else (no fetches, no MQTT, no decisions).
 */
export function Street({ world = "baari" }: { world?: World }) {
  const frame = useWorldFrame(world);
  return (
    <Canvas
      data-world={world}
      data-sim-min={frame?.simMin ?? ""}
      shadows
      camera={{
        position: HERO_CAMERA.position.toArray(),
        fov: HERO_CAMERA.fov,
        near: 0.1,
        far: 400,
      }}
      gl={{ antialias: true, toneMapping: ACESFilmicToneMapping, outputColorSpace: SRGBColorSpace }}
      onCreated={({ scene, gl }) => {
        scene.fog = new FogExp2(FOG_COLOR, FOG_DENSITY);
        gl.setClearColor(FOG_COLOR);
      }}
    >
      <HeroCamera />
      <hemisphereLight args={["#1B2A3A", "#0D1218", 0.5]} />
      {/* Debug only: `?bright` adds fill light to inspect models. */}
      {new URLSearchParams(location.search).has("bright") && <ambientLight intensity={2.5} />}
      <Moon />
      <Ground />
      <Lots />
      <Built world={world} />
      <Snow />
      <Post />
      <BudgetProbe />
      <ReadyFlag />
    </Canvas>
  );
}
