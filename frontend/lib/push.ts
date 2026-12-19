import { api } from "@/lib/api";

/** Why this browser can't take notifications, or null if it can. */
export function pushUnsupportedReason(): string | null {
  if (typeof window === "undefined") return "Not in a browser";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    // iPhone/iPad Safari only offers push to sites added to the Home Screen
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
    return ios
      ? "On iPhone, tap Share → Add to Home Screen, then open Ping My Nest from there to turn on notifications."
      : "This browser doesn't support notifications.";
  }
  return null;
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return existing;
  await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  return navigator.serviceWorker.ready;
}

/** This device's current push subscription, if notifications are on. */
export async function currentPushSubscription(): Promise<PushSubscription | null> {
  if (pushUnsupportedReason()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/**
 * Asks for permission, subscribes this device, and saves it with the API.
 * Throws with a message fit to show the student.
 */
export async function enablePush(): Promise<void> {
  const reason = pushUnsupportedReason();
  if (reason) throw new Error(reason);
  const key = await api.pushKey();
  if (!key.enabled || !key.public_key) throw new Error("Notifications aren't set up on the server yet.");

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error(
      permission === "denied"
        ? "Notifications are blocked for this site. Allow them in your browser's site settings, then try again."
        : "Notifications weren't allowed.",
    );
  }
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key.public_key),
    });
  }
  await api.pushSubscribe(sub.toJSON());
}

/** Unsubscribes this device and forgets it on the server. */
export async function disablePush(): Promise<void> {
  const sub = await currentPushSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  await api.pushUnsubscribe(endpoint);
}
