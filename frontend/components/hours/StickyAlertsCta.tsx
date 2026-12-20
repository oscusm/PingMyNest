"use client";

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Phone-only button pinned to the bottom of the screen that jumps to the
 * morning-alert settings. It hides once that section is on screen.
 */
export function StickyAlertsCta() {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const target = document.getElementById("alerts");
    if (!target) return;
    const io = new IntersectionObserver(([entry]) => setHidden(entry.isIntersecting || entry.boundingClientRect.top < 0), {
      rootMargin: "0px 0px -20% 0px",
    });
    io.observe(target);
    return () => io.disconnect();
  }, []);

  return (
    <div
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-6 transition-[opacity,transform] duration-200 md:hidden",
        "bg-gradient-to-t from-bg via-bg/90 to-transparent",
        hidden ? "pointer-events-none translate-y-full opacity-0" : "opacity-100",
      )}
    >
      <a href="#alerts" className="btn btn-accent w-full shadow-lg" tabIndex={hidden ? -1 : 0}>
        <Bell className="h-4 w-4" aria-hidden />
        Ping me when hours change
      </a>
    </div>
  );
}
