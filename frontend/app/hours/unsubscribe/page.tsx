"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { Navbar } from "@/components/landing/Navbar";
import { api } from "@/lib/api";

/*
 * The visible unsubscribe link in the morning email. It waits for a click
 * rather than unsubscribing on load, because mail scanners open links.
 * (Mail apps' own one-click unsubscribe posts to the API directly.)
 */
function UnsubscribeInner() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">(token ? "idle" : "error");
  const [message, setMessage] = useState(token ? "" : "This unsubscribe link is incomplete.");

  const go = async () => {
    setState("busy");
    try {
      await api.unsubscribeHours(token);
      setState("done");
    } catch (err) {
      setState("error");
      setMessage(err instanceof Error ? err.message : "Something went wrong");
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-24 text-center">
      {state === "done" ? (
        <>
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-md bg-open-soft text-open">
            <Check className="h-5 w-5" aria-hidden />
          </span>
          <h1 className="mt-6 text-4xl font-semibold">You&apos;re unsubscribed</h1>
          <p className="mt-3 text-muted">No more morning hours emails. Seat alerts for classes you watch aren&apos;t affected.</p>
          <Link href="/open" className="btn btn-primary mt-8">
            See what&apos;s open now
          </Link>
        </>
      ) : state === "error" ? (
        <>
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-md bg-full-soft text-full">
            <TriangleAlert className="h-5 w-5" aria-hidden />
          </span>
          <h1 className="mt-6 text-4xl font-semibold">That didn&apos;t work</h1>
          <p className="mt-3 text-muted">{message}</p>
          <p className="mt-3 text-muted">You can also turn alerts off from the What&apos;s open page after signing in.</p>
          <Link href="/open#alerts" className="btn btn-primary mt-8">
            Manage alerts
          </Link>
        </>
      ) : (
        <>
          <h1 className="text-4xl font-semibold">Stop the morning hours email?</h1>
          <p className="mt-3 text-muted">You can turn it back on any time from the What&apos;s open page.</p>
          <button type="button" className="btn btn-accent mt-8" disabled={state === "busy"} onClick={() => void go()}>
            {state === "busy" ? "Unsubscribing…" : "Unsubscribe"}
          </button>
        </>
      )}
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <>
      <Navbar />
      <main className="flex-1">
        <Suspense fallback={null}>
          <UnsubscribeInner />
        </Suspense>
      </main>
    </>
  );
}
