"use client";

const steps = [
  {
    title: "Find your class",
    description: "Search by subject or course number. Every section shows live seat counts.",
  },
  {
    title: "Hit “Ping me”",
    description: "Pick the full section you need. We start checking it around the clock.",
  },
  {
    title: "Get the email",
    description: "The moment a seat frees up, an alert lands in your USM inbox. Go register.",
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-20 py-24 sm:py-28" aria-labelledby="how-heading">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="max-w-2xl">
          <p className="eyebrow">How it works</p>
          <h2 id="how-heading" className="mt-4 text-4xl font-semibold text-ink sm:text-5xl">
            Three steps, then we keep watch
          </h2>
        </div>

        <ol className="mt-14 grid gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-3">
          {steps.map((item, i) => {
            return (
              <li key={item.title} className="flex flex-col bg-surface p-6 sm:p-8">
                <p className="text-sm font-medium tabular-nums text-muted">Step {i + 1}</p>
                <h3 className="mt-2 text-xl font-semibold text-ink">{item.title}</h3>
                <p className="mt-2 max-w-xs text-[15px] leading-relaxed text-ink-2">
                  {item.description}
                </p>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
