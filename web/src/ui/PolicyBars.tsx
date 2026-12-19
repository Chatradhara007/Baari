/** One metric, one horizontal bar per policy, named on the axis and labelled with its value. */
import { Bar, BarChart, Cell, Tooltip, XAxis, YAxis } from "recharts";
import type { World } from "../data/telemetry";
import { muted, panel, POLICY_COLOR } from "./panel";
import { C } from "./theme";

export interface PolicyValue {
  world: World;
  value: number;
  /** Optional 5th-95th percentile range, shown in the tooltip. */
  range?: [number | null, number | null];
}

export const fmt = (v: number | null, digits: number) => (v === null || !Number.isFinite(v) ? "—" : v.toFixed(digits));

export function PolicyBars({ label, unit, digits, data, width = 284 }: { label: string; unit: string; digits: number; data: PolicyValue[]; width?: number }) {
  const max = Math.max(...data.map((d) => d.value));
  return (
    <figure style={{ margin: 0 }}>
      <figcaption style={{ ...muted, marginBottom: 2 }}>
        {label}
        {unit && ` (${unit})`}
      </figcaption>
      <BarChart width={width} height={96} data={data} layout="vertical" margin={{ top: 0, right: 0, bottom: 0, left: 0 }} barCategoryGap={2}>
        <XAxis type="number" hide domain={[0, max > 0 ? max : 1]} />
        <YAxis type="category" dataKey="world" width={92} tickLine={false} axisLine={false} tick={{ fill: C.body, fontSize: 11 }} />
        {/* Values on a right-hand axis, so a zero (no bar) still shows its number. */}
        <YAxis
          yAxisId="values"
          orientation="right"
          type="category"
          dataKey="world"
          width={52}
          tickLine={false}
          axisLine={false}
          tick={{ fill: C.body, fontSize: 11 }}
          tickFormatter={(w: string) => fmt(data.find((d) => d.world === w)?.value ?? null, digits)}
        />
        <Tooltip
          cursor={{ fill: "rgba(27,36,51,0.072)" }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as PolicyValue;
            return (
              <div style={{ ...panel, padding: "4px 6px" }}>
                {d.world}: {fmt(d.value, digits)}
                {unit && ` ${unit}`}
                {d.range && ` · p05–p95 ${fmt(d.range[0], digits)}–${fmt(d.range[1], digits)}`}
              </div>
            );
          }}
        />
        <Bar dataKey="value" barSize={12} radius={[0, 4, 4, 0]} isAnimationActive={false}>
          {data.map((d) => (
            <Cell key={d.world} fill={POLICY_COLOR[d.world]} />
          ))}
        </Bar>
      </BarChart>
    </figure>
  );
}
