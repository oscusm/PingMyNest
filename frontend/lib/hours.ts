/** Helpers for showing campus hours. Every clock time is USM's (Central). */

export const CAMPUS_ZONE = "America/Chicago";

/** "HH:MM" → minutes after midnight. */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Minutes after midnight in Central time at instant `ms`. */
export function centralMinutes(ms: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CAMPUS_ZONE,
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

/** "Sun, Dec 20 · 11:42 AM" in Central time. */
export function centralNowLabel(ms: number): string {
  const d = new Date(ms);
  const day = d.toLocaleDateString("en-US", { timeZone: CAMPUS_ZONE, weekday: "short", month: "short", day: "numeric" });
  const time = d.toLocaleTimeString("en-US", { timeZone: CAMPUS_ZONE, hour: "numeric", minute: "2-digit" });
  return `${day} · ${time}`;
}

/** Whole minutes from `now` until ISO instant `iso` (never negative). */
export function minutesUntil(iso: string, now: number): number {
  return Math.max(0, Math.round((new Date(iso).getTime() - now) / 60_000));
}

/** "45 min", "1 hr 20 min", "3 hr" */
export function formatSpan(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

/** "2026-12-21" → "Dec 21" */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export type Segment = { left: number; width: number };

/**
 * Where each opening sits on a day bar running from `start` to `end`
 * minutes, as fractions 0..1. A window past midnight is drawn to the end.
 */
export function segments(windows: { opens: string; closes: string }[], start = 5 * 60, end = 24 * 60): Segment[] {
  const span = end - start;
  return windows
    .map((w) => {
      const o = toMinutes(w.opens);
      let c = toMinutes(w.closes);
      if (c <= o) c = end; // runs past midnight
      const a = Math.max(o, start);
      const b = Math.min(c, end);
      return b > a ? { left: (a - start) / span, width: (b - a) / span } : null;
    })
    .filter((s): s is Segment => s !== null);
}

export type Run = { from: number; to: number };

/** "Dec 23 – 26", or "Dec 30 – Jan 1" across a month. */
export function dateRange(from: string, to: string) {
  const a = shortDate(from);
  const b = shortDate(to);
  return a.split(" ")[0] === b.split(" ")[0] ? `${a} – ${b.split(" ")[1]}` : `${a} – ${b}`;
}

/**
 * Days in a row with the same hours (and the same reason) for every place
 * become one row, so a week of "Closed · Winter Break" reads once. Today
 * always gets its own row.
 */
export function weekRuns(places: { week: { summary: string; unusual: boolean; note: string }[] }[]): Run[] {
  const days = places[0]?.week.length ?? 0;
  const key = (i: number) => JSON.stringify(places.map((x) => [x.week[i]?.summary, x.week[i]?.unusual ? x.week[i]?.note : ""]));
  const runs: Run[] = [];
  for (let i = 0; i < days; i++) {
    const last = runs[runs.length - 1];
    if (last && last.from !== 0 && key(i) === key(last.to)) last.to = i;
    else runs.push({ from: i, to: i });
  }
  return runs;
}
