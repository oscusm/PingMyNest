/** Pure helpers for the /status page (no React, so node --test can run them). */

type Day = { up: number; degraded: number; down: number; uptime: number | null };
type State = "up" | "degraded" | "down" | "unknown";

/** What a day's bar shows. */
export type DayLevel = "none" | "ok" | "minor" | "major";

/**
 * A day with any outage under 1% of it, or only slowness, is minor (amber);
 * more than 1% down is major (red); nothing recorded is "none" (gray).
 */
export function dayLevel(d: Day): DayLevel {
  if (d.uptime === null) return "none";
  if (d.down === 0 && d.degraded === 0) return "ok";
  if (d.down === 0 || d.uptime >= 0.99) return "minor";
  return "major";
}

/** 0.99951 → "99.95%"; never rounds a real outage up to 100%. */
export function formatUptime(u: number | null): string {
  if (u === null) return "No data";
  const pct = Math.floor(u * 10000) / 100;
  return `${pct === 100 ? "100" : pct.toFixed(2)}%`;
}

/** Checks × interval as readable time: 3 checks every 5 min → "15 min". */
export function checksToDuration(checks: number, intervalS: number): string {
  const minutes = Math.round((checks * intervalS) / 60);
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Uptime over the last `n` days with data (for the narrower bar strips). */
export function uptimeOver(days: Day[], n: number): number | null {
  let up = 0;
  let all = 0;
  for (const d of days.slice(-n)) {
    up += d.up + d.degraded;
    all += d.up + d.degraded + d.down;
  }
  return all ? up / all : null;
}

export const stateLabel: Record<State, string> = {
  up: "Operational",
  degraded: "Degraded performance",
  down: "Outage",
  unknown: "No recent data",
};

/** Headline for the banner: which components are not up, in a sentence. */
export function headline(state: State, affected: string[]): string {
  if (state === "up" || affected.length === 0) return "All systems operational";
  const names =
    affected.length <= 2 ? affected.join(" and ") : `${affected.slice(0, -1).join(", ")}, and ${affected.at(-1)}`;
  return state === "down" ? `Outage: ${names}` : `Degraded performance: ${names}`;
}

/** "2026-12-06" → "Dec 6, 2026" without a time zone shift. */
export function formatDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });
}

/** Incident length: "12 min", "2 h 5 min", or "ongoing". */
export function incidentDuration(startedAt: string, resolvedAt: string | null): string {
  if (!resolvedAt) return "ongoing";
  const s = (new Date(resolvedAt).getTime() - new Date(startedAt).getTime()) / 1000;
  return checksToDuration(1, Math.max(0, s));
}
