/**
 * Shared materials for the kit: one per slot, reused by every house.
 * Textures are drawn on 512 px canvases from a seeded rand, so they are the same every load.
 * Maps are near-white; the per-vertex `color` gives each piece its tint.
 */
import { CanvasTexture, MeshBasicMaterial, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, type Material } from "three";
import { createRng, range, type Rand } from "../rng";
import type { Slot } from "./geo";

const PX = 512;

export const PLASTER_TINTS = ["#D8CBB0", "#A9B79A", "#C9A9A0", "#A7A9A6"] as const;
export const ROOF_COLORS = ["#4F6B4F", "#7A3B2E", "#3D5A7A", "#8A8F93", "#6E6A62"] as const;
export const BRICK_TINTS = ["#FFFFFF", "#E8DDD6", "#F2E2D2"] as const;
export const WOOD = { walnut: "#6B4A30", deodar: "#8A6A48", painted: "#4D5B4A" } as const;
/** Faded shutter paints seen in Srinagar lanes (green, blue, grey, rust). */
export const SHUTTER_COLORS = ["#5E7F6A", "#4F6E8C", "#8C9095", "#8A5A3E", "#B9B2A0"] as const;
export const AWNING_COLORS = ["#2F6FA8", "#5C7F5C", "#8A8F93", "#7A3B2E"] as const;

export const PAINT = {
  concrete: "#8E8D88",
  darkMetal: "#2E3236",
  snow: "#EEF3F8",
  rail: "#3A3F44",
  pole: "#B3AFA4",
  porcelain: "#D8D2C4",
  htPorcelain: "#7A4A35",
  tank: "#62756A",
  danger: "#C8302A",
  lampHead: "#2A2E33",
} as const;

