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

/**
 * Today at a glance: a 5 AM to midnight bar with the open hours filled in
 * and, when `nowMin` is given, a marker at the current time. Decorative;
 * the hours are also written out next to it.
 */
export function DayTimeline({
  windows,
  known,
  nowMin,
  open,
}: {
  windows: HoursWindow[];
  known: boolean;
  nowMin: number | null;
  open: boolean;
}) {
  const segs = segments(windows, START, END);
  const now = nowMin !== null && nowMin >= START ? (nowMin - START) / (END - START) : null;
  return (
    <div aria-hidden className="select-none">
      <div className={cn("relative h-2.5 overflow-hidden rounded-full", known ? "bg-subtle" : "bg-subtle/60")}>
        {segs.map((s, i) => (
          <span
            key={i}
            className={cn("absolute inset-y-0 rounded-full", open ? "bg-open" : "bg-open/45")}
            style={{ left: `${s.left * 100}%`, width: `${s.width * 100}%` }}
          />
        ))}
        {!known && <span className="absolute inset-0 bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--line)_6px_8px)]" />}
      </div>
      <div className="relative mt-1 h-4 text-[11px] font-medium text-muted">
        {TICKS.map((t) => (
          <span
            key={t.label}
            className="absolute -translate-x-1/2"
            style={{ left: `${((t.min - START) / (END - START)) * 100}%` }}
          >
            {t.label}
          </span>
        ))}
        {now !== null && (
          <span
            className="absolute -top-[18px] h-[22px] w-0.5 -translate-x-1/2 rounded-full bg-ink"
            style={{ left: `${now * 100}%` }}
          />
        )}
      </div>
    </div>
  );
}
