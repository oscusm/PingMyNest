"use client";

import Image from "next/image";
import { Search } from "lucide-react";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { FadeIn } from "./FadeIn";
import { AlertPreview } from "./AlertPreview";
import { CourseCombobox } from "@/components/search/CourseCombobox";

// Shown until enough students watch courses for a real Popular list
const starters = ["MAT 101", "CSC 101", "ENG 101", "BSC 110", "PSY 110"];

/** `popular`: most-watched course codes, fetched on the server (ISR). */
export function Hero({ popular = [] }: { popular?: string[] }) {
  const real = popular.length >= 3;
  const chips = real ? popular : starters;
  const router = useRouter();
  const [query, setQuery] = useState("");

  const goSearch = (raw: string) => {
    const q = raw.trim();
    if (q) sessionStorage.setItem("pmn_pending_search", q);
    router.push("/search");
  };

  const submitSearch = (e?: FormEvent) => {
    e?.preventDefault();
    goSearch(query);
  };

  return (
    <section className="text-ink">
      {/* Sky hero: the real sky over the front gate, text set in the sky */}
      <div className="relative isolate overflow-hidden bg-ink">
        {/* the photo is square with a deep lawn: anchor it to the top so the
            sky sits behind the text and the gate lands near the bottom */}
        <div className="absolute inset-x-0 top-0 -z-10 h-[150%] sm:h-full">
          <Image
            src="/images/usm-campus.jpg"
            alt="The University of Southern Mississippi front gate at dusk, with the dome behind it"
            fill
            priority
            sizes="100vw"
            className="object-cover object-top"
          />
        </div>
        {/* keeps white text readable on the bright part of the sky */}
        <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(rgb(10_10_10/0.62),rgb(10_10_10/0.38)_40%,rgb(10_10_10/0.05)_72%,transparent)]" />

        <div className="mx-auto flex max-w-5xl flex-col items-center px-4 pb-72 pt-28 text-center text-white sm:px-6 sm:pb-[26rem] sm:pt-36 lg:pb-[30rem]">

          <h1 className="text-[clamp(2.5rem,5.6vw,4.75rem)] font-semibold leading-[1.05] [text-shadow:0_1px_24px_rgb(10_10_10/0.3)]">
            Class full? We&apos;ll ping you<br className="hidden sm:block" /> the second a seat opens
          </h1>
          <p className="mt-5 max-w-xl text-lg text-white/90 [text-shadow:0_1px_12px_rgb(10_10_10/0.4)] sm:text-xl">
            Watch the full section you need and get an email the moment someone drops it.
          </p>

          <form
            onSubmit={submitSearch}
            className="mt-8 flex w-full max-w-xl items-center gap-2 rounded-xl bg-surface p-1.5 text-left text-ink shadow-[var(--shadow-float)] ring-accent focus-within:ring-2"
            role="search"
          >
            <Search className="ml-2.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
            <label htmlFor="hero-search" className="sr-only">
              Search classes
            </label>
            <CourseCombobox
              id="hero-search"
              value={query}
              onChange={setQuery}
              onPick={(s) => goSearch(s.query)}
              placeholder="Calculus I, calc, or MAT 101"
              className="min-w-0 flex-1"
              inputClassName="h-11 w-full bg-transparent px-1 text-base text-ink outline-none placeholder:text-[#8b8b95]"
            />
            <button type="submit" className="btn btn-primary">
              Find seats
            </button>
          </form>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <span className="mr-1 text-sm font-medium text-white/90 [text-shadow:0_1px_8px_rgb(10_10_10/0.5)]">{real ? "Popular:" : "Try:"}</span>
            {chips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => goSearch(chip)}
                className="chip border-white/30 bg-ink/35 text-white backdrop-blur-md hover:border-white/60 hover:bg-ink/50 hover:text-white"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="relative mx-auto -mt-40 max-w-6xl px-4 pb-16 sm:-mt-56 sm:px-6 lg:-mt-64 lg:pb-20">
        <FadeIn className="mx-auto max-w-4xl">
          <AlertPreview course={real ? chips[0] : undefined} />
        </FadeIn>
      </div>
    </section>
  );
}
