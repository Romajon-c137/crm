import { axiosInstance } from "@/lib/api";

export function supportsWorkspacePush() {
  return typeof window !== "undefined" && window.isSecureContext &&
    "serviceWorker" in navigator && "Notification" in window && "PushManager" in window;
}

export async function getWorkspacePushSubscription() {
  if (!supportsWorkspacePush()) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return registration ? registration.pushManager.getSubscription() : null;
}

export async function enableWorkspacePush(publicKey: string) {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Push permission was not granted");

  await navigator.serviceWorker.register("/workspace-push.js", { scope: "/" });
  const registration = await navigator.serviceWorker.ready;
  const key = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")),
    (character) => character.charCodeAt(0));
  let subscription = await registration.pushManager.getSubscription();
  const previousKey = subscription?.options.applicationServerKey;
  if (subscription && previousKey && new Uint8Array(previousKey).some((value, index) => value !== key[index])) {
    await subscription.unsubscribe();
    subscription = null;
  }
  const existingSubscription = subscription;
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  try {
    await axiosInstance.put("workspace/push/subscription", subscription.toJSON());
  } catch (error) {
    if (!existingSubscription) await subscription.unsubscribe().catch(() => undefined);
    throw error;
  }
}

export async function disableWorkspacePush() {
  const subscription = await getWorkspacePushSubscription();
  if (!subscription) return;
  // Remove this browser's subscription even after the API session has expired.
  await Promise.allSettled([
    axiosInstance.delete("workspace/push/subscription", { data: { endpoint: subscription.endpoint }, timeout: 3000 }),
    subscription.unsubscribe(),
  ]);
}

export async function forgetWorkspacePush() {
  const subscription = await getWorkspacePushSubscription();
  await subscription?.unsubscribe();
}
