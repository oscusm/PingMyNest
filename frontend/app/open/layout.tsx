import { pageMeta } from "@/lib/site";

export const metadata = pageMeta({
  title: "What's Open at USM Right Now: Payne Center & Dining Hours",
  description:
    "Is the Payne Center open? Is Fresh open? Today's hours for Southern Miss Campus Recreation and dining, with breaks and holiday closures, plus an optional morning heads-up.",
  path: "/open",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
