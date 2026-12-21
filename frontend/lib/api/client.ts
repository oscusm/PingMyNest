import type { Catalog } from "@/lib/courseIndex";
import { apiUrl } from "./config";
import {
  ApiError,
  type AdminOverview,
  type AdminSeatEvent,
  type AdminUser,
  type AdminUserDetail,
  type AdminWatch,
  type AdminHours,
  type AdminPlace,
  type AdminSchedule,
  type AdminException,
  type ClassSection,
  type HoursBoard,
  type HoursSubscription,
  type HoursSubscriptionRequest,
  type PushKey,
  type SiteNotice,
  type HealthResponse,
  type MeResponse,
  type MessageResponse,
  type PulseCycle,
  type PulseResponse,
  type SearchParams,
  type SearchResponse,
  type SeatStatus,
  type StatusResponse,
  type VerifyResponse,
  type WatchItem,
  type WatchRequest,
} from "./types";

type RequestOptions = {
  method?: string;
  body?: unknown;
  query?: Record<string, string | number | undefined | null>;
  /** On 401, refresh the session once and retry. Off for public/auth routes. */
  auth?: boolean;
  signal?: AbortSignal;
};

async function parseBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function errorMessage(status: number, body: unknown): string {
  if (typeof body === "string" && body.trim()) {
    // Backend sometimes returns plain text; sometimes JSON stringified without braces in edge cases
    const trimmed = body.trim();
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown };
      if (typeof parsed?.error === "string" && parsed.error.trim()) return parsed.error;
    } catch {
      return trimmed;
    }
    return trimmed;
  }
  if (body && typeof body === "object" && "error" in body) {
    const err = (body as { error: unknown }).error;
    if (typeof err === "string" && err.trim()) return err;
  }
  if (status === 429 || status === 403) return "Too many requests. Try again in a minute.";
  if (status === 401) return "Please sign in again";
  return `Request failed (${status})`;
}

/*
 * Sessions live in httpOnly cookies set by the API (a 15-minute access token
 * and a rotating 30-day refresh token), so no token is ever readable here.
 * Every request carries the CSRF header the API requires on writes.
 */
function send(path: string, options: RequestOptions): Promise<Response> {
  const { method = "GET", body, query, signal } = options;
  const headers: Record<string, string> = {
    Accept: "application/json",
    "X-Requested-With": "PingMyNest",
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  return fetch(apiUrl(path, query), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "include",
    signal,
  });
}

// One refresh at a time per tab; parallel 401s all wait on the same call.
let refreshing: Promise<boolean> | null = null;

/** Non-secret hint cookie the API sets beside the httpOnly session cookies. */
function maybeSignedIn(): boolean {
  return typeof document !== "undefined" && document.cookie.includes("pmn_signed_in=");
}

function refreshSession(): Promise<boolean> {
  refreshing ??= send("/refresh", { method: "POST" })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { auth = true } = options;
  let res = await send(path, options);

  // Access token expired: rotate the refresh token and retry once. Skipped
  // for visitors who were never signed in (no hint cookie). The API clears
  // the hint whenever a session is really over, so if it survives a failed
  // refresh, another tab won the rotation race and its cookies are in the jar.
  if (res.status === 401 && auth && maybeSignedIn()) {
    await refreshSession();
    if (maybeSignedIn()) res = await send(path, options);
  }

  const parsed = await parseBody(res);
  if (!res.ok) {
    throw new ApiError(res.status, errorMessage(res.status, parsed), parsed);
  }
  return parsed as T;
}

