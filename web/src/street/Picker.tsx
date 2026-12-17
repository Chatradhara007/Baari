/**
 * Hover and click on scene objects: houses (and their windows) and the transformer. Writes
 * the target to the UI store; cards are DOM overlays (src/ui). Raycasts at most once per
 * frame, and only after the pointer moved. A thin box outlines the hovered object.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Box3, Box3Helper, Color, InstancedMesh, Raycaster, Vector2, Vector3, type Object3D } from "three";
import { useStreetRefs } from "./refs";
import { useUi, type Hover } from "../ui/uiStore";

const CLICK_PX = 5;

function ancestor(o: Object3D | null, test: (o: Object3D) => boolean): Object3D | null {
  for (let p = o; p; p = p.parent) if (test(p)) return p;
  return null;
}

export function Picker() {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const ray = useMemo(() => new Raycaster(), []);
  const ndc = useMemo(() => new Vector2(), []);
  const st = useRef({ dirty: false, inside: false, x: 0, y: 0, down: null as null | { x: number; y: number }, dragging: false });
  const outline = useMemo(() => {
    const h = new Box3Helper(new Box3(), new Color("#E6EDF3"));
    h.name = "hover-outline";
    // Drawn over everything, so the whole box reads even when the house is half hidden.
    Object.assign(h.material, { depthTest: false, transparent: true, opacity: 0.7 });
    h.renderOrder = 10;
    h.visible = false;
    return h;
  }, []);

  // Test hook (dev only): world point -> client pixel, for scripts/ui-check.mjs.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { __streetProject?: (x: number, y: number, z: number) => [number, number] };
    w.__streetProject = (x, y, z) => {
      const v = new Vector3(x, y, z).project(camera);
      const r = gl.domElement.getBoundingClientRect();
      return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
    };
    return () => void delete w.__streetProject;
  }, [camera, gl]);

  useEffect(() => {
    scene.add(outline);
    const el = gl.domElement;
    const s = st.current;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      Object.assign(s, { dirty: true, inside: true, x: e.clientX - r.left, y: e.clientY - r.top });
      if (s.down && Math.hypot(e.clientX - s.down.x, e.clientY - s.down.y) > CLICK_PX) s.dragging = true;
    };
    const leave = () => {
      s.inside = false;
      s.dirty = true;
    };
    const down = (e: PointerEvent) => {
      s.down = { x: e.clientX, y: e.clientY };
      s.dragging = false;
    };
    const up = () => {
      const wasClick = s.down && !s.dragging;
      s.down = null;
      s.dragging = false;
      if (!wasClick) return;
      const h = useUi.getState().hover;
      useUi.getState().setTxOpen(h?.kind === "tx" ? true : useUi.getState().txOpen);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    return () => {
      scene.remove(outline);
      outline.dispose();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerup", up);
    };
  }, [gl, scene, outline]);

  useFrame(({ size }) => {
    const s = st.current;
    if (!s.dirty) return;
    s.dirty = false;
    const { houses, tx, panes } = useStreetRefs.getState();
    let hover: Hover | null = null;
    let target: Object3D | null = null;
    if (s.inside && !s.dragging && houses && tx) {
      ndc.set((s.x / size.width) * 2 - 1, -(s.y / size.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects([houses, tx], true)[0];
      const rect = gl.domElement.getBoundingClientRect();
      const x = s.x + rect.left;
      const y = s.y + rect.top;
      if (hit) {
        const txHit = ancestor(hit.object, (o) => o.userData.kind === "transformer");
        if (txHit) {
          hover = { kind: "tx", x, y };
          target = txHit;
        } else if (hit.object instanceof InstancedMesh && hit.instanceId !== undefined) {
          const pane = panes.find((p) => p.instance === hit.instanceId);
          if (pane) {
            hover = { kind: "house", house: pane.house, home: pane.home >= 0 ? pane.home : null, x, y };
            target = houses.getObjectByName(pane.house) ?? null;
          }
        } else {
          target = ancestor(hit.object, (o) => typeof o.userData.id === "string" && o.parent === houses);
          if (target) hover = { kind: "house", house: target.userData.id as string, home: null, x, y };
        }
      }
    }
    useUi.getState().setHover(hover);
    gl.domElement.style.cursor = hover?.kind === "tx" ? "pointer" : "";
    outline.visible = !!target;
    if (target) outline.box.setFromObject(target);
  });
  return null;
}
