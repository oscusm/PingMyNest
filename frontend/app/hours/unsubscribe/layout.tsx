import { pageMeta } from "@/lib/site";

export const metadata = pageMeta({
  title: "Unsubscribe from Campus Hours",
  description: "Stop the morning campus hours email.",
  path: "/hours/unsubscribe",
  noindex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
