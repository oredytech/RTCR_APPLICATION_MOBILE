export type NotificationSetupResult = {
  supported: boolean;
  permission: NotificationPermission | "unsupported";
  workerReady: boolean;
  message: string;
};

import { fetchPushKey, registerPush, removePush } from "./actualites.functions";

const WORKER_URL = "/rtcr-notifications-sw.js";

function keyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

// Abonne le téléphone aux alertes envoyées par le site à chaque article publié.
export async function subscribeToArticles(): Promise<boolean> {
  try {
    if (!("PushManager" in window) || Notification.permission !== "granted") return false;
    if (!(await registerNotificationWorker())) return false;
    const registration = await navigator.serviceWorker.ready;
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(await fetchPushKey()),
      }));
    const json = subscription.toJSON();
    await registerPush({
      data: {
        endpoint: subscription.endpoint,
        keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function unsubscribeFromArticles(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    const { endpoint } = subscription;
    await subscription.unsubscribe();
    await removePush({ data: { endpoint } });
  } catch {
    // Le site retire de lui-même les abonnements expirés.
  }
}

export function getNotificationPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

async function registerNotificationWorker(): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
  try {
    await navigator.serviceWorker.register(WORKER_URL, { scope: "/" });
    await navigator.serviceWorker.ready;
    return true;
  } catch {
    return false;
  }
}

export async function ensureNotificationPermission(): Promise<NotificationSetupResult> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return {
      supported: false,
      permission: "unsupported",
      workerReady: false,
      message: "Ce navigateur ne prend pas en charge les notifications.",
    };
  }

  let permission = Notification.permission;
  if (permission === "default") permission = await Notification.requestPermission();
  const workerReady = permission === "granted" ? await subscribeToArticles() : false;

  return {
    supported: true,
    permission,
    workerReady,
    message:
      permission === "granted"
        ? workerReady
          ? "Alertes activées : vous serez prévenu des nouveaux articles."
          : "Autorisation accordée, mais l'abonnement aux alertes a échoué. Réessayez."
        : permission === "denied"
          ? "Notifications bloquées par le navigateur."
          : "Autorisation en attente.",
  };
}

export function showLocalNotification(title: string, body: string, url = "/") {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  const notification = new Notification(title, {
    body,
    icon: "/icons/maskable-192.png",
    badge: "/icons/icon-192.png",
    tag: "rtcr-local",
    data: { url },
  });
  notification.onclick = () => {
    window.focus();
    window.location.assign(url);
  };
}