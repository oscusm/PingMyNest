"use client";

import { useId, useState } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import type { BoardPlace } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatSpan, minutesUntil, shortDate } from "@/lib/hours";
import { DayTimeline } from "./DayTimeline";

type Tone = "open" | "soon" | "closed" | "unknown";

const toneStyle: Record<Tone, { text: string; dot: string }> = {
  open: { text: "text-open", dot: "bg-open" },
  soon: { text: "text-low", dot: "bg-low" },
  closed: { text: "text-full", dot: "bg-full" },
  unknown: { text: "text-muted", dot: "bg-muted" },
};

/** "Open now", "Closing in 25 min", "Closed", plus when that changes. */
function headline(p: BoardPlace, now: number): { tone: Tone; title: string; detail: string } {
  const { status } = p;
  if (!status.known && !status.open) return { tone: "unknown", title: "No hours posted", detail: "" };
  const lower = status.label.charAt(0).toLowerCase() + status.label.slice(1); // "closes 6 PM"
  if (status.open) {
    if (status.closing_soon && status.change_at) {
      return { tone: "soon", title: `Closing in ${formatSpan(minutesUntil(status.change_at, now))}`, detail: lower };
    }
    return { tone: "open", title: "Open now", detail: lower };
  }
  if (status.change_at && minutesUntil(status.change_at, now) <= 60) {
    return { tone: "closed", title: `Opens in ${formatSpan(minutesUntil(status.change_at, now))}`, detail: "" };
  }
  return { tone: "closed", title: p.today.closed ? "Closed today" : "Closed", detail: status.label === "Closed" ? "" : lower };
}

export function PlaceRow({ place: p, now, nowMin }: { place: BoardPlace; now: number; nowMin: number }) {
  const [open, setOpen] = useState(false);
  const weekId = useId();
  const h = headline(p, now);
  const style = toneStyle[h.tone];

  return (
    <li className={cn("card relative overflow-hidden", p.today.unusual && "before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-low")}>
      <button
        type="button"
        className="block w-full px-4 pb-3 pt-4 text-left sm:px-5"
        aria-expanded={open}
        aria-controls={weekId}
        onClick={() => setOpen((v) => !v)}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[17px] font-semibold text-ink">{p.name}</p>
            <p className={cn("mt-0.5 flex items-center gap-1.5 text-sm font-semibold", style.text)}>
              <span className={cn("h-2 w-2 shrink-0 rounded-full", style.dot, h.tone === "open" && "live-dot")} aria-hidden />
              {h.title}
              {h.detail ? <span className="font-normal text-ink-2">· {h.detail}</span> : null}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className={cn("text-sm font-semibold tabular-nums", p.today.closed ? "text-full" : "text-ink")}>{p.today.summary}</p>
            <ChevronDown className={cn("ml-auto mt-1 h-4 w-4 text-muted transition-transform", open && "rotate-180")} aria-hidden />
          </div>
        </div>

        {p.today.unusual && (
          <p className="mt-2 text-[13px] text-low">
            <span className="font-semibold">{p.today.note || "Unusual hours"}</span>
            {p.today.usual_summary !== "No hours posted" ? ` · usually ${p.today.usual_summary}` : ""}
          </p>
        )}

        <div className="mt-3">
          <DayTimeline windows={p.today.windows} known={p.today.known} nowMin={nowMin} open={p.status.open} />
        </div>
      </button>

      {open && (
        <div id={weekId} className="border-t border-line bg-bg/60 px-4 py-3 sm:px-5">
          <ol className="space-y-1.5 text-sm">
            {p.week.map((d, i) => (
              <li key={d.date} className={cn("flex items-baseline justify-between gap-3", i === 0 && "font-semibold")}>
                <span className="text-ink-2">
                  {i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.weekday.slice(0, 3)}{" "}
                  <span className="font-normal text-muted">{shortDate(d.date)}</span>
                </span>
                <span className={cn("text-right tabular-nums", d.closed ? "text-full" : d.known ? "text-ink" : "text-muted")}>
                  {d.summary}
                  {d.unusual && d.note ? <span className="block text-xs font-normal text-low">{d.note}</span> : null}
                </span>
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>{p.location}</span>
            {p.source_url ? (
              <a href={p.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-ink">
                Official hours <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            ) : null}
          </div>
        </div>
      )}
    </li>
  );
}
