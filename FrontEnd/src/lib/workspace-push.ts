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

// A workspace member has a distinct user id. Never infer opt-in from browser
// permission alone: another member can use the same Android browser.
const preference = (user: string) => "deer:push:" + user;
export function pushChoice(user: string) {
  try { return localStorage.getItem(preference(user)); } catch { return null; }
}
function rememberPush(user: string, enabled: boolean) {
  try { localStorage.setItem(preference(user), enabled ? "on" : "off"); } catch {}
}

export async function getRegisteredWorkspacePush(user: string, signal?: AbortSignal) {
  if (!supportsWorkspacePush() || Notification.permission !== "granted" || signal?.aborted) return null;
  const subscription = await getWorkspacePushSubscription();
  if (!subscription || signal?.aborted) return null;
  const { data } = await axiosInstance.post<{subscribed: boolean}>(
    "workspace/push/subscription/status", { endpoint: subscription.endpoint }, { signal },
  );
  if (data.subscribed !== true || signal?.aborted) return null;
  // A matching authenticated registration proves the old opt-in belongs to
  // this account. Browser permission or a registration for another user does not.
  if (pushChoice(user) === null) rememberPush(user, true);
  return subscription;
}

export async function restoreCallPush(user: string, signal: AbortSignal) {
  if (!supportsWorkspacePush() || signal.aborted ||
    pushChoice(user) !== "on" || Notification.permission !== "granted") return;
  const { data } = await axiosInstance.get<{publicKey: string | null}>("workspace/push/key", {signal});
  if (!data.publicKey || signal.aborted || pushChoice(user) !== "on") return;
  await enableWorkspacePush(data.publicKey, user, signal);
}

export async function enableWorkspacePush(publicKey: string, user: string, signal?: AbortSignal) {
  const permission = !signal && Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (permission !== "granted") throw new Error("Push permission was not granted");

  await navigator.serviceWorker.register("/workspace-push.js", { scope: "/" });
  const registration = await navigator.serviceWorker.ready;
  const key = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")),
    (character) => character.charCodeAt(0));
  let subscription = await registration.pushManager.getSubscription();
  const previousKey = subscription?.options.applicationServerKey;
  if (subscription && previousKey && (previousKey.byteLength !== key.byteLength ||
    new Uint8Array(previousKey).some((value, index) => value !== key[index]))) {
    await subscription.unsubscribe();
    subscription = null;
  }
  if (signal && (signal.aborted || pushChoice(user) !== "on")) return;
  const existingSubscription = subscription;
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  try {
    if (signal && (signal.aborted || pushChoice(user) !== "on")) return;
    await axiosInstance.put("workspace/push/subscription", subscription.toJSON(), { signal });
    if (!signal) rememberPush(user, true);
  } catch (error) {
    if (!existingSubscription && !signal) await subscription.unsubscribe().catch(() => undefined);
    throw error;
  }
}

export async function disableWorkspacePush(user?: string) {
  if (user) rememberPush(user, false);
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
