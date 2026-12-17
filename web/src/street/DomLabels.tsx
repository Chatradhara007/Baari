import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Vector3 } from "three";

export interface DomLabel {
  id: string;
  text: string;
  at: Vector3;
  className?: string;
}

/**
 * Labels as plain DOM nodes over the canvas, moved each frame. No draw calls, and no extra
 * React roots (drei <Html> races with React 19 StrictMode).
 */
export function DomLabels({ items, visible = true }: { items: DomLabel[]; visible?: boolean }) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const nodes = useMemo(
    () =>
      items.map((it) => {
        const el = document.createElement("div");
        el.className = `house-label ${it.className ?? ""}`;
        el.textContent = it.text;
        el.dataset.label = it.id;
        return el;
      }),
    [items],
  );
  useEffect(() => {
    const host = gl.domElement.parentElement;
    nodes.forEach((n) => host?.appendChild(n));
    return () => nodes.forEach((n) => n.remove());
  }, [gl, nodes]);
  const v = useMemo(() => new Vector3(), []);
  useFrame(({ size }) => {
    items.forEach((it, i) => {
      v.copy(it.at).project(camera);
      const el = nodes[i];
      el.style.display = !visible || v.z > 1 || v.z < -1 ? "none" : "block";
      el.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px)`;
    });
  });
  return null;
}
