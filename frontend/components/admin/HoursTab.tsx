"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarOff, Check, Copy, ExternalLink, Pencil, Plus, RefreshCw, Send, Trash2, X } from "lucide-react";
import {
  api,
  type AdminException,
  type AdminHours,
  type AdminPlace,
  type AdminSchedule,
  type PlaceCategory,
  type ScheduleHour,
} from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { ConfirmDialog, Empty, ErrorNote, Panel, Sheet, StatusDot, Tile, useAdminLoad } from "./ui";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// Monday first, the way the posted schedules read
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

function errMsg(err: unknown) {
  return err instanceof Error ? err.message : "Something went wrong";
}

/** "06:00" → "6 AM", "22:30" → "10:30 PM" */
function clockLabel(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  if (h === 0 && m === 0) return "Midnight";
  if (h === 12 && m === 0) return "Noon";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h >= 12 ? "PM" : "AM"}`;
}

function dayHours(hours: ScheduleHour[], weekday: number) {
  const ws = hours.filter((h) => h.weekday === weekday).sort((a, b) => a.opens.localeCompare(b.opens));
  return ws.length ? ws.map((w) => `${clockLabel(w.opens)}–${clockLabel(w.closes)}`).join(", ") : "Closed";
}

/** "2026-12-23" → "Dec 23, 2026" */
function prettyDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function todayCentral() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

/** Runs an admin action with a toast, then reloads. */
function useAction(reload: () => unknown) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<{ message: string }>) => {
    setBusy(true);
    try {
      const res = await fn();
      toast.success(res.message);
      await reload();
      return true;
    } catch (err) {
      toast.error(errMsg(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

export function HoursTab() {
  const { data, error, loading, reload } = useAdminLoad((s) => api.admin.hours(s));
  const { busy, run } = useAction(reload);
  const [editingPlace, setEditingPlace] = useState<AdminPlace | "new" | null>(null);
  const [editingSchedule, setEditingSchedule] = useState<AdminSchedule | "new" | null>(null);
  const [addingException, setAddingException] = useState(false);

  if (!data) {
    return (
      <div className="space-y-4">
        <ErrorNote message={error} />
        {!error && <div className="skeleton h-64 w-full rounded-md" />}
      </div>
    );
  }

  const placeName = (id: number) => data.places.find((p) => p.id === id)?.name ?? `Place ${id}`;
  const needsReview = data.sources.filter((s) => s.needs_review);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-2">
          Enter each place&apos;s weekly hours per semester, shorter interim schedules on top, and closures as exceptions.
          Students see the result on <a href="/open" className="font-semibold text-ink underline">/open</a> and in their morning note.
        </p>
        <div className="flex gap-2">
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void run(() => api.admin.testHoursEmail())}>
            <Send className="h-4 w-4" />
            Send me today&apos;s note
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void reload()} disabled={loading} aria-label="Reload">
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </button>
        </div>
      </div>
      <ErrorNote message={error} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Subscribers" value={data.subscribers.active} hint={`${data.subscribers.changes} unusual-only · ${data.subscribers.daily} daily`} />
        <Tile label="Notes sent" value={data.subscribers.sent_today} hint="last 24 hours" />
        <Tile
          label="Push devices"
          value={data.push.devices}
          hint={data.push.enabled ? `${data.push.users} students` : "VAPID keys not set: push is off"}
          tone={data.push.enabled ? undefined : "warn"}
        />
        <Tile label="Pages to review" value={needsReview.length} tone={needsReview.length ? "warn" : "good"} hint="official hours pages that changed" />
      </div>

      <SourcesPanel data={data} busy={busy} run={run} />

      <Panel
        title="Places"
        action={
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingPlace("new")}>
            <Plus className="h-4 w-4" /> Add place
          </button>
        }
      >
        <ul className="divide-y divide-line">
          {data.places.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {p.name} <span className="ml-1 font-mono text-xs text-muted">{p.category}</span>
                </p>
                <p className="truncate text-xs text-muted">
                  {p.location || "No location"} · /{p.slug} · order {p.sort}
                </p>
              </div>
              <StatusDot tone={p.active ? "good" : "idle"} label={p.active ? "shown" : "hidden"} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingPlace(p)}>
                <Pencil className="h-4 w-4" /> Edit
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        title="Weekly schedules"
        action={
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingSchedule("new")} disabled={!data.places.length}>
            <Plus className="h-4 w-4" /> Add schedule
          </button>
        }
      >
        {data.schedules.length ? (
          <ul className="divide-y divide-line">
            {data.schedules.map((s) => (
              <ScheduleRow key={s.id} schedule={s} placeName={placeName(s.place_id)} onEdit={() => setEditingSchedule(s)} busy={busy} run={run} />
            ))}
          </ul>
        ) : (
          <Empty>No schedules yet. Add one per place per semester from the posted hours.</Empty>
        )}
      </Panel>

      <Panel
        title="Closures and special hours"
        action={
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAddingException(true)} disabled={!data.places.length}>
            <CalendarOff className="h-4 w-4" /> Add exception
          </button>
        }
      >
        {data.exceptions.length ? (
          <ul className="divide-y divide-line">
            {data.exceptions.map((e) => (
              <ExceptionRow key={e.id} exception={e} placeName={placeName(e.place_id)} busy={busy} run={run} />
            ))}
          </ul>
        ) : (
          <Empty>No closures entered. Add breaks, holidays and game days here.</Empty>
        )}
      </Panel>

      <Sheet open={editingPlace !== null} title={editingPlace === "new" ? "Add a place" : "Edit place"} onClose={() => setEditingPlace(null)}>
        {editingPlace !== null && (
          <PlaceForm
            place={editingPlace === "new" ? null : editingPlace}
            busy={busy}
            run={run}
            onDone={() => setEditingPlace(null)}
          />
        )}
      </Sheet>
      <Sheet open={editingSchedule !== null} title={editingSchedule === "new" ? "Add a weekly schedule" : "Edit schedule"} onClose={() => setEditingSchedule(null)}>
        {editingSchedule !== null && (
          <ScheduleForm
            schedule={editingSchedule === "new" ? null : editingSchedule}
            places={data.places}
            busy={busy}
            run={run}
            onDone={() => setEditingSchedule(null)}
          />
        )}
      </Sheet>
      <Sheet open={addingException} title="Add a closure or special hours" onClose={() => setAddingException(false)}>
        {addingException && <ExceptionForm places={data.places} onDone={() => setAddingException(false)} reload={reload} />}
      </Sheet>
    </div>
  );
}

type Run = (fn: () => Promise<{ message: string }>) => Promise<boolean>;

function SourcesPanel({ data, busy, run }: { data: AdminHours; busy: boolean; run: Run }) {
  return (
    <Panel title="Official hours pages">
      <ul className="divide-y divide-line">
        {data.sources.map((s) => (
          <li key={s.url} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold hover:underline">
                {s.label} <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <p className="text-xs text-muted">
                checked {formatDateTime(s.checked_at)} · last changed {formatDateTime(s.changed_at)}
                {s.error ? <span className="text-full"> · {s.error}</span> : null}
              </p>
            </div>
            {s.needs_review ? (
              <>
                <StatusDot tone="warn" label="changed" />
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void run(() => api.admin.sourceReviewed(s.url))}>
                  <Check className="h-4 w-4" /> Mark reviewed
                </button>
              </>
            ) : (
              <StatusDot tone="good" label="up to date" />
            )}
          </li>
        ))}
      </ul>
      <p className="border-t border-line px-5 py-3 text-xs text-muted">
        The worker re-reads these every 6 hours and emails the admins when one changes. Eagle Dining&apos;s site can&apos;t be
        read automatically; check it at the start of each semester and before breaks.
      </p>
    </Panel>
  );
}

function ScheduleRow({ schedule: s, placeName, onEdit, busy, run }: { schedule: AdminSchedule; placeName: string; onEdit: () => void; busy: boolean; run: Run }) {
  const [confirm, setConfirm] = useState(false);
  const today = todayCentral();
  const current = s.starts_on <= today && today <= s.ends_on;
  const past = s.ends_on < today;
  return (
    <li className={cn("px-5 py-3.5", past && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold">{placeName}</span>
        <span className="text-sm text-ink-2">{s.label || "Untitled"}</span>
        <span className="font-mono text-xs text-muted">
          {prettyDate(s.starts_on)} – {prettyDate(s.ends_on)}
        </span>
        <StatusDot tone={current ? "good" : past ? "idle" : "warn"} label={current ? "in effect" : past ? "ended" : "upcoming"} />
        <div className="ml-auto flex gap-1">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>
            <Pencil className="h-4 w-4" /> Edit
          </button>
          <button type="button" className="btn btn-ghost btn-sm hover:!bg-full-soft hover:!text-full" onClick={() => setConfirm(true)} aria-label="Delete schedule">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs sm:grid-cols-4 lg:grid-cols-7">
        {WEEK_ORDER.map((wd) => (
          <div key={wd}>
            <dt className="font-semibold text-muted">{DAYS[wd]}</dt>
            <dd className="text-ink-2">{dayHours(s.hours, wd)}</dd>
          </div>
        ))}
      </dl>
      <ConfirmDialog
        open={confirm}
        busy={busy}
        title="Delete this schedule?"
        body={`${placeName}: ${s.label || "untitled"} (${prettyDate(s.starts_on)} – ${prettyDate(s.ends_on)}) and its hours are removed.`}
        confirmLabel="Delete schedule"
        onConfirm={() => void run(() => api.admin.deleteSchedule(s.id)).then(() => setConfirm(false))}
        onClose={() => setConfirm(false)}
      />
    </li>
  );
}

function ExceptionRow({ exception: e, placeName, busy, run }: { exception: AdminException; placeName: string; busy: boolean; run: Run }) {
  const [confirm, setConfirm] = useState(false);
  const past = e.ends_on < todayCentral();
  const range = e.starts_on === e.ends_on ? prettyDate(e.starts_on) : `${prettyDate(e.starts_on)} – ${prettyDate(e.ends_on)}`;
  return (
    <li className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3", past && "opacity-60")}>
      <span className="font-semibold">{placeName}</span>
      <span className="font-mono text-xs text-muted">{range}</span>
      <span className={cn("text-sm", e.closed ? "text-full" : "text-ink-2")}>
        {e.closed ? "Closed" : `${clockLabel(e.opens)}–${clockLabel(e.closes)}`}
      </span>
      {e.note ? <span className="text-sm text-muted">· {e.note}</span> : null}
      <button
        type="button"
        className="btn btn-ghost btn-sm ml-auto hover:!bg-full-soft hover:!text-full"
        onClick={() => setConfirm(true)}
        aria-label="Delete exception"
      >
        <Trash2 className="h-4 w-4" />
      </button>
      <ConfirmDialog
        open={confirm}
        busy={busy}
        title="Delete this exception?"
        body={`${placeName}, ${range}${e.note ? ` (${e.note})` : ""} goes back to its weekly schedule.`}
        confirmLabel="Delete"
        onConfirm={() => void run(() => api.admin.deleteException(e.id)).then(() => setConfirm(false))}
        onClose={() => setConfirm(false)}
      />
    </li>
  );
}

/* ---------- forms ---------- */

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-ink">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

function PlaceForm({ place, busy, run, onDone }: { place: AdminPlace | null; busy: boolean; run: Run; onDone: () => void }) {
  const [p, setP] = useState<Omit<AdminPlace, "id">>(
    place ?? { slug: "", name: "", category: "dining", location: "", source_url: "", sort: 100, active: true },
  );
  const [confirm, setConfirm] = useState(false);
  const set = <K extends keyof typeof p>(k: K, v: (typeof p)[K]) => setP((x) => ({ ...x, [k]: v }));
  const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => (place ? api.admin.updatePlace({ ...p, id: place.id }) : api.admin.createPlace(p))).then((ok) => ok && onDone());
      }}
    >
      <Field label="Name">
        <input
          className="input"
          value={p.name}
          required
          maxLength={80}
          onChange={(e) => {
            const name = e.target.value;
            setP((x) => ({ ...x, name, slug: place || x.slug !== slugify(x.name) ? x.slug : slugify(name) }));
          }}
        />
      </Field>
      <Field label="Slug" hint="lowercase-with-dashes; used in links">
        <input className="input font-mono" value={p.slug} required pattern="[a-z0-9]+(-[a-z0-9]+)*" onChange={(e) => set("slug", e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Category">
          <select className="input" value={p.category} onChange={(e) => set("category", e.target.value as PlaceCategory)}>
            <option value="rec">Campus Rec</option>
            <option value="dining">Dining</option>
          </select>
        </Field>
        <Field label="Order" hint="lower shows first">
          <input className="input" type="number" value={p.sort} onChange={(e) => set("sort", Number(e.target.value) || 0)} />
        </Field>
      </div>
      <Field label="Location" hint="building, shown under the name">
        <input className="input" value={p.location} onChange={(e) => set("location", e.target.value)} />
      </Field>
      <Field label="Official hours link" hint="where students can double-check">
        <input className="input" type="url" placeholder="https://" value={p.source_url} onChange={(e) => set("source_url", e.target.value)} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={p.active} onChange={(e) => set("active", e.target.checked)} />
        Show on the site and in alerts
      </label>
      <div className="flex gap-2 border-t border-line pt-4">
        <button type="submit" className="btn btn-accent" disabled={busy}>
          Save
        </button>
        {place ? (
          <button type="button" className="btn btn-ghost ml-auto hover:!bg-full-soft hover:!text-full" onClick={() => setConfirm(true)}>
            <Trash2 className="h-4 w-4" /> Delete
          </button>
        ) : null}
      </div>
      {place ? (
        <ConfirmDialog
          open={confirm}
          busy={busy}
          title={`Delete ${place.name}?`}
          body="Its schedules and exceptions go with it. To take it off the site for now, uncheck “Show” instead."
          confirmLabel="Delete place"
          onConfirm={() => void run(() => api.admin.deletePlace(place.id)).then((ok) => ok && onDone())}
          onClose={() => setConfirm(false)}
        />
      ) : null}
    </form>
  );
}

type DayWindows = { opens: string; closes: string }[];

function ScheduleForm({
  schedule,
  places,
  busy,
  run,
  onDone,
}: {
  schedule: AdminSchedule | null;
  places: AdminPlace[];
  busy: boolean;
  run: Run;
  onDone: () => void;
}) {
  const [placeId, setPlaceId] = useState(schedule?.place_id ?? places[0]?.id ?? 0);
  const [label, setLabel] = useState(schedule?.label ?? "");
  const [startsOn, setStartsOn] = useState(schedule?.starts_on ?? "");
  const [endsOn, setEndsOn] = useState(schedule?.ends_on ?? "");
  const [days, setDays] = useState<DayWindows[]>(() =>
    DAYS.map((_, wd) => (schedule?.hours ?? []).filter((h) => h.weekday === wd).map((h) => ({ opens: h.opens, closes: h.closes }))),
  );

  const setDay = (wd: number, ws: DayWindows) => setDays((d) => d.map((x, i) => (i === wd ? ws : x)));
  const copyMonday = () => setDays((d) => d.map((x, i) => (i >= 1 && i <= 5 ? d[1].map((w) => ({ ...w })) : x)));

  const hours = useMemo<ScheduleHour[]>(
    () => days.flatMap((ws, wd) => ws.filter((w) => w.opens && w.closes).map((w) => ({ weekday: wd, ...w }))),
    [days],
  );

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const body = { place_id: placeId, label, starts_on: startsOn, ends_on: endsOn, hours };
        void run(() => (schedule ? api.admin.updateSchedule({ ...body, id: schedule.id }) : api.admin.createSchedule(body))).then(
          (ok) => ok && onDone(),
        );
      }}
    >
      <Field label="Place">
        <select className="input" value={placeId} onChange={(e) => setPlaceId(Number(e.target.value))}>
          {places.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Label" hint="e.g. Spring 2027, or Winter interim">
        <input className="input" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="From">
          <input className="input" type="date" required value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
        </Field>
        <Field label="Through">
          <input className="input" type="date" required value={endsOn} min={startsOn} onChange={(e) => setEndsOn(e.target.value)} />
        </Field>
      </div>
      <p className="text-xs text-muted">
        A shorter schedule inside a longer one (an interim week inside the semester) takes over for its dates; the longer one
        counts as &ldquo;usual,&rdquo; so the difference triggers alerts. A closing time earlier than the opening means after midnight.
      </p>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-ink">Hours</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={copyMonday}>
            <Copy className="h-4 w-4" /> Copy Monday to Tue–Fri
          </button>
        </div>
        {WEEK_ORDER.map((wd) => (
          <div key={wd} className="flex items-start gap-3 rounded-md border border-line bg-surface px-3 py-2">
            <span className="w-10 pt-2 text-sm font-semibold">{DAYS[wd]}</span>
            <div className="flex-1 space-y-1.5">
              {days[wd].length === 0 ? <p className="pt-2 text-sm text-full">Closed</p> : null}
              {days[wd].map((w, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    className="input !h-9 !w-auto"
                    type="time"
                    required
                    value={w.opens}
                    aria-label={`${DAYS[wd]} opens`}
                    onChange={(e) => setDay(wd, days[wd].map((x, j) => (j === i ? { ...x, opens: e.target.value } : x)))}
                  />
                  <span className="text-muted">to</span>
                  <input
                    className="input !h-9 !w-auto"
                    type="time"
                    required
                    value={w.closes}
                    aria-label={`${DAYS[wd]} closes`}
                    onChange={(e) => setDay(wd, days[wd].map((x, j) => (j === i ? { ...x, closes: e.target.value } : x)))}
                  />
                  <button
                    type="button"
                    className="rounded p-1.5 text-muted hover:bg-subtle hover:text-ink"
                    aria-label="Remove window"
                    onClick={() => setDay(wd, days[wd].filter((_, j) => j !== i))}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setDay(wd, [...days[wd], days[wd].length ? { opens: "", closes: "" } : { opens: "06:00", closes: "22:00" }])}
            >
              <Plus className="h-4 w-4" /> {days[wd].length ? "Window" : "Open"}
            </button>
          </div>
        ))}
      </div>

      <div className="border-t border-line pt-4">
        <button type="submit" className="btn btn-accent" disabled={busy || !placeId}>
          Save schedule
        </button>
      </div>
    </form>
  );
}

function ExceptionForm({ places, onDone, reload }: { places: AdminPlace[]; onDone: () => void; reload: () => unknown }) {
  const [placeIds, setPlaceIds] = useState<number[]>([]);
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [closed, setClosed] = useState(true);
  const [opens, setOpens] = useState("09:00");
  const [closes, setCloses] = useState("17:00");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const toggle = (id: number) => setPlaceIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const save = async () => {
    setBusy(true);
    let saved = 0;
    try {
      // one row per place, so each can be removed on its own later
      for (const place_id of placeIds) {
        await api.admin.createException({ place_id, starts_on: startsOn, ends_on: endsOn || startsOn, closed, opens, closes, note });
        saved++;
      }
      toast.success(`Saved for ${saved} place${saved === 1 ? "" : "s"}`);
      onDone();
    } catch (err) {
      toast.error(saved ? `Saved ${saved}, then: ${errMsg(err)}` : errMsg(err));
    } finally {
      setBusy(false);
      await reload();
    }
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <fieldset>
        <legend className="text-sm font-semibold text-ink">Places</legend>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {places.map((p) => (
            <button key={p.id} type="button" className="chip !h-8" aria-pressed={placeIds.includes(p.id)} onClick={() => toggle(p.id)}>
              {p.name}
            </button>
          ))}
          <button type="button" className="chip !h-8" onClick={() => setPlaceIds(places.map((p) => p.id))}>
            All
          </button>
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-4">
        <Field label="From">
          <input className="input" type="date" required value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
        </Field>
        <Field label="Through" hint="leave empty for one day">
          <input className="input" type="date" value={endsOn} min={startsOn} onChange={(e) => setEndsOn(e.target.value)} />
        </Field>
      </div>
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="radio" checked={closed} onChange={() => setClosed(true)} /> Closed
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={!closed} onChange={() => setClosed(false)} /> Special hours
        </label>
      </div>
      {!closed && (
        <div className="flex items-center gap-2">
          <input className="input !w-auto" type="time" required value={opens} onChange={(e) => setOpens(e.target.value)} aria-label="Opens" />
          <span className="text-muted">to</span>
          <input className="input !w-auto" type="time" required value={closes} onChange={(e) => setCloses(e.target.value)} aria-label="Closes" />
        </div>
      )}
      <Field label="Note" hint="shown to students, e.g. Winter break, Homecoming game day">
        <input className="input" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="border-t border-line pt-4">
        <button type="submit" className="btn btn-accent" disabled={busy || placeIds.length === 0 || !startsOn}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
