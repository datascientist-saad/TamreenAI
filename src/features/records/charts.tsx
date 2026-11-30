"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartPoint, NamedSlice } from "./types";

const tooltipStyle = {
  borderRadius: 12,
  border: "1px solid var(--line)",
  background: "var(--card)",
  color: "var(--ink)",
  fontSize: 12,
};

export function RecordsAreaChart({
  points,
  color = "#8A1538",
  height = 220,
  unit,
}: {
  points: ChartPoint[];
  color?: string;
  height?: number;
  unit?: string;
}) {
  if (!points.length) {
    return <p className="text-sm text-muted">No data in this window.</p>;
  }
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: "var(--muted)" }} width={40} axisLine={false} tickLine={false} />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value) => [`${value}${unit ? ` ${unit}` : ""}`, ""]}
            labelFormatter={(label, payload) => {
              const full = payload?.[0]?.payload?.full;
              return full ? String(full) : String(label);
            }}
          />
          <Area type="monotone" dataKey="value" stroke={color} fill={color} fillOpacity={0.16} strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RecordsBarChart({
  points,
  color = "#8A1538",
  height = 220,
  unit,
}: {
  points: ChartPoint[];
  color?: string;
  height?: number;
  unit?: string;
}) {
  if (!points.length) {
    return <p className="text-sm text-muted">No data in this window.</p>;
  }
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 11, fill: "var(--muted)" }} width={40} axisLine={false} tickLine={false} />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value) => [`${value}${unit ? ` ${unit}` : ""}`, ""]}
          />
          <Bar dataKey="value" fill={color} radius={[8, 8, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RecordsDonutChart({
  slices,
  height = 220,
  centerLabel,
}: {
  slices: NamedSlice[];
  height?: number;
  centerLabel?: string;
}) {
  if (!slices.length) {
    return <p className="text-sm text-muted">No breakdown yet.</p>;
  }
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
      <div style={{ height }} className="relative">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="name"
              innerRadius="58%"
              outerRadius="82%"
              paddingAngle={2}
              stroke="none"
            >
              {slices.map((slice) => (
                <Cell key={slice.name} fill={slice.color} />
              ))}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} />
            <Legend verticalAlign="bottom" height={28} iconType="circle" />
          </PieChart>
        </ResponsiveContainer>
        {centerLabel ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-7">
            <div className="text-center">
              <p className="metric text-xl font-extrabold">{total}</p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">{centerLabel}</p>
            </div>
          </div>
        ) : null}
      </div>
      <ul className="grid gap-2 text-sm">
        {slices.map((slice) => (
          <li key={slice.name} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: slice.color }} />
              {slice.name}
            </span>
            <span className="metric font-bold">{slice.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HorizontalCompareBars({
  items,
}: {
  items: Array<{ label: string; value: number; display: string; color: string; width: number }>;
}) {
  if (!items.length) return <p className="text-sm text-muted">No marks to compare.</p>;
  return (
    <div className="grid gap-3">
      {items.map((item) => (
        <div key={item.label} className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm font-semibold capitalize">{item.label}</p>
            <p className="metric text-sm font-extrabold" style={{ color: item.color }}>{item.display}</p>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-line/70">
            <div className="h-full rounded-full transition-[width]" style={{ width: `${item.width}%`, background: item.color }} />
          </div>
        </div>
      ))}
    </div>
  );
}