export const api = {
  health: (signal?: AbortSignal) =>
    request<HealthResponse>("/health", { auth: false, signal }),

  signup: (email: string, signal?: AbortSignal) =>
    request<MessageResponse>("/signup", {
      method: "POST",
      auth: false,
      body: { email: email.trim().toLowerCase() },
      signal,
    }),

  /** Call after the user lands on /verify?token=...; the API sets the session cookies. */
  verify: (token: string, signal?: AbortSignal) =>
    request<VerifyResponse>("/verify", { auth: false, query: { token }, signal }),

  search: async (params: SearchParams, signal?: AbortSignal) => {
    const data = await request<Partial<SearchResponse>>("/search", {
      auth: false,
      query: {
        subject: params.subject.trim().toUpperCase(),
        catalog_nbr: params.catalog_nbr?.trim(),
        campus: params.campus?.trim(),
        x_acad_career: params.x_acad_career?.trim(),
        session_code: params.session_code?.trim(),
        days: params.days?.trim(),
        start_time_ge: params.start_time_ge?.trim(),
        end_time_le: params.end_time_le?.trim(),
        instructor_name: params.instructor_name?.trim(),
        instr_first_name: params.instr_first_name?.trim(),
        crse_attr: params.crse_attr?.trim(),
        crse_attr_value: params.crse_attr_value?.trim(),
      },
      signal,
    });

    // Upstream can return `"classes": null` — never leak that to UI
    return {
      pageCount: typeof data.pageCount === "number" ? data.pageCount : 0,
      classes: Array.isArray(data.classes) ? data.classes : [],
    } satisfies SearchResponse;
  },

  /** Autocomplete catalog; the browser builds a trie from it once. */
  courses: (signal?: AbortSignal) => request<Catalog>("/courses", { auth: false, signal }),

  watch: (payload: WatchRequest, signal?: AbortSignal) =>
    request<MessageResponse>("/watch", {
      method: "POST",
      body: { class_nbr: payload.class_nbr },
      signal,
    }),

  me: (signal?: AbortSignal) => request<MeResponse>("/me", { signal }),

  watches: (signal?: AbortSignal) => request<WatchItem[]>("/watches", { signal }),

  deleteWatch: (classNbr: number, signal?: AbortSignal) =>
    request<MessageResponse | null>("/watch/delete", {
      method: "DELETE",
      body: { class_nbr: classNbr },
      signal,
    }),

  /** Signs out on every device (the API bumps the token version). */
  logout: (signal?: AbortSignal) =>
    request<MessageResponse>("/logout", { method: "POST", auth: false, signal }),

  /** Public, anonymous activity: worker cycles, USM traffic, seats that opened. */
  pulse: (signal?: AbortSignal) => request<PulseResponse>("/pulse", { auth: false, signal }),
  status: (signal?: AbortSignal) => request<StatusResponse>("/status", { auth: false, signal }),

  /** Public: the admin-written message across the top of the site. */
  notice: (signal?: AbortSignal) => request<SiteNotice>("/notice", { auth: false, signal }),

  /** Public: what's open now and this week's hours. */
  hours: (signal?: AbortSignal) => request<HoursBoard>("/hours", { auth: false, signal }),
  hoursSubscription: (signal?: AbortSignal) => request<HoursSubscription>("/hours/subscription", { signal }),
  saveHoursSubscription: (body: HoursSubscriptionRequest) =>
    request<HoursSubscription>("/hours/subscription", { method: "PUT", body }),
  deleteHoursSubscription: () => request<MessageResponse>("/hours/subscription", { method: "DELETE" }),
  /** The email's unsubscribe link; works signed out. */
  unsubscribeHours: (token: string) =>
    request<MessageResponse>("/hours/unsubscribe", { method: "POST", auth: false, body: { token } }),

  pushKey: (signal?: AbortSignal) => request<PushKey>("/push/key", { auth: false, signal }),
  pushSubscribe: (sub: PushSubscriptionJSON) =>
    request<MessageResponse>("/push/subscribe", { method: "POST", body: sub }),
  pushUnsubscribe: (endpoint: string) =>
    request<MessageResponse>("/push/unsubscribe", { method: "POST", body: { endpoint } }),
  pushTest: () => request<MessageResponse>("/push/test", { method: "POST" }),

  admin: {
    overview: (signal?: AbortSignal) => request<AdminOverview>("/admin/overview", { signal }),
    users: (signal?: AbortSignal) => request<AdminUser[]>("/admin/users", { signal }),
    user: (id: number, signal?: AbortSignal) => request<AdminUserDetail>(`/admin/users/${id}`, { signal }),
    signOutUser: (id: number) => request<MessageResponse>(`/admin/users/${id}/signout`, { method: "POST" }),
    deleteUser: (id: number) => request<MessageResponse>(`/admin/users/${id}`, { method: "DELETE" }),
    watches: (signal?: AbortSignal) => request<AdminWatch[]>("/admin/watches", { signal }),
    setWatchActive: (id: number, active: boolean) =>
      request<MessageResponse>(`/admin/watches/${id}`, { method: "PATCH", body: { active } }),
    deleteWatch: (id: number) => request<MessageResponse>(`/admin/watches/${id}`, { method: "DELETE" }),
    events: (limit = 200, signal?: AbortSignal) =>
      request<AdminSeatEvent[]>("/admin/events", { query: { limit }, signal }),
    cycles: (limit = 200, signal?: AbortSignal) =>
      request<PulseCycle[]>("/admin/cycles", { query: { limit }, signal }),
    notice: (signal?: AbortSignal) => request<SiteNotice>("/admin/notice", { signal }),
    saveNotice: (n: Pick<SiteNotice, "message" | "tone" | "active">) =>
      request<SiteNotice>("/admin/notice", { method: "PUT", body: n }),
    testAlert: () => request<MessageResponse>("/admin/test-alert", { method: "POST" }),

    hours: (signal?: AbortSignal) => request<AdminHours>("/admin/hours", { signal }),
    createPlace: (p: Omit<AdminPlace, "id">) => request<MessageResponse>("/admin/places", { method: "POST", body: p }),
    updatePlace: (p: AdminPlace) => request<MessageResponse>(`/admin/places/${p.id}`, { method: "PUT", body: p }),
    deletePlace: (id: number) => request<MessageResponse>(`/admin/places/${id}`, { method: "DELETE" }),
    createSchedule: (s: Omit<AdminSchedule, "id">) =>
      request<MessageResponse>("/admin/schedules", { method: "POST", body: s }),
    updateSchedule: (s: AdminSchedule) =>
      request<MessageResponse>(`/admin/schedules/${s.id}`, { method: "PUT", body: s }),
    deleteSchedule: (id: number) => request<MessageResponse>(`/admin/schedules/${id}`, { method: "DELETE" }),
    createException: (e: Omit<AdminException, "id">) =>
      request<MessageResponse>("/admin/exceptions", { method: "POST", body: e }),
    deleteException: (id: number) => request<MessageResponse>(`/admin/exceptions/${id}`, { method: "DELETE" }),
    sourceReviewed: (url: string) =>
      request<MessageResponse>("/admin/hours-sources/reviewed", { method: "POST", body: { url } }),
    testHoursEmail: () => request<MessageResponse>("/admin/hours/test-email", { method: "POST" }),
  },
};

