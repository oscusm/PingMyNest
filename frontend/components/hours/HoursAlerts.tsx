"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Bell, BellOff, Mail, Smartphone } from "lucide-react";
import { usePingApi } from "@/hooks/usePingApi";
import { api, type BoardPlace, type HoursMode, type HoursSubscription } from "@/lib/api";
import { currentPushSubscription, disablePush, enablePush, pushUnsupportedReason } from "@/lib/push";
import { cn } from "@/lib/cn";

/** 5:00 AM to 11:00 AM every half hour, then a few evening-before-style options. */
const TIMES = (() => {
  const out: { value: string; label: string }[] = [];
  for (let m = 5 * 60; m <= 11 * 60; m += 30) {
    const h = Math.floor(m / 60);
    const mm = m % 60;
    const value = `${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    out.push({ value, label: `${h > 12 ? h - 12 : h}:${String(mm).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}` });
  }
  return out;
})();

function errMsg(err: unknown) {
  return err instanceof Error ? err.message : "Something went wrong";
}

/**
 * The morning heads-up: which places, when, how often, and where it goes.
 * Lives at /open#alerts.
 */
export function HoursAlerts({ places }: { places: BoardPlace[] }) {
  const { sessionChecked, user } = usePingApi();

  return (
    <section id="alerts" className="mt-16 scroll-mt-24" aria-labelledby="alerts-title">
      <h2 id="alerts-title" className="text-3xl text-ink">
        Get pinged in the morning
      </h2>
      <p className="mt-2 max-w-2xl text-muted">
        One note at the time you pick, about only the places you care about. By default it only comes when something&apos;s
        off (a break, a holiday closure, game-day hours), so it never turns into noise.
      </p>
      <div className="card mt-6 p-5 sm:p-6">
        {!sessionChecked ? (
          <div className="skeleton h-40 w-full rounded" />
        ) : !user ? (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-ink-2">Sign in with your email to turn on morning alerts. It&apos;s the same account as seat alerts.</p>
            <Link href="/signup" className="btn btn-accent shrink-0">
              <Bell className="h-4 w-4" aria-hidden />
              Sign in to get alerts
            </Link>
          </div>
        ) : (
          <AlertsForm places={places} email={user.email} />
        )}
      </div>
    </section>
  );
}

function AlertsForm({ places, email }: { places: BoardPlace[]; email: string }) {
  const [sub, setSub] = useState<HoursSubscription | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [placeIds, setPlaceIds] = useState<number[]>([]);
  const [sendAt, setSendAt] = useState("06:00");
  const [mode, setMode] = useState<HoursMode>("changes");
  const [byEmail, setByEmail] = useState(true);
  const [byPush, setByPush] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deviceOn, setDeviceOn] = useState(false);
  const [deviceBusy, setDeviceBusy] = useState(false);
  // only rendered in the browser, after the session check
  const [pushNote] = useState<string | null>(() => pushUnsupportedReason());
  // the board refreshes every minute; read the latest places without
  // re-running the load (which would wipe unsaved edits)
  const placesRef = useRef(places);
  useEffect(() => {
    placesRef.current = places;
  });

  useEffect(() => {
    const controller = new AbortController();
    api
      .hoursSubscription(controller.signal)
      .then((s) => {
        setSub(s);
        setPlaceIds(s.subscribed ? s.place_ids : placesRef.current.map((p) => p.id));
        setSendAt(s.send_at);
        setMode(s.mode);
        setByEmail(s.by_email);
        setByPush(s.by_push);
      })
      .catch((err) => {
        if (!(err instanceof DOMException && err.name === "AbortError")) setLoadError(errMsg(err));
      });
    void currentPushSubscription().then((s) => setDeviceOn(Boolean(s)));
    return () => controller.abort();
  }, []);

  if (loadError) return <p className="text-full">{loadError}</p>;
  if (!sub) return <div className="skeleton h-40 w-full rounded" />;

  const on = sub.subscribed && sub.active;
  // a time outside the list (set some other way) still shows
  const times = TIMES.some((t) => t.value === sendAt) ? TIMES : [{ value: sendAt, label: sendAt }, ...TIMES];

  const toggle = (id: number) =>
    setPlaceIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const save = async (active = true) => {
    setSaving(true);
    try {
      const next = await api.saveHoursSubscription({ place_ids: placeIds, send_at: sendAt, mode, by_email: byEmail, by_push: byPush, active });
      setSub(next);
      toast.success(active ? "Morning alerts saved" : "Morning alerts paused");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const turnOnDevice = async () => {
    setDeviceBusy(true);
    try {
      await enablePush();
      setDeviceOn(true);
      setByPush(true);
      toast.success("Notifications on for this device");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setDeviceBusy(false);
    }
  };

  const turnOffDevice = async () => {
    setDeviceBusy(true);
    try {
      await disablePush();
      setDeviceOn(false);
      toast.success("Notifications off for this device");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setDeviceBusy(false);
    }
  };

  const testDevice = async () => {
    try {
      const res = await api.pushTest();
      toast.success(res.message);
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        void save(true);
      }}
    >
      <p className={cn("text-sm font-semibold", on ? "text-open" : "text-muted")}>
        {on ? "Morning alerts are on." : sub.subscribed ? "Morning alerts are paused." : "Morning alerts are off."}
      </p>

      <fieldset>
        <legend className="font-semibold text-ink">Places</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {places.map((p) => (
            <button
              key={p.id}
              type="button"
              className="chip"
              aria-pressed={placeIds.includes(p.id)}
              onClick={() => toggle(p.id)}
            >
              {p.name}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-6 sm:grid-cols-2">
        <label className="block">
          <span className="font-semibold text-ink">Send at</span>
          <select value={sendAt} onChange={(e) => setSendAt(e.target.value)} className="input mt-2">
            {times.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label} (Central)
              </option>
            ))}
          </select>
        </label>

        <fieldset>
          <legend className="font-semibold text-ink">How often</legend>
          <div className="mt-2 space-y-2 text-sm">
            <label className="flex items-start gap-2">
              <input type="radio" name="mode" checked={mode === "changes"} onChange={() => setMode("changes")} className="mt-1" />
              <span>
                <span className="font-medium text-ink">Only when hours are unusual</span>
                <span className="block text-muted">Breaks, closures, game days. Recommended.</span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="mode" checked={mode === "daily"} onChange={() => setMode("daily")} className="mt-1" />
              <span>
                <span className="font-medium text-ink">Every day</span>
                <span className="block text-muted">Today&apos;s hours each morning.</span>
              </span>
            </label>
          </div>
        </fieldset>
      </div>

      <fieldset>
        <legend className="font-semibold text-ink">Send it by</legend>
        <div className="mt-2 space-y-3 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={byEmail} onChange={(e) => setByEmail(e.target.checked)} />
            <Mail className="h-4 w-4 text-muted" aria-hidden />
            Email to <span className="font-medium text-ink">{email}</span>
          </label>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={byPush}
                onChange={(e) => setByPush(e.target.checked)}
                disabled={!deviceOn && sub.devices === 0}
              />
              <Smartphone className="h-4 w-4 text-muted" aria-hidden />
              Phone or browser notification
              {sub.devices > 0 ? (
                <span className="text-muted">
                  ({sub.devices} device{sub.devices === 1 ? "" : "s"})
                </span>
              ) : null}
            </label>
            {pushNote ? null : deviceOn ? (
              <>
                <button type="button" className="btn btn-ghost btn-sm" disabled={deviceBusy} onClick={() => void testDevice()}>
                  Send a test
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={deviceBusy} onClick={() => void turnOffDevice()}>
                  <BellOff className="h-4 w-4" aria-hidden />
                  Off on this device
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-secondary btn-sm" disabled={deviceBusy} onClick={() => void turnOnDevice()}>
                <Bell className="h-4 w-4" aria-hidden />
                Turn on for this device
              </button>
            )}
          </div>
          {pushNote ? <p className="text-muted">{pushNote}</p> : null}
          {deviceOn ? <p className="text-muted">Seat alerts for classes you watch also come to this device.</p> : null}
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-2 border-t border-line pt-5">
        <button type="submit" className="btn btn-accent" disabled={saving || placeIds.length === 0 || (!byEmail && !byPush)}>
          {saving ? "Saving…" : on ? "Save changes" : "Turn on morning alerts"}
        </button>
        {on ? (
          <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => void save(false)}>
            Pause
          </button>
        ) : null}
      </div>
    </form>
  );
}
