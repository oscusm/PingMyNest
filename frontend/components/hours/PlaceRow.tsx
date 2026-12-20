"use client";

import { useId, useState } from "react";
import { ChevronDown, Dumbbell, ExternalLink, Utensils } from "lucide-react";
import type { BoardPlace } from "@/lib/api";
import { cn } from "@/lib/cn";
import { dateRange, formatSpan, minutesUntil, shortDate, weekRuns, type Run } from "@/lib/hours";
import { DayTimeline } from "./DayTimeline";

type Tone = "open" | "soon" | "closed" | "unknown";

const toneStyle: Record<Tone, { text: string }> = {
  open: { text: "text-open" },
  soon: { text: "text-ink" },
  closed: { text: "text-ink" },
  unknown: { text: "text-muted" },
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

/** Bar colors: the place itself, then each place inside it. */
// neutral steps: the bars tell places apart, not states
const TRACK_COLORS = ["bg-ink/70", "bg-ink/25", "bg-ink/45"];

/** Short name for a bar or week column: "Climbing Wall" in "Payne Center" stays as is, the building is "Building". */
function shortName(p: BoardPlace, isParent: boolean): string {
  return isParent ? "Building" : p.name;
}

function StatusLine({ p, now, className }: { p: BoardPlace; now: number; className?: string }) {
  const h = headline(p, now);
  return (
    <p className={cn("text-sm font-semibold", toneStyle[h.tone].text, className)}>
      {h.title}
      {h.detail ? <span className="font-normal text-ink-2"> · {h.detail}</span> : null}
    </p>
  );
}

function UnusualNote({ p }: { p: BoardPlace }) {
  if (!p.today.unusual) return null;
  return (
    <p className="mt-0.5 text-[13px] text-muted">
      <span className="font-medium text-ink-2">{p.today.note || "Unusual hours"}</span>
      {p.today.usual_summary !== "No hours posted" ? ` · usually ${p.today.usual_summary}` : ""}
    </p>
  );
}

function dayName(i: number, weekday: string) {
  return i === 0 ? "Today" : i === 1 ? "Tomorrow" : weekday.slice(0, 3);
}

function runLabel(p: BoardPlace, run: Run, withDates: boolean) {
  const first = p.week[run.from];
  if (run.from === run.to) {
    return (
      <>
        {dayName(run.from, first.weekday)}
        {withDates ? <span className="font-normal text-muted"> {shortDate(first.date)}</span> : null}
      </>
    );
  }
  const last = p.week[run.to];
  return (
    <>
      {first.weekday.slice(0, 3)} – {last.weekday.slice(0, 3)}
      {withDates ? <span className="font-normal text-muted"> {dateRange(first.date, last.date)}</span> : null}
    </>
  );
}

/**
 * One card per place. Places inside it (`inside`, e.g. the Climbing Wall in
 * the Payne Center) share the card: each gets its own status line, its own
 * colored bar on the day timeline, and its own column in the week.
 */
export function PlaceRow({
  place: p,
  inside = [],
  now,
  nowMin,
}: {
  place: BoardPlace;
  inside?: BoardPlace[];
  now: number;
  nowMin: number;
}) {
  const [open, setOpen] = useState(false);
  const weekId = useId();
  const all = [p, ...inside];
  const combined = inside.length > 0;
  const runs = weekRuns(all);
  const tracks = all.map((x, i) => ({
    windows: x.today.windows,
    known: x.today.known,
    open: x.status.open,
    color: TRACK_COLORS[i % TRACK_COLORS.length],
    label: combined ? (i === 0 ? "Building" : x.name.replace(/^Climbing /, "")) : undefined,
  }));

  return (
    <li className="card overflow-hidden">
      <button
        type="button"
        className="block w-full px-4 pb-3 pt-4 text-left sm:px-5"
        aria-expanded={open}
        aria-controls={weekId}
        onClick={() => setOpen((v) => !v)}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-subtle text-ink-2" aria-hidden>
              {p.category === "rec" ? <Dumbbell className="h-[18px] w-[18px]" strokeWidth={1.75} /> : <Utensils className="h-[18px] w-[18px]" strokeWidth={1.75} />}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[17px] font-semibold leading-9 text-ink">{p.name}</p>
              {p.category === "dining" ? <p className="-mt-1.5 truncate text-[13px] text-muted">{p.location}</p> : null}
            </div>
          </div>
          <ChevronDown className={cn("mt-2.5 h-4 w-4 shrink-0 text-muted transition-transform", open && "rotate-180")} aria-hidden />
        </div>

        <div className={cn("mt-1", combined && "mt-2 space-y-2.5")}>
          {all.map((x, i) => (
            <div key={x.id} className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                {combined && (
                  <p className="text-[11px] font-semibold text-muted">{shortName(x, i === 0)}</p>
                )}
                <StatusLine p={x} now={now} />
                <UnusualNote p={x} />
              </div>
              <p
                className={cn(
                  "shrink-0 text-right text-sm font-semibold tabular-nums",
                  combined && "pt-4",
                  "text-ink",
                )}
              >
                {x.today.summary}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-3">
          <DayTimeline tracks={tracks} nowMin={nowMin} />
        </div>
      </button>

      {open && (
        <div id={weekId} className="border-t border-line bg-bg/60 px-4 py-3 sm:px-5">
          <table className="w-full text-sm">
            {combined && (
              <thead>
                <tr className="text-left text-[11px] font-semibold text-muted">
                  <th className="pb-1.5 font-semibold" scope="col">
                    <span className="sr-only">Day</span>
                  </th>
                  {all.map((x, i) => (
                    <th key={x.id} scope="col" className="pb-1.5 text-right font-semibold">
                      {shortName(x, i === 0)}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {runs.map((run, ri) => (
                <tr key={run.from} className={cn("align-baseline", run.from === 0 && "font-semibold")}>
                  <th scope="row" className="whitespace-nowrap py-0.5 pr-2 text-left font-[inherit] text-ink-2">
                    {runLabel(p, run, !combined)}
                  </th>
                  {all.map((x) => {
                    const xd = x.week[run.from];
                    if (!xd) return <td key={x.id} />;
                    // a reason is said once, where it starts, not on every row
                    const prev = ri > 0 ? x.week[runs[ri - 1].from] : undefined;
                    const note = xd.unusual && xd.note && xd.note !== (prev?.unusual ? prev.note : "") ? xd.note : "";
                    return (
                      <td
                        key={x.id}
                        className={cn(
                          "py-0.5 pl-2 text-right tabular-nums",
                          xd.known ? "text-ink" : "text-muted",
                        )}
                      >
                        <span className="whitespace-nowrap">{xd.summary}</span>
                        {note ? <span className="block text-xs font-normal text-muted">{note}</span> : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>{combined ? p.name : p.location}</span>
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
