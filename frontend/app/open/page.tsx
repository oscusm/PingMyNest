"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, Dumbbell, ExternalLink, RefreshCw, Utensils } from "lucide-react";
import { Navbar } from "@/components/landing/Navbar";
import { Footer } from "@/components/landing/Footer";
import { HoursAlerts } from "@/components/hours/HoursAlerts";
import { api, type BoardPlace, type HoursBoard, type PlaceCategory } from "@/lib/api";
import { useNow } from "@/hooks/usePulse";
import { cn } from "@/lib/cn";
import { timeAgo } from "@/lib/format";

const REFRESH_MS = 60_000;

const groups: { category: PlaceCategory; title: string; Icon: typeof Dumbbell }[] = [
  { category: "rec", title: "Campus Rec", Icon: Dumbbell },
  { category: "dining", title: "Dining", Icon: Utensils },
];

/** /hours, refetched every minute while the tab is visible. */
function useBoard() {
  const [data, setData] = useState<HoursBoard | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const load = async () => {
      if (document.visibilityState === "visible") {
        try {
          const next = await api.hours(controller.signal);
          if (!cancelled) {
            setData(next);
            setFailed(false);
          }
        } catch (err) {
          if (!cancelled && !(err instanceof DOMException && err.name === "AbortError")) setFailed(true);
        }
      }
      if (!cancelled) timer = setTimeout(load, REFRESH_MS);
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, []);

  return { data, failed };
}

export default function OpenPage() {
  const { data, failed } = useBoard();
  const now = useNow(10_000);
  const unusual = data?.places.filter((p) => p.today.unusual) ?? [];
  const anyHours = data?.places.some((p) => p.week.some((d) => d.known)) ?? false;

  return (
    <>
      <Navbar />
      <main className="flex-1">
        <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6 sm:py-20">
          <p className="eyebrow">Campus hours</p>
          <h1 className="mt-4 text-5xl font-bold text-ink sm:text-6xl">What&apos;s open right now</h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-muted">
            The Payne Center and campus dining, with breaks, holidays and game days included. Hours follow the
            schedules Campus Recreation and Eagle Dining post, in Central time.
          </p>

          {!data && !failed && <Skeleton />}
          {!data && failed && (
            <p className="mt-10 rounded-lg border border-full/30 bg-full-soft p-5 text-ink" role="alert">
              We can&apos;t load the hours right now. Try again in a minute.
            </p>
          )}

          {data && (
            <>
              <p className="mt-8 flex items-center gap-1.5 text-sm text-muted" aria-live="polite">
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                {failed ? "Couldn't refresh; showing hours from" : "Updated"} {timeAgo(data.generated_at, now)}
              </p>

              {unusual.length > 0 && (
                <div className="mt-6 rounded-lg border border-low/30 bg-low-soft p-5">
                  <p className="flex items-center gap-2 font-bold text-ink">
                    <AlertTriangle className="h-5 w-5 text-low" aria-hidden />
                    Unusual hours today
                  </p>
                  <ul className="mt-2 space-y-1 text-ink-2">
                    {unusual.map((p) => (
                      <li key={p.id}>
                        <span className="font-semibold text-ink">{p.name}</span>: {p.today.summary}
                        {p.today.note ? ` (${p.today.note})` : ""}
                        {p.today.usual_summary !== "No hours posted" ? `, usually ${p.today.usual_summary}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {!anyHours && (
                <p className="mt-10 rounded-lg border border-dashed border-line-strong px-6 py-10 text-center text-muted">
                  Hours for this stretch haven&apos;t been posted here yet. Check back soon.
                </p>
              )}

              {groups.map(({ category, title, Icon }) => {
                const places = data.places.filter((p) => p.category === category);
                if (places.length === 0) return null;
                return (
                  <section key={category} className="mt-12" aria-labelledby={`group-${category}`}>
                    <h2 id={`group-${category}`} className="flex items-center gap-2.5 text-3xl text-ink">
                      <Icon className="h-6 w-6 text-accent-ink" aria-hidden />
                      {title}
                    </h2>
                    <ul className="mt-5 grid gap-4 md:grid-cols-2">
                      {places.map((p) => (
                        <PlaceCard key={p.id} place={p} />
                      ))}
                    </ul>
                  </section>
                );
              })}

              <HoursAlerts places={data.places} />
            </>
          )}

          <p className="mt-16 text-xs leading-relaxed text-muted">
            Ping My Nest is made by a student and isn&apos;t affiliated with The University of Southern Mississippi.
            Hours can change without notice; tap &ldquo;Official hours&rdquo; on a place to check the source.
          </p>
        </div>
      </main>
      <Footer />
    </>
  );
}

function StatusPill({ place }: { place: BoardPlace }) {
  const { status } = place;
  const tone = !status.known
    ? { text: "text-muted", dot: "bg-muted", label: "No hours" }
    : status.open && status.closing_soon
      ? { text: "text-low", dot: "bg-low", label: "Closing soon" }
      : status.open
        ? { text: "text-open", dot: "bg-open", label: "Open" }
        : { text: "text-full", dot: "bg-full", label: "Closed" };
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider", tone.text)}>
      <span className={cn("h-2 w-2 rounded-full", tone.dot)} aria-hidden />
      {tone.label}
    </span>
  );
}

function PlaceCard({ place: p }: { place: BoardPlace }) {
  const [open, setOpen] = useState(false);
  return (
    <li className={cn("card p-5", p.today.unusual && "ring-1 ring-low/40")}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-ink">{p.name}</p>
          {p.location ? <p className="text-sm text-muted">{p.location}</p> : null}
        </div>
        <div className="shrink-0 text-right">
          <StatusPill place={p} />
          {p.status.known && <p className="mt-1 text-sm text-ink-2">{p.status.label}</p>}
        </div>
      </div>

      <p className="mt-4 text-sm text-muted">Today</p>
      <p className={cn("text-xl font-semibold", p.today.closed ? "text-full" : "text-ink")}>{p.today.summary}</p>
      {p.today.unusual && (
        <p className="mt-1 text-sm text-low">
          {p.today.note || "Different from the usual schedule"}
          {p.today.usual_summary !== "No hours posted" ? ` · usually ${p.today.usual_summary}` : ""}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="inline-flex items-center gap-1 text-sm font-semibold text-ink hover:underline"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          This week
          <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden />
        </button>
        {p.source_url ? (
          <a
            href={p.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"
          >
            Official hours <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        ) : null}
      </div>

      {open && (
        <table className="mt-3 w-full text-sm">
          <tbody>
            {p.week.map((d, i) => (
              <tr key={d.date} className="border-t border-line">
                <th scope="row" className="py-2 pr-3 text-left font-medium text-ink-2">
                  {i === 0 ? "Today" : d.weekday.slice(0, 3)}{" "}
                  <span className="font-normal text-muted">{shortDate(d.date)}</span>
                </th>
                <td className={cn("py-2 text-right", d.closed ? "text-full" : d.known ? "text-ink" : "text-muted")}>
                  {d.summary}
                  {d.unusual && d.note ? <span className="block text-xs text-low">{d.note}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </li>
  );
}

/** "2026-12-21" → "Dec 21" */
function shortDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function Skeleton() {
  return (
    <div className="mt-10 grid gap-4 md:grid-cols-2" aria-busy="true" aria-label="Loading hours">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-44 animate-pulse rounded-lg bg-subtle" />
      ))}
    </div>
  );
}
