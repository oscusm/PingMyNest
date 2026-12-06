import { pageMeta } from "@/lib/site";

export const metadata = pageMeta({
  title: "System Status",
  description:
    "Live uptime for Ping My Nest and the USM SOAR services it depends on: 90 days of history, response times, and incidents.",
  path: "/status",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
