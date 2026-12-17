/**
 * Capture PNG: on request, reads the canvas right after the composer has drawn this frame
 * (useFrame priority after the composer's), stamps it "SIMULATED · run · world · t", and
 * downloads it. The stamp keeps the simulated label on images that leave the app.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import { useTelemetry } from "../data/store";
import type { World } from "../data/telemetry";
import { useUi } from "../ui/uiStore";

export function Capture({ world }: { world: World }) {
  const gl = useThree((s) => s.gl);
  const done = useRef(useUi.getState().captureSeq);
  useFrame(() => {
    const seq = useUi.getState().captureSeq;
    if (seq === done.current) return;
    done.current = seq;
    const src = gl.domElement;
    const out = document.createElement("canvas");
    out.width = src.width;
    out.height = src.height;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(src, 0, 0);
    const { recording, t } = useTelemetry.getState();
    const label = `${recording?.source === "real" ? "REAL" : "SIMULATED"} · ${recording?.runId ?? "no run"} · ${world} · t ${t.toFixed(1)} min`;
    const px = Math.round(13 * (src.width / src.clientWidth || 1));
    ctx.font = `600 ${px}px ui-monospace, Menlo, monospace`;
    const w = ctx.measureText(label).width;
    ctx.fillStyle = "rgba(8,14,20,0.75)";
    ctx.fillRect(out.width - w - px * 2, out.height - px * 2.4, w + px * 1.4, px * 1.8);
    ctx.fillStyle = "#E6EDF3";
    ctx.fillText(label, out.width - w - px * 1.3, out.height - px * 1.05);
    const url = out.toDataURL("image/png");
    document.body.dataset.capture = String(url.length);
    const a = document.createElement("a");
    a.href = url;
    a.download = `baari-${world}-t${t.toFixed(1)}-${useUi.getState().view}.png`;
    a.click();
  }, 10);
  return null;
}
