"use client";

import { BellRing, Clock, Mail } from "lucide-react";
import { BrandLogo } from "./BrandLogo";
import { useNow, usePulse } from "@/hooks/usePulse";
import { formatNumber, timeAgo } from "@/lib/format";
import { CAMPUS_ZONE } from "@/lib/hours";

/** The seat in the notifications: a real opening, or an example. */
type Shown = {
  real: boolean;
  /** when the seat was seen; for the example, right now */
  at: number;
  course: string;
  section: string;
  seats: number;
  notified: boolean;
};

const zone = { timeZone: CAMPUS_ZONE } as const;
const clockTime = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { ...zone, hour: "numeric", minute: "2-digit" });

/**
 * What a student actually gets when a seat opens: the push and the email,
 * worded like the real ones. The lock screen clock is the real time on
 * campus; the notifications are the latest real opening the worker caught
 * (one that sent alerts first), or an example until there is one. Next to
 * it, live numbers from the worker.
 */
export function AlertPreview({ course = "CSC 101" }: { course?: string }) {
  const { pulse } = usePulse(true, 60_000);
  const every = pulse ? checkEvery(pulse.worker.poll_interval_s) : "every minute";
  const watching = pulse?.watching.sections ?? 0;
  const alerts = pulse?.all_time.alerts ?? 0;
  const now = useNow(1000);
  const openings = pulse?.recent_openings ?? [];
  const pick = openings.find((o) => o.notified > 0) ?? openings[0];
  const shown: Shown = pick
    ? {
        real: true,
        at: new Date(pick.at).getTime(),
        course: `${pick.subject} ${pick.catalog_nbr}`,
        section: pick.class_section,
        seats: pick.seats,
        notified: pick.notified > 0,
      }
    : { real: false, at: now, course, section: "H001", seats: 1, notified: false };
  const seats = `${shown.seats} seat${shown.seats === 1 ? "" : "s"}`;
  const seen = clockTime(shown.at);
  const ago = shown.real ? timeAgo(new Date(shown.at).toISOString(), now).replace("just now", "now") : "now";
  const seenDay = new Date(shown.at).toLocaleDateString("en-US", { ...zone, month: "short", day: "numeric" });
  const caption = !shown.real
    ? "Example alert"
    : shown.notified
      ? `A real alert we sent on ${seenDay} at ${seen}`
      : `A real seat opening on ${seenDay} at ${seen}`;

  return (
    <div className="grid overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-float)] md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* the phone: dark, quiet, two notifications */}
      <div className="flex items-center justify-center bg-ink px-6 py-10 sm:px-10">
        <div
          className="w-full max-w-[19rem]"
          aria-label={shown.real ? "A real seat alert on a phone lock screen" : "An example seat alert on a phone lock screen"}
        >
          <p className="text-center text-[13px] font-medium text-white/60" suppressHydrationWarning>
            {new Date(now).toLocaleDateString("en-US", { ...zone, weekday: "long", month: "long", day: "numeric" })}
          </p>
          <p className="text-center text-6xl font-semibold tabular-nums tracking-tight text-white" suppressHydrationWarning>
            {clockTime(now).replace(/\s?[AP]M$/, "")}
          </p>

          <div className="mt-8 space-y-2">
            <Notification
              from="Ping My Nest"
              icon={<BrandLogo className="h-5 w-5" title="" />}
              title={`Seat open: ${shown.course} §${shown.section}`}
              when={ago}
              body={`${seats} open when we checked SOAR at ${seen}. Register before it fills again.`}
            />
            <Notification
              from="Mail"
              icon={<Mail className="h-3.5 w-3.5 text-white/80" aria-hidden />}
              title={`Seat open: ${shown.course} §${shown.section} (${seats})`}
              when={ago}
              body="A seat just opened. Register in SOAR"
              dim
            />
          </div>
          <p className="mt-6 text-center text-xs text-white/45" suppressHydrationWarning>
            {caption}
          </p>
        </div>
      </div>

      {/* why it works */}
      <div className="flex flex-col justify-center p-6 sm:p-10">
        <h2 className="text-2xl font-semibold text-ink sm:text-3xl">You hear about the seat before anyone refreshing SOAR does</h2>
        <ul className="mt-6 space-y-4">
          <Point icon={Clock} title={`Checked ${every}, day and night`}>
            Every section someone is watching, straight from USM Class Search.
          </Point>
          <Point icon={BellRing} title="On your phone and in your inbox">
            A notification and an email, with a button that opens SOAR so you can register.
          </Point>
        </ul>

        {(watching > 0 || alerts > 0) && (
          <p className="mt-8 border-t border-line pt-4 text-sm text-muted">
            {watching > 0 && (
              <>
                <span className="font-semibold tabular-nums text-ink">{formatNumber(watching)}</span>{" "}
                {watching === 1 ? "section" : "sections"} being watched right now
              </>
            )}
            {watching > 0 && alerts > 0 ? " · " : null}
            {alerts > 0 && (
              <>
                <span className="font-semibold tabular-nums text-ink">{formatNumber(alerts)}</span> seat{" "}
                {alerts === 1 ? "alert" : "alerts"} sent so far
              </>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

function checkEvery(seconds: number): string {
  if (!seconds || seconds <= 60) return "every minute";
  const min = Math.round(seconds / 60);
  return `every ${min} minutes`;
}

function Notification({
  from,
  icon,
  title,
  body,
  when,
  dim,
}: {
  from: string;
  when: string;
  icon: React.ReactNode;
  title: string;
  body: string;
  dim?: boolean;
}) {
  return (
    <div className={dim ? "rounded-2xl bg-white/10 p-3 opacity-70" : "rounded-2xl bg-white/15 p-3"}>
      <div className="flex items-center gap-2 text-[11px] text-white/60">
        <span className="flex h-5 w-5 items-center justify-center overflow-hidden rounded-md bg-white/15">{icon}</span>
        <span className="font-medium text-white/80">{from}</span>
        <span className="ml-auto" suppressHydrationWarning>{when}</span>
      </div>
      <p className="mt-1.5 text-[13px] font-semibold leading-snug text-white">{title}</p>
      <p className="mt-0.5 text-[13px] leading-snug text-white/75">{body}</p>
    </div>
  );
}

function Point({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Clock;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <Icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-muted" strokeWidth={1.75} aria-hidden />
      <div>
        <p className="font-semibold text-ink">{title}</p>
        <p className="mt-0.5 text-[15px] leading-relaxed text-ink-2">{children}</p>
      </div>
    </li>
  );
}
