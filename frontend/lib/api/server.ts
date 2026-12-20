import "server-only";

/**
 * Fetches made while rendering on the server (ISR pages). They go straight
 * to the API, not through the browser's /api rewrite.
 */
function serverApiBase(): string {
  const configured = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "").trim().replace(/\/$/, "");
  if (/^https?:\/\//.test(configured)) return configured;
  return (process.env.API_UPSTREAM ?? "http://localhost:8080").replace(/\/$/, "");
}

/** How often the home page re-reads what students are watching. */
export const POPULAR_REVALIDATE_S = 3600;

/**
 * The most-watched courses as "MAT 101" codes, or [] when the API is
 * unreachable (e.g. during a build) so the page still renders.
 */
export async function getPopularCourses(): Promise<string[]> {
  try {
    const res = await fetch(`${serverApiBase()}/popular`, {
      next: { revalidate: POPULAR_REVALIDATE_S },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { courses?: { subject: string; catalog_nbr: string }[] };
    return (body.courses ?? []).map((c) => `${c.subject} ${c.catalog_nbr}`);
  } catch {
    return [];
  }
}
