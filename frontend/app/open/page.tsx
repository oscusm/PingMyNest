"use client";

import { useEffect, useState } from "react";
import { Dumbbell, RefreshCw, Utensils } from "lucide-react";
import { Navbar } from "@/components/landing/Navbar";
import { Footer } from "@/components/landing/Footer";
import { HoursAlerts } from "@/components/hours/HoursAlerts";
import { PlaceRow } from "@/components/hours/PlaceRow";
import { StickyAlertsCta } from "@/components/hours/StickyAlertsCta";
import { api, type BoardPlace, type HoursBoard, type PlaceCategory } from "@/lib/api";
import { useNow } from "@/hooks/usePulse";
import { timeAgo } from "@/lib/format";
import { centralMinutes, centralNowLabel } from "@/lib/hours";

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
    // coming back to the tab (e.g. reopening the home-screen app) refreshes at once
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        clearTimeout(timer);
        void load();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return { data, failed };
}

export default function OpenPage() {
  const { data, failed } = useBoard();
  const now = useNow(15_000);
  const nowMin = centralMinutes(now);
  const openCount = data?.places.filter((p) => p.status.open).length ?? 0;
  // only places with hours posted count toward "N of M open"
  const listedCount = data?.places.filter((p) => p.week.some((d) => d.known)).length ?? 0;
  const anyHours = data?.places.some((p) => p.week.some((d) => d.known)) ?? false;

  return (
    <>
      <Navbar />
      <main className="flex-1 pb-24 md:pb-0">
        <div className="mx-auto max-w-3xl px-4 pb-14 pt-8 sm:px-6 sm:pt-14">
          <header>
            <p className="eyebrow" suppressHydrationWarning>
              {centralNowLabel(now)}
            </p>
            <h1 className="mt-3 text-4xl font-bold text-ink sm:text-6xl">What&apos;s open</h1>
            <p className="mt-2 text-muted sm:text-lg">Payne Center and campus dining, right now.</p>
          </header>

          {!data && !failed && <Skeleton />}
          {!data && failed && (
            <p className="mt-8 rounded-lg border border-full/30 bg-full-soft p-5 text-ink" role="alert">
              We can&apos;t load the hours right now. Try again in a minute.
            </p>
          )}

          {data && (
            <>
              <div className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
                <p className="font-semibold text-ink" aria-live="polite">
                  {openCount} of {listedCount} open now
                </p>
                <p className="flex items-center gap-1.5 text-muted">
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                  {failed ? "Couldn't refresh; from" : "Updated"} {timeAgo(data.generated_at, now)}
                </p>
              </div>

              {!anyHours && (
                <p className="mt-6 rounded-lg border border-dashed border-line-strong px-6 py-10 text-center text-muted">
                  Hours for this stretch haven&apos;t been posted here yet. Check back soon.
                </p>
              )}

              {groups.map(({ category, title, Icon }) => {
                const places = data.places.filter((p) => p.category === category);
                if (places.length === 0) return null;
                // a place located in another listed place (the Climbing Wall
                // in the Payne Center) is shown inside that place's card
                const names = new Set(places.map((p) => p.name));
                const nested = places.filter((p) => !names.has(p.location) || p.location === p.name);
                // places with nothing posted this week go in one short list
                // instead of a card each
                const hasHours = (p: BoardPlace) => p.week.some((d) => d.known);
                const top = nested.filter(hasHours);
                const pending = nested.filter((p) => !hasHours(p));
                const inside = (parent: string) => places.filter((p) => p.location === parent && p.name !== parent);
                return (
                  <section key={category} className="mt-8" aria-labelledby={`group-${category}`}>
                    <h2
                      id={`group-${category}`}
                      className="flex items-center gap-2 font-sans text-xs font-bold uppercase tracking-[0.14em] text-muted"
                      style={{ fontStretch: "100%" }}
                    >
                      <Icon className="h-4 w-4" aria-hidden />
                      {title}
                    </h2>
                    <ul className={top.length ? "mt-3 space-y-3" : "hidden"}>
                      {top.map((p) => (
                        <PlaceRow key={p.id} place={p} inside={inside(p.name)} now={now} nowMin={nowMin} />
                      ))}
                    </ul>
                    {pending.length > 0 && (
                      <div className="card mt-3 px-4 py-3 sm:px-5">
                        <p className="text-sm font-semibold text-ink">Hours not posted yet</p>
                        <p className="mt-1 text-sm leading-relaxed text-muted">
                          {pending.map((p, i) => (
                            <span key={p.id}>
                              {i > 0 ? " · " : ""}
                              <span className="whitespace-nowrap">
                                {p.name}
                                {pending.some((q) => q.id !== p.id && q.name === p.name) ? ` (${p.location})` : ""}
                              </span>
                            </span>
                          ))}
                        </p>
                      </div>
                    )}
                  </section>
                );
              })}

              <HoursAlerts places={data.places} />
            </>
          )}

          <p className="mt-14 text-xs leading-relaxed text-muted">
            Hours follow the schedules Campus Recreation and Eagle Dining post, in Central time, including breaks,
            holidays and game days. They can change without notice; tap a place for the official link. Ping My Nest is made
            by a student and isn&apos;t affiliated with The University of Southern Mississippi.
          </p>
        </div>
      </main>
      {data && <StickyAlertsCta />}
      <Footer />
    </>
  );
}

function Skeleton() {
  return (
    <div className="mt-8 space-y-3" aria-busy="true" aria-label="Loading hours">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-28 animate-pulse rounded-lg bg-subtle" />
      ))}
    </div>
  );
}
