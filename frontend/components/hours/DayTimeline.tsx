import { cn } from "@/lib/cn";
import { segments } from "@/lib/hours";
import type { HoursWindow } from "@/lib/api";

const START = 5 * 60;
const END = 24 * 60;
const TICKS = [
  { min: 6 * 60, label: "6a" },
  { min: 12 * 60, label: "12p" },
  { min: 18 * 60, label: "6p" },
];

export type Track = {
  windows: HoursWindow[];
  known: boolean;
  open: boolean;
  /** fill color class for the open hours, e.g. "bg-open" */
  color: string;
  /** short name shown before the bar when there are several tracks */
  label?: string;
};

/**
 * Today at a glance: 5 AM to midnight bars, one per track, with the open
 * hours filled in and a marker at the current time. Decorative; the hours
 * are also written out beside it.
 */
export function DayTimeline({ tracks, nowMin }: { tracks: Track[]; nowMin: number | null }) {
  const labelled = tracks.length > 1;
  const now = nowMin !== null && nowMin >= START ? (nowMin - START) / (END - START) : null;
  const pct = (min: number) => `${((min - START) / (END - START)) * 100}%`;

  return (
    <div aria-hidden className="flex select-none gap-2">
      {labelled && (
        <div className="flex shrink-0 flex-col gap-1.5 pt-px text-[11px] font-semibold leading-[10px] text-muted">
          {tracks.map((t, i) => (
            <span key={i}>{t.label}</span>
          ))}
        </div>
      )}
      <div className="relative min-w-0 flex-1">
        <div className="relative flex flex-col gap-1.5">
          {tracks.map((t, i) => (
            <div key={i} className={cn("relative h-2.5 overflow-hidden rounded-full", t.known ? "bg-subtle" : "bg-subtle/60")}>
              {segments(t.windows, START, END).map((s, j) => (
                <span
                  key={j}
                  className={cn("absolute inset-y-0 rounded-full", t.color, !t.open && "opacity-45")}
                  style={{ left: `${s.left * 100}%`, width: `${s.width * 100}%` }}
                />
              ))}
              {!t.known && <span className="absolute inset-0 bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--line)_6px_8px)]" />}
            </div>
          ))}
          {now !== null && (
            <span className="absolute -bottom-1 -top-1 w-0.5 -translate-x-1/2 rounded-full bg-ink" style={{ left: `${now * 100}%` }} />
          )}
        </div>
        <div className="relative mt-1.5 h-4 text-[11px] font-medium text-muted">
          {TICKS.map((t) => (
            <span key={t.label} className="absolute -translate-x-1/2" style={{ left: pct(t.min) }}>
              {t.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
