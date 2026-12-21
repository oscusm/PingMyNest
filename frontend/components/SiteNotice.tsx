"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AlertTriangle, Info, XCircle } from "lucide-react";
import { api, type NoticeTone, type SiteNotice } from "@/lib/api";
import { cn } from "@/lib/cn";

const toneStyle: Record<NoticeTone, { bar: string; icon: string; Icon: typeof Info }> = {
  info: { bar: "bg-accent-soft border-accent/50", icon: "text-accent-ink", Icon: Info },
  warning: { bar: "bg-low-soft border-low/30", icon: "text-low", Icon: AlertTriangle },
  outage: { bar: "bg-full-soft border-full/30", icon: "text-full", Icon: XCircle },
};

export function NoticeBar({ message, tone, link }: { message: string; tone: NoticeTone; link?: boolean }) {
  const { bar, icon, Icon } = toneStyle[tone];
  return (
    <div className={cn("border-b", bar)}>
      <div className="mx-auto flex max-w-6xl items-start gap-2.5 px-4 py-2.5 text-sm leading-relaxed text-ink sm:px-6">
        <Icon className={cn("mt-[3px] h-4 w-4 shrink-0", icon)} aria-hidden />
        <p className="min-w-0 break-words">
          {message}
          {link ? (
            <>
              {" "}
              <Link href="/status" className="whitespace-nowrap font-semibold underline underline-offset-4">
                See status
              </Link>
            </>
          ) : null}
        </p>
      </div>
    </div>
  );
}

// Every page has its own Navbar, so the last answer is kept here: moving
// between pages shows it right away and refetches at most once a minute.
const FRESH_MS = 60_000;
const CHANGED = "pmn:notice";
let last: { notice: SiteNotice; at: number } | null = null;

/** Shows a just-saved notice in this tab without a reload. */
export function publishNotice(notice: SiteNotice) {
  last = { notice, at: Date.now() };
  window.dispatchEvent(new Event(CHANGED));
}

export function SiteNoticeBanner() {
  const pathname = usePathname();
  const [notice, setNotice] = useState<SiteNotice | null>(last?.notice ?? null);

  useEffect(() => {
    const onChange = () => setNotice(last?.notice ?? null);
    window.addEventListener(CHANGED, onChange);
    const controller = new AbortController();
    if (!last || Date.now() - last.at > FRESH_MS) {
      api
        .notice(controller.signal)
        .then(publishNotice)
        .catch(() => {
          /* no notice is better than an error about one */
        });
    }
    return () => {
      controller.abort();
      window.removeEventListener(CHANGED, onChange);
    };
  }, []);

  if (!notice?.active || !notice.message) return null;
  return (
    <aside aria-label="Site message">
      <NoticeBar message={notice.message} tone={notice.tone} link={pathname !== "/status"} />
    </aside>
  );
}
