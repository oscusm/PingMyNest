"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleHelp, RefreshCw, XCircle } from "lucide-react";
import { Navbar } from "@/components/landing/Navbar";
import { Footer } from "@/components/landing/Footer";
import { UptimeBars, levelFill } from "@/components/status/UptimeBars";
import { LatencySpark } from "@/components/status/LatencySpark";
import { api, type StatusComponent, type StatusIncident, type StatusResponse, type StatusState } from "@/lib/api";
import { useNow } from "@/hooks/usePulse";
import { cn } from "@/lib/cn";
import { formatDuration, timeAgo } from "@/lib/format";
import { formatDay, formatUptime, headline, incidentDuration, stateLabel, uptimeOver } from "@/lib/status";

const REFRESH_MS = 30_000;
const ZONE = "America/Chicago";

const stateStyle: Record<StatusState, { text: string; soft: string; Icon: typeof CheckCircle2 }> = {
  up: { text: "text-open", soft: "bg-open-soft border-open/30", Icon: CheckCircle2 },
  degraded: { text: "text-low", soft: "bg-low-soft border-low/30", Icon: AlertTriangle },
  down: { text: "text-full", soft: "bg-full-soft border-full/30", Icon: XCircle },
  unknown: { text: "text-muted", soft: "bg-subtle border-line", Icon: CircleHelp },
};

