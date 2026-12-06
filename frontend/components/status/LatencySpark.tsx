"use client";

import { useId, useState } from "react";
import { formatDuration } from "@/lib/format";

type Point = { hour: string; avg_ms: number };

const W = 280;
const H = 64;
const PAD = 4;

/**
 * Hourly average response time over the last 24 hours, as a small area
 * chart with a hover crosshair. One series, so the card title names it.
 */
export function LatencySpark({ points, label }: { points: Point[]; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const gradient = useId();

  if (points.length < 2) {
    return <p className="flex h-16 items-center text-xs text-muted">Not enough data yet.</p>;
  }

  const max = Math.max(...points.map((p) => p.avg_ms)) * 1.15;
  const x = (i: number) => PAD + (i / (points.length - 1)) * (W - PAD * 2);
  const y = (v: number) => H - PAD - (v / max) * (H - PAD * 2);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.avg_ms).toFixed(1)}`).join("");
  const area = `${line}L${x(points.length - 1)},${H - PAD}L${x(0)},${H - PAD}Z`;
  const p = hover === null ? null : points[hover];

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-16 w-full overflow-visible"
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label} response time, last 24 hours`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const i = Math.round(((e.clientX - r.left) / r.width) * (points.length - 1));
          setHover(Math.min(points.length - 1, Math.max(0, i)));
        }}
      >
        <defs>
          <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--ink)" stopOpacity="0.14" />
            <stop offset="100%" stopColor="var(--ink)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} stroke="var(--line)" vectorEffect="non-scaling-stroke" />
        <path d={area} fill={`url(#${gradient})`} />
        <path d={line} fill="none" stroke="var(--ink-2)" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {p && hover !== null && (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={PAD}
            y2={H - PAD}
            stroke="var(--muted)"
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {p && hover !== null && (
        <>
          <span
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ink"
            style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(p.avg_ms) / H) * 100}%` }}
            aria-hidden
          />
          <div
            className="pointer-events-none absolute -top-9 z-10 -translate-x-1/2 whitespace-nowrap rounded border border-line bg-surface px-2 py-1 text-xs shadow-float"
            style={{ left: `${Math.min(85, Math.max(15, (x(hover) / W) * 100))}%` }}
          >
            <span className="font-mono font-semibold text-ink">{formatDuration(p.avg_ms)}</span>
            <span className="ml-1.5 text-muted">
              {new Date(p.hour).toLocaleTimeString("en-US", { hour: "numeric", timeZone: "America/Chicago" })}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
