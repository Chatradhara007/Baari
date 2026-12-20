import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { ACESFilmicToneMapping, DirectionalLight, FogExp2, SRGBColorSpace, ShaderChunk } from "three";
import { useWorldFrame } from "../data/store";
import { CameraRig, FOG_DENSITY, POSES } from "./CameraRig";
import { Capture } from "./Capture";
import { Houses } from "./Houses";
import { Picker } from "./Picker";
import { RealPins } from "./RealPins";
import { Infra } from "./Infra";
import { Live } from "./Live";
import { Smoke } from "./Smoke";
import { Snow } from "./Snow";
import { Surroundings } from "./Surroundings";
import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { createKitMaterials, disposeKitMaterials } from "./kit/materials";
import { STREET_SEED } from "./rng";
import type { World } from "../data/telemetry";

/** Units are metres. Lane runs along X from 0 to 60, Z is across the lane, Y is up (docs plan). */
export const LANE_LENGTH = 60;
export const LANE_WIDTH = 6;

/** Snowy dusk haze: light enough to sit on the paper pages, dark enough for lit windows to read. */
export const FOG_COLOR = "#9AA7B5";
export { FOG_DENSITY };

/**
 * Street-centred fog: instead of thickening with distance from the camera, the fog thickens with
 * distance outside the street (the lane, its houses and the transformer, x -4..64, z +-12), plus a
 * little camera distance for depth. The street stays clear from every view, Walk included, and the
 * neighbourhood fades to soft silhouettes. World position comes from the view-space position
 * (world = camera + R^T * view), so every material with fog gets it, the snow and smoke shaders too.
 */
ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vec3 fogWorld = cameraPosition + transpose(mat3(viewMatrix)) * mvPosition.xyz;
  vec2 fogOutside = max(abs(fogWorld.xz - vec2(30.0, 0.0)) - vec2(34.0, 12.0), 0.0);
  vFogDepth = length(fogOutside) + 0.08 * -mvPosition.z;
#endif
`;

/** Hero view: elevated three-quarter view down the lane (see CameraRig for all presets). */
export const HERO_CAMERA = { position: POSES.hero.position, target: POSES.hero.target, fov: POSES.hero.fov ?? 45 } as const;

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
    const l = new DirectionalLight("#DCE4EE", 0.9); // low dusk light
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
      <Smoke world={world} />
      <RealPins world={world} />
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
      <Vignette offset={0.35} darkness={0.25} />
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
      data-sim-min={frame?.t ?? ""}
      shadows
      camera={{
        position: HERO_CAMERA.position.toArray(),
        fov: HERO_CAMERA.fov,
        near: 0.1,
        far: 2000,
      }}
      gl={{ antialias: true, toneMapping: ACESFilmicToneMapping, outputColorSpace: SRGBColorSpace }}
      onCreated={({ scene, gl }) => {
        scene.fog = new FogExp2(FOG_COLOR, FOG_DENSITY);
        gl.setClearColor(FOG_COLOR);
      }}
    >
      <CameraRig />
      <hemisphereLight args={["#C3D0DE", "#6B655C", 1.15]} />
      {/* Debug only: `?bright` adds fill light to inspect models. */}
      {new URLSearchParams(location.search).has("bright") && <ambientLight intensity={2.5} />}
      <Moon />
      <Ground />
      <Lots />
      <Surroundings seed={STREET_SEED} />
      <Built world={world} />
      <Snow />
      <Post />
      <Picker />
      <Capture world={world} />
      <BudgetProbe />
      <ReadyFlag />
    </Canvas>
  );
}
