"use client";

import Link from "next/link";
import { BrandLogo } from "./BrandLogo";
import { usePingApi } from "@/hooks/usePingApi";

export function FinalCTA() {
  const { user } = usePingApi();

  return (
    <section className="px-4 pb-24 sm:px-6 sm:pb-28" aria-labelledby="cta-heading">
      <div className="mx-auto max-w-6xl rounded-2xl bg-accent px-6 py-16 text-center text-ink sm:px-12 sm:py-20">
        <div>
          <BrandLogo className="mx-auto h-12 w-12" title="" />
          <h2
            id="cta-heading"
            className="mx-auto mt-6 max-w-3xl text-4xl font-semibold sm:text-6xl"
          >
            Stop refreshing SOAR for a seat
          </h2>
          <p className="mx-auto mt-5 max-w-lg text-lg font-medium leading-relaxed text-ink/80">
            Watch the full sections you need and get an email when one opens. Free for USM students.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link href={user ? "/search" : "/signup"} className="btn btn-primary h-12 px-6">
              {user ? "Search classes" : "Start watching classes"}
            </Link>
            {!user ? (
              <Link
                href="/search"
                className="btn h-12 border border-ink/30 px-6 text-ink hover:bg-ink/5"
              >
                Browse classes
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