/** /status, refetched every 30s while the tab is visible. */
function useStatus() {
  const [data, setData] = useState<StatusResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const load = async () => {
      if (document.visibilityState === "visible") {
        try {
          const next = await api.status(controller.signal);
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

export default function StatusPage() {
  const { data, failed } = useStatus();
  const now = useNow(5000);

  return (
    <>
      <Navbar />
      <main className="flex-1">
        <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-20">
          <p className="eyebrow">Status</p>
          <h1 className="mt-4 text-4xl font-semibold text-ink sm:text-5xl">System status</h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-muted">
            Live uptime for Ping My Nest and the USM SOAR services it depends on. Our services are checked
            every minute, USM&apos;s every five, gently.
          </p>

          {!data && !failed && <Skeleton />}
          {!data && failed && <ApiDown />}

          {data && (
            <>
              <Banner data={data} failed={failed} now={now} />

              {data.groups.map((g) => (
                <section key={g.name} className="mt-12" aria-labelledby={`group-${g.name}`}>
                  <div className="flex items-baseline justify-between gap-4">
                    <h2 id={`group-${g.name}`} className="text-3xl text-ink">
                      {g.name}
                    </h2>
                    <GroupUptime components={g.components} />
                  </div>
                  {g.name === "USM SOAR" && (
                    <p className="mt-2 text-sm text-muted">
                      Run by the University of Southern Mississippi, not us. When Class Search is down, seat
                      alerts pause until it&apos;s back.
                    </p>
                  )}
                  <ul className="mt-4 divide-y divide-line overflow-visible rounded-lg border border-line bg-surface shadow-card">
                    {g.components.map((c) => (
                      <ComponentRow key={c.id} c={c} />
                    ))}
                  </ul>
                </section>
              ))}

              <Legend />
              <ResponseTimes data={data} />
              <Incidents incidents={data.incidents} now={now} />
            </>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}

function Banner({ data, failed, now }: { data: StatusResponse; failed: boolean; now: number }) {
  const all = data.groups.flatMap((g) => g.components);
  const affected = all.filter((c) => c.state === "down" || c.state === "degraded").map((c) => c.name);
  const s = stateStyle[data.state];
  return (
    <div className={cn("mt-10 flex flex-col gap-3 rounded-lg border p-5 sm:flex-row sm:items-center sm:justify-between", s.soft)}>
      <div className="flex items-center gap-3">
        <s.Icon className={cn("h-7 w-7 shrink-0", s.text)} aria-hidden />
        <p className="text-xl font-semibold text-ink">{headline(data.state, affected)}</p>
      </div>
      <p className="flex items-center gap-1.5 text-sm text-muted" aria-live="polite">
        <RefreshCw className="h-3.5 w-3.5" aria-hidden />
        {failed ? "Couldn't refresh; showing" : "Updated"} {timeAgo(data.generated_at, now)}
      </p>
    </div>
  );
}

function GroupUptime({ components }: { components: StatusComponent[] }) {
  const days = components.flatMap((c) => c.days);
  const u = uptimeOver(days, days.length);
  return u === null ? null : <p className="text-sm text-muted">{formatUptime(u)} over 90 days</p>;
}

function ComponentRow({ c }: { c: StatusComponent }) {
  const s = stateStyle[c.state];
  return (
    <li className="px-5 py-5">
      <div className="mb-3 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-semibold text-ink">{c.name}</p>
          <p className="mt-0.5 text-sm text-muted">{c.description}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className={cn("flex items-center justify-end gap-1.5 text-sm font-semibold", s.text)}>
            <s.Icon className="h-4 w-4" aria-hidden />
            {stateLabel[c.state]}
          </p>
          {c.state !== "up" && c.detail && <p className="mt-0.5 max-w-56 text-xs text-muted">{c.detail}</p>}
          {c.state === "up" && c.latency_ms !== null && (
            <p className="mt-0.5 font-mono text-xs text-muted">{formatDuration(c.latency_ms)}</p>
          )}
        </div>
      </div>
      <UptimeBars days={c.days} intervalS={c.interval_s} label={c.name} />
    </li>
  );
}

function Legend() {
  const items = [
    { fill: levelFill.ok, label: "No downtime" },
    { fill: levelFill.minor, label: "Minor disruption or slowness" },
    { fill: levelFill.major, label: "Outage over 1% of the day" },
    { fill: levelFill.none, label: "No data" },
  ];
  return (
    <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted" aria-label="Bar colors">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className={cn("h-3 w-1.5 rounded-[2px]", i.fill)} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

function ResponseTimes({ data }: { data: StatusResponse }) {
  const comps = data.groups.flatMap((g) => g.components).filter((c) => c.latency_24h.length > 0);
  if (comps.length === 0) return null;
  return (
    <section className="mt-16" aria-labelledby="response-times">
      <h2 id="response-times" className="text-3xl text-ink">
        Response times
      </h2>
      <p className="mt-2 text-sm text-muted">Hourly average over the last 24 hours, Central time.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {comps.map((c) => {
          const vals = c.latency_24h.map((p) => p.avg_ms);
          const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
          return (
            <div key={c.id} className="rounded-lg border border-line bg-surface p-4 shadow-card">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <p className="font-semibold text-ink">{c.name}</p>
                <p className="text-xs text-muted">
                  avg <span className="font-mono text-ink">{formatDuration(avg)}</span> · peak{" "}
                  <span className="font-mono text-ink">{formatDuration(Math.max(...vals))}</span>
                </p>
              </div>
              <LatencySpark points={c.latency_24h} label={c.name} />
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** "YYYY-MM-DD" of an instant, in Central time. */
function centralDate(iso: string | number): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: ZONE });
}

function Incidents({ incidents, now }: { incidents: StatusIncident[]; now: number }) {
  // the last 14 days, newest first, with quiet days listed too
  const days: string[] = [];
  for (let i = 0; i < 14; i++) days.push(centralDate(now - i * 86_400_000));
  const byDay = new Map<string, StatusIncident[]>();
  for (const inc of incidents) {
    const d = centralDate(inc.started_at);
    byDay.set(d, [...(byDay.get(d) ?? []), inc]);
  }
  const ongoing = incidents.filter((i) => !i.resolved_at && !days.includes(centralDate(i.started_at)));

  return (
    <section className="mt-16" aria-labelledby="incidents">
      <h2 id="incidents" className="text-3xl text-ink">
        Past incidents
      </h2>
      <p className="mt-2 text-sm text-muted">
        Opened automatically after two failed checks in a row, closed by the next good one.
      </p>
      <ol className="mt-6 space-y-6">
        {ongoing.length > 0 && (
          <li>
            <p className="border-b border-line pb-2 font-semibold text-ink">Ongoing</p>
            <IncidentList items={ongoing} />
          </li>
        )}
        {days.map((d) => (
          <li key={d}>
            <p className="border-b border-line pb-2 font-semibold text-ink">{formatDay(d)}</p>
            {byDay.get(d)?.length ? (
              <IncidentList items={byDay.get(d)!} />
            ) : (
              <p className="pt-3 text-sm text-muted">No incidents reported.</p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function IncidentList({ items }: { items: StatusIncident[] }) {
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: ZONE, timeZoneName: "short" });
  return (
    <ul className="divide-y divide-line">
      {items.map((inc) => {
        const s = stateStyle[inc.state];
        return (
          <li key={inc.id} className="py-3">
            <div className="flex flex-wrap items-center gap-2">
              <s.Icon className={cn("h-4 w-4", s.text)} aria-hidden />
              <p className="font-semibold text-ink">
                {inc.name} {inc.state === "down" ? "outage" : "degraded performance"}
              </p>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs font-semibold",
                  inc.resolved_at ? "bg-open-soft text-open" : "bg-full-soft text-full",
                )}
              >
                {inc.resolved_at ? "Resolved" : "Ongoing"}
              </span>
            </div>
            {inc.detail && <p className="mt-1 text-sm text-ink-2">{inc.detail}</p>}
            <p className="mt-1 text-xs text-muted">
              {time(inc.started_at)}
              {inc.resolved_at ? ` – ${time(inc.resolved_at)}` : ""} · {incidentDuration(inc.started_at, inc.resolved_at)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

function Skeleton() {
  return (
    <div className="mt-10 space-y-4" aria-busy="true" aria-label="Loading status">
      <div className="h-20 animate-pulse rounded-lg bg-subtle" />
      <div className="h-64 animate-pulse rounded-lg bg-subtle" />
      <div className="h-40 animate-pulse rounded-lg bg-subtle" />
    </div>
  );
}

function ApiDown() {
  return (
    <div className={cn("mt-10 flex items-start gap-3 rounded-lg border p-5", stateStyle.down.soft)}>
      <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-full" aria-hidden />
      <div>
        <p className="text-lg font-semibold text-ink">We can&apos;t reach our API right now</p>
        <p className="mt-1 text-sm text-ink-2">
          The status data comes from it, so this page will fill in once it&apos;s back. Seat checks keep
          running separately.
        </p>
      </div>
    </div>
  );
}