function canvas(draw: (ctx: CanvasRenderingContext2D, rand: Rand) => void, seed: number): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = PX;
  const ctx = c.getContext("2d")!;
  draw(ctx, createRng(seed));
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Noise blotches plus vertical drip streaks, multiplied over the plaster tint. */
function drawGrime(ctx: CanvasRenderingContext2D, rand: Rand) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, PX, PX);
  for (let i = 0; i < 1400; i++) {
    const r = range(rand, 2, 26);
    ctx.fillStyle = `rgba(60,50,40,${range(rand, 0.01, 0.05)})`;
    ctx.beginPath();
    ctx.arc(rand() * PX, rand() * PX, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Drips: start near a "ledge" and fade downward. Canvas y grows down; v grows up, so drips hang.
  for (let i = 0; i < 70; i++) {
    const x = rand() * PX;
    const y0 = rand() * PX;
    const len = range(rand, 40, 220);
    const w = range(rand, 1.5, 7);
    const g = ctx.createLinearGradient(0, y0, 0, y0 + len);
    g.addColorStop(0, `rgba(45,38,30,${range(rand, 0.12, 0.3)})`);
    g.addColorStop(1, "rgba(45,38,30,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, y0, w, len);
  }
}

/** Running-bond brick, about 2 m per repeat (UV_SIZE.brick). */
function drawBrick(ctx: CanvasRenderingContext2D, rand: Rand) {
  const rows = 24;
  const rh = PX / rows;
  const bw = PX / 8;
  ctx.fillStyle = "#6f6a63"; // mortar
  ctx.fillRect(0, 0, PX, PX);
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? bw / 2 : 0;
    for (let c = -1; c < 9; c++) {
      const l = 55 + range(rand, -10, 10);
      ctx.fillStyle = `hsl(${range(rand, 8, 20)},${range(rand, 35, 55)}%,${l / 1.6}%)`;
      ctx.fillRect(c * bw + off + 1.5, r * rh + 1.5, bw - 3, rh - 3);
    }
  }
  for (let i = 0; i < 40; i++) {
    const x = rand() * PX;
    const g = ctx.createLinearGradient(0, 0, 0, PX);
    g.addColorStop(0, `rgba(20,16,12,${range(rand, 0.1, 0.25)})`);
    g.addColorStop(1, "rgba(20,16,12,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, range(rand, 3, 12), range(rand, 80, PX));
  }
}

/** Corrugated tin: ribs along v (down the slope) and some rust. */
function drawTin(ctx: CanvasRenderingContext2D, rand: Rand) {
  const period = 16;
  for (let x = 0; x < PX; x++) {
    const s = 0.78 + 0.22 * Math.cos((x / period) * Math.PI * 2);
    const v = Math.round(255 * s);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, 0, 1, PX);
  }
  // Rust runs down the ribs from the laps and nail lines.
  for (let i = 0; i < 90; i++) {
    const x = rand() * PX;
    const y0 = rand() * PX;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + range(rand, 60, 260));
    g.addColorStop(0, `rgba(120,58,24,${range(rand, 0.25, 0.55)})`);
    g.addColorStop(1, "rgba(120,58,24,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, y0, range(rand, 4, 22), 260);
  }
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = `rgba(110,55,25,${range(rand, 0.08, 0.35)})`;
    ctx.beginPath();
    ctx.ellipse(rand() * PX, rand() * PX, range(rand, 2, 14), range(rand, 4, 40), 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Wood grain lines. */
function drawWood(ctx: CanvasRenderingContext2D, rand: Rand) {
  ctx.fillStyle = "#f4f0ea";
  ctx.fillRect(0, 0, PX, PX);
  for (let i = 0; i < 260; i++) {
    const y = rand() * PX;
    ctx.strokeStyle = `rgba(60,40,25,${range(rand, 0.05, 0.22)})`;
    ctx.lineWidth = range(rand, 0.5, 2.5);
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= PX; x += 32) ctx.lineTo(x, y + Math.sin(x / 40 + i) * range(rand, 0.5, 4));
    ctx.stroke();
  }
}

/**
 * Snow caps share the paint slot. On near-white vertices only, a world-space value noise gives
 * the snow soft drifts, a faint blue in the hollows and a few glints, so caps stop reading as
 * flat white boxes. Other paint colours are untouched.
 */
function withSnowGrain(m: MeshStandardMaterial): MeshStandardMaterial {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSnowW;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvSnowW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vSnowW;
float snowHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float snowNoise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(snowHash(i), snowHash(i + vec3(1,0,0)), f.x), mix(snowHash(i + vec3(0,1,0)), snowHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(snowHash(i + vec3(0,0,1)), snowHash(i + vec3(1,0,1)), f.x), mix(snowHash(i + vec3(0,1,1)), snowHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
float snowMask = smoothstep(0.7, 0.8, min(min(vColor.r, vColor.g), vColor.b));
if (snowMask > 0.0) {
  float n = 0.55 * snowNoise(vSnowW * 0.6) + 0.3 * snowNoise(vSnowW * 2.1) + 0.15 * snowNoise(vSnowW * 7.0);
  vec3 drift = mix(vec3(0.80, 0.86, 0.95), vec3(1.0), smoothstep(0.25, 0.75, n));
  float glint = step(0.985, snowHash(floor(vSnowW * 40.0))) * 0.35;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * drift + glint, snowMask);
}`,
      );
  };
  m.customProgramCacheKey = () => "snow-grain";
  return m;
}

export type KitMaterials = Record<Slot, Material> & { glass: Material };

/** Creates the shared materials. Call once per street; dispose with disposeKitMaterials. */
export function createKitMaterials(seed: number): KitMaterials {
  const std = (o: ConstructorParameters<typeof MeshStandardMaterial>[0]) =>
    new MeshStandardMaterial({ vertexColors: true, ...o });
  return {
    plaster: std({ map: canvas(drawGrime, seed + 1), roughness: 0.95 }),
    brick: std({ map: canvas(drawBrick, seed + 2), roughness: 0.9 }),
    wood: std({ map: canvas(drawWood, seed + 3), roughness: 0.8 }),
    tin: std({ map: canvas(drawTin, seed + 4), roughness: 0.55, metalness: 0.45 }),
    paint: withSnowGrain(std({ roughness: 0.85 })),
    // Glass is the one live material: unlit, colour per instance (HDR values > 1 feed bloom).
    glass: new MeshBasicMaterial({ color: "#ffffff" }),
  };
}

export function disposeKitMaterials(m: KitMaterials) {
  for (const mat of Object.values(m)) {
    const map = (mat as MeshStandardMaterial).map;
    map?.dispose();
    mat.dispose();
  }
}
