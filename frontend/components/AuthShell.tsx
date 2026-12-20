import Link from "next/link";
import { BrandLogo } from "@/components/landing/BrandLogo";

/** Centered, card-free layout shared by signup and verify. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center px-4 pb-16 pt-12 sm:justify-center sm:py-16">
      <div className="w-full max-w-[26rem]">
        <Link href="/" className="mb-8 flex w-fit items-center gap-2 text-base font-semibold text-ink">
          <BrandLogo className="h-10 w-10" priority />
          Ping My Nest
        </Link>
        {children}
      </div>
    </main>
  );
}