/** Parse free-text like "MAT 101", "mat101", "CSC111" into search params. */
export function parseCourseQuery(raw: string): SearchParams | null {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, " ");
  if (!cleaned) return null;

  const spaced = cleaned.match(/^([A-Z]{2,4})\s+(\d{3}[A-Z]?)$/);
  if (spaced) return { subject: spaced[1], catalog_nbr: spaced[2] };

  const glued = cleaned.match(/^([A-Z]{2,4})(\d{3}[A-Z]?)$/);
  if (glued) return { subject: glued[1], catalog_nbr: glued[2] };

  if (/^[A-Z]{2,4}$/.test(cleaned)) return { subject: cleaned };

  return null;
}

export function seatsLabel(section: ClassSection): string {
  const avail = section.enrollment_available ?? 0;
  const cap = section.class_capacity ?? 0;
  return `${avail}/${cap}`;
}

export function isOpen(section: ClassSection): boolean {
  return (section.enrollment_available ?? 0) > 0;
}

export function seatStatus(section: ClassSection): SeatStatus {
  const avail = section.enrollment_available ?? 0;
  if (avail <= 0) return "FULL";
  if (avail === 1) return "1 LEFT";
  return "OPEN";
}

export function instructorLabel(section: ClassSection): string | null {
  const last = section.instructor_name?.trim();
  const first = section.instr_first_name?.trim();
  if (!last && !first) return null;
  if (last && first) return `${first} ${last}`;
  return last || first || null;
}

const DAY_NAMES: Record<string, string> = {
  M: "Mon",
  T: "Tue",
  W: "Wed",
  R: "Thu",
  F: "Fri",
  S: "Sat",
  U: "Sun",
};

/** "M,W,F" or "MWF" → "Mon · Wed · Fri" */
export function formatDays(raw?: string | null): string | null {
  if (!raw?.trim()) return null;
  const parts = raw
    .toUpperCase()
    .split(/[,\s]+/)
    .flatMap((chunk) => {
      if (chunk.includes(",") || chunk.length <= 1) return [chunk];
      // MWF / TTH style
      return chunk.split("");
    })
    .map((d) => d.trim())
    .filter(Boolean);

  const names = parts.map((d) => DAY_NAMES[d] ?? d);
  if (!names.length) return null;
  return names.join(" · ");
}

export function formatTimeRange(start?: string | null, end?: string | null): string | null {
  const s = start?.trim();
  const e = end?.trim();
  if (!s && !e) return null;
  const pretty = (t: string) => t.replace(".", ":");
  if (s && e) return `${pretty(s)} - ${pretty(e)}`;
  return pretty(s || e || "");
}

export function scheduleLabel(section: ClassSection): string | null {
  const days = formatDays(section.days);
  const time = formatTimeRange(section.start_time, section.end_time);
  if (days && time) return `${days} · ${time}`;
  return days || time || null;
}

/** Convert "09:00" / "9" / "9am" style input into USM `09.00` when possible. */
export function toUsmTime(raw: string): string | undefined {
  const v = raw.trim().toLowerCase();
  if (!v) return undefined;
  if (/^\d{1,2}\.\d{2}$/.test(v)) return v.padStart(5, "0");
  const m = v.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return undefined;
  let hour = Number(m[1]);
  const min = m[2] ?? "00";
  const mer = m[3]?.toLowerCase();
  if (mer === "pm" && hour < 12) hour += 12;
  if (mer === "am" && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}.${min}`;
}

export { ApiError };
export type {
  AdminOverview,
  AdminSeatEvent,
  AdminUser,
  AdminUserDetail,
  AdminWatch,
  PulseCycle,
  PulseResponse,
  ClassSection,
  HealthResponse,
  MeResponse,
  MessageResponse,
  SearchParams,
  SearchResponse,
  VerifyResponse,
  WatchItem,
  WatchRequest,
};
