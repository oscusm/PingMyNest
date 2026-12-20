"use client";

import Link from "next/link";
import { Armchair, BellRing, Check, Lock, RotateCcw, SlidersHorizontal } from "lucide-react";
import { SeatBadge } from "@/components/ui/Seats";
import { FadeIn } from "./FadeIn";

// A sample week for the schedule builder card: classes on the hour grid
// (8 AM start, 1 row = 30 min) plus one commitment the student drew in.
const PREVIEW_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const PREVIEW_BLOCKS = [
  { day: 0, row: 2, span: 2, label: "MAT 167", tone: "gold" },
  { day: 2, row: 2, span: 2, label: "MAT 167", tone: "gold" },
  { day: 4, row: 2, span: 2, label: "MAT 167", tone: "gold" },
  { day: 1, row: 3, span: 3, label: "CSC 101", tone: "ink" },
  { day: 3, row: 3, span: 3, label: "CSC 101", tone: "ink" },
  { day: 1, row: 10, span: 3, label: "ENG 102", tone: "soft" },
  { day: 3, row: 10, span: 3, label: "ENG 102", tone: "soft" },
  { day: 0, row: 9, span: 8, label: "Work", tone: "busy" },
  { day: 2, row: 9, span: 8, label: "Work", tone: "busy" },
] as const;
const PREVIEW_ROWS = 18;

const toneClass = {
  gold: "bg-accent text-ink border-accent-hover",
  ink: "bg-ink text-white border-ink",
  soft: "bg-accent-soft text-ink border-accent-ink",
  busy: "text-ink border-ink/25 bg-[repeating-linear-gradient(135deg,var(--subtle)_0_6px,var(--line-strong)_6px_12px)]",
} as const;

const others = [
  {
    icon: BellRing,
    title: "Phone and email alerts",
    body: "A notification and an email the moment a seat opens, with a button straight to SOAR.",
  },
  {
    icon: SlidersHorizontal,
    title: "Filter like you plan",
    body: "Campus, days, start time and professor, so you only see sections that fit your week.",
    extra: "filters",
  },
  {
    icon: Armchair,
    title: "Seat counts at a glance",
    body: "Open, nearly full or full on every section, straight from USM Class Search.",
    extra: "seats",
  },
  {
    icon: RotateCcw,
    title: "Missed it? Watch again",
    body: "Someone beat you to the seat? Turn the watch back on in one tap from your nest.",
  },
  {
    icon: Lock,
    title: "No SOAR login, ever",
    body: "Only your email. We read public class data, so there is no password to leak.",
  },
] as const;

export function Features() {
  return (
    <section
      id="features"
      className="scroll-mt-20 border-y border-line bg-subtle py-24 sm:py-28"
      aria-labelledby="features-heading"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="max-w-2xl">
          <p className="eyebrow">Features</p>
          <h2 id="features-heading" className="mt-4 text-4xl font-semibold text-ink sm:text-5xl">
            Everything you need to get into a full class
          </h2>
        </div>

        <FadeIn className="mt-12">
          {/* the one big moment: a real-looking week from the schedule builder */}
          <article className="grid overflow-hidden rounded-2xl border border-line bg-surface md:grid-cols-[1fr_1.15fr]">
            <div className="flex flex-col p-6 sm:p-8">
              <h3 className="text-2xl font-semibold text-ink">Build your whole week</h3>
              <p className="mt-3 max-w-md text-[15px] leading-relaxed text-ink-2">
                Add the courses you need and we line up every schedule that fits, without clashes. Drag on the calendar
                to block out work or practice, and sections that collide get swapped for one that doesn&apos;t.
              </p>
              <ul className="mt-5 space-y-2 text-[15px] text-ink-2">
                {[
                  "Star sections and professors you like, pick mornings or Fridays off",
                  "Lock a section, drop a course, see total credits as you go",
                  "Ping any full section right from your schedule",
                ].map((t) => (
                  <li key={t} className="flex gap-3">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-muted" strokeWidth={1.75} aria-hidden />
                    {t}
                  </li>
                ))}
              </ul>
              <Link href="/schedule" className="btn btn-primary mt-8 self-start">
                Open the schedule builder
              </Link>
            </div>

            <div className="border-t border-line bg-bg p-4 sm:p-6 md:border-l md:border-t-0" aria-hidden>
              <div className="overflow-hidden rounded-xl border border-line bg-surface">
                <div className="grid grid-cols-5 border-b border-line">
                  {PREVIEW_DAYS.map((d) => (
                    <p
                      key={d}
                      className="border-l border-line py-2 text-center text-[11px] font-medium text-muted first:border-l-0"
                    >
                      {d}
                    </p>
                  ))}
                </div>
                <div
                  className="relative grid grid-cols-5"
                  style={{
                    gridTemplateRows: `repeat(${PREVIEW_ROWS}, 0.875rem)`,
                    backgroundImage: "linear-gradient(var(--line) 1px, transparent 1px)",
                    backgroundSize: "100% 1.75rem",
                  }}
                >
                  {PREVIEW_DAYS.map((d, i) => (
                    <div
                      key={d}
                      className="border-l border-line first:border-l-0"
                      style={{ gridColumn: i + 1, gridRow: `1 / span ${PREVIEW_ROWS}` }}
                    />
                  ))}
                  {PREVIEW_BLOCKS.map((b) => (
                    <div
                      key={`${b.day}-${b.row}`}
                      className={`z-10 mx-0.5 overflow-hidden whitespace-nowrap rounded-md border px-1 py-0.5 text-[11px] sm:mx-1 sm:px-1.5 font-semibold leading-tight ${toneClass[b.tone]}`}
                      style={{ gridColumn: b.day + 1, gridRow: `${b.row} / span ${b.span}` }}
                    >
                      {b.label}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </article>

          {/* the rest: a quiet list, not a grid of look-alike cards */}
          <ul className="mt-12 grid gap-x-12 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {others.map(({ icon: Icon, title, body, ...rest }) => (
              <li key={title} className="border-t border-line-strong pt-5">
                <Icon className="h-[18px] w-[18px] text-muted" strokeWidth={1.75} aria-hidden />
                <h3 className="mt-3 text-base font-semibold text-ink">{title}</h3>
                <p className="mt-1 text-[15px] leading-relaxed text-ink-2">{body}</p>
                {"extra" in rest && rest.extra === "filters" ? (
                  <div className="mt-4 flex flex-wrap gap-2" aria-hidden>
                    {["Hattiesburg", "Mon", "Wed", "After 10am"].map((t, i) => (
                      <span key={t} className="chip pointer-events-none" aria-pressed={i === 0 || i === 3 ? "true" : "false"}>
                        {t}
                      </span>
                    ))}
                  </div>
                ) : null}
                {"extra" in rest && rest.extra === "seats" ? (
                  <div className="mt-4 flex gap-2" aria-hidden>
                    <SeatBadge status="FULL" />
                    <SeatBadge status="1 LEFT" />
                    <SeatBadge status="OPEN" />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </FadeIn>
      </div>
    </section>
  );
}
