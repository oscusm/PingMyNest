"use client";

import { useState } from "react";
import type { StatusDay } from "@/lib/api";
import { cn } from "@/lib/cn";
import { checksToDuration, dayLevel, formatDay, formatUptime, uptimeOver, type DayLevel } from "@/lib/status";
import { formatDuration } from "@/lib/format";

export const levelFill: Record<DayLevel, string> = {
  none: "bg-line-strong/70",
  ok: "bg-open",
  minor: "bg-low",
  major: "bg-full",
};

const levelLabel: Record<DayLevel, string> = {
  none: "No data",
  ok: "No downtime",
  minor: "Minor disruption",
  major: "Outage",
};

/**
 * One bar per day, oldest left. Phones show the last 30 days, small screens
 * 60, wider ones all 90 (each range has its own uptime figure underneath).
 */
export function UptimeBars({ days, intervalS, label }: { days: StatusDay[]; intervalS: number; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const n = days.length;
  const day = hover === null ? null : days[hover];

  // tooltip x as a share of the visible strip, which depends on the breakpoint;
  // anchoring to the bar element itself keeps it right at every width
  const [anchor, setAnchor] = useState<{ left: number; width: number } | null>(null);

  return (
    <div className="relative">
      <div
        className="flex h-9 items-stretch gap-[2px]"
        role="img"
        aria-label={`${label}: ${formatUptime(uptimeOver(days, n))} uptime over the last ${n} days`}
        onMouseLeave={() => setHover(null)}
      >
        {days.map((d, i) => {
          const fromEnd = n - i;
          return (
            <div
              key={d.date}
              onMouseEnter={(e) => {
                const bar = e.currentTarget;
                const strip = bar.parentElement!.getBoundingClientRect();
                const r = bar.getBoundingClientRect();
                setAnchor({ left: r.left - strip.left + r.width / 2, width: strip.width });
                setHover(i);
              }}
              className={cn(
                "flex-1 rounded-[2px] transition-opacity",
                levelFill[dayLevel(d)],
                hover !== null && hover !== i && "opacity-60",
                fromEnd > 60 ? "hidden md:block" : fromEnd > 30 ? "hidden sm:block" : "block",
              )}
            />
          );
        })}
      </div>

      {day && anchor && (
        <div
          className="pointer-events-none absolute top-11 z-20 w-60 rounded-md border border-line bg-surface p-3 text-sm shadow-float"
          style={{
            left: Math.min(Math.max(anchor.left - 120, 0), anchor.width - 240),
          }}
        >
          <p className="font-semibold text-ink">{formatDay(day.date)}</p>
          <p className="mt-1 flex items-center gap-2 text-ink-2">
            <span className={cn("h-2.5 w-2.5 rounded-full", levelFill[dayLevel(day)])} aria-hidden />
            {levelLabel[dayLevel(day)]}
          </p>
          {day.uptime !== null && (
            <dl className="mt-2 space-y-1 text-xs text-muted">
              <div className="flex justify-between">
                <dt>Uptime</dt>
                <dd className="font-mono text-ink">{formatUptime(day.uptime)}</dd>
              </div>
              {day.down > 0 && (
                <div className="flex justify-between">
                  <dt>Down</dt>
                  <dd className="font-mono text-ink">{checksToDuration(day.down, intervalS)}</dd>
                </div>
              )}
              {day.degraded > 0 && (
                <div className="flex justify-between">
                  <dt>Degraded</dt>
                  <dd className="font-mono text-ink">{checksToDuration(day.degraded, intervalS)}</dd>
                </div>
              )}
              {day.avg_ms !== null && (
                <div className="flex justify-between">
                  <dt>Avg response</dt>
                  <dd className="font-mono text-ink">{formatDuration(day.avg_ms)}</dd>
                </div>
              )}
            </dl>
          )}
        </div>
      )}

      <div className="mt-2 flex items-center gap-3 text-xs text-muted">
        <span className="sm:hidden">30 days ago</span>
        <span className="hidden sm:inline md:hidden">60 days ago</span>
        <span className="hidden md:inline">{n} days ago</span>
        <span className="h-px flex-1 bg-line" aria-hidden />
        <span className="font-medium text-ink-2">
          <span className="sm:hidden">{formatUptime(uptimeOver(days, 30))}</span>
          <span className="hidden sm:inline md:hidden">{formatUptime(uptimeOver(days, 60))}</span>
          <span className="hidden md:inline">{formatUptime(uptimeOver(days, n))}</span> uptime
        </span>
        <span className="h-px flex-1 bg-line" aria-hidden />
        <span>Today</span>
      </div>
    </div>
  );
}
