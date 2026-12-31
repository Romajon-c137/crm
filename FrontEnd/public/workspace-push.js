self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const copy = {
  ru: {
    chat: "Новое сообщение в чате",
    deal: "Новая сделка",
    whatsapp: "Новое сообщение WhatsApp",
  },
  en: {
    chat: "New chat message",
    deal: "New deal",
    whatsapp: "New WhatsApp message",
  },
};

const callId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const stops = new Map();
const stopKey = id => "/.call-stop/" + id;
async function stopped(id) {
  if (stops.get(id) > Date.now()) return true;
  try {
    const response = await (await caches.open("deer-call-stops")).match(stopKey(id));
    return !!response && Number(await response.text()) > Date.now();
  } catch { return false; }
}
async function rememberStop(id, until) {
  stops.set(id, until);
  for (const [key, expiry] of stops) if (expiry <= Date.now()) stops.delete(key);
  try {
    const cache = await caches.open("deer-call-stops");
    await cache.put(stopKey(id), new Response(String(until)));
    for (const key of await cache.keys()) {
      const value = await cache.match(key);
      if (value && Number(await value.text()) <= Date.now()) await cache.delete(key);
    }
  } catch { /* The in-memory stop still protects this worker. */ }
}
async function callPush({ kind, id, until, caller }, handoff = false) {
  if (!callId.test(id) || !Number.isFinite(until) || until <= Date.now()) return;
  const android = /Android/i.test(self.navigator.userAgent || "");
  const tag = "wa-" + id;
  const notices = () => self.registration.getNotifications({ tag });
  const close = async () => { for (const n of await notices()) n.close(); };
  if (kind === "wa-stop") {
    await Promise.all([rememberStop(id, until), close()]);
    return;
  }
  const show = async (audible) => {
    // Android delegates only two-action notifications to its incoming-call service.
    // A visible or suspended tab holding the audio lock must not disable that path.
    if (android) audible = true;
    const existing = await notices();
    if (existing.some(n => !n.data?.quiet)) return;
    if (handoff && (!audible || !existing.length)) return;
    if (await stopped(id) || until <= Date.now()) return;
    const en = self.navigator.language?.startsWith("en");
    // Android's CallService promotes two-action notices to an audible CallStyle.
    const options = audible ? {
      vibrate: [500, 250, 500, 250, 500], renotify: handoff,
      actions: [
        { action: "answer", title: en ? "Answer" : "Принять" },
        { action: "decline", title: en ? "Decline" : "Отклонить" },
      ],
    } : { silent: true };
    await self.registration.showNotification(en ? "WhatsApp · Incoming call" : "WhatsApp · Входящий звонок", {
      tag, body: (handoff ? existing[0]?.body : caller) || "Deer CRM", icon: "/icon-192.png", requireInteraction: true,
      data: { call: id, until, quiet: !audible }, ...options,
    });
    if (await stopped(id) || until <= Date.now()) await close();
    else if (android && self.clients.matchAll) {
      const windows = await self.clients.matchAll({ type: "window" });
      for (const client of windows) client.postMessage({ kind: "wa-ringing", id });
    }
  };
  if (!android && self.navigator.locks) {
    await self.navigator.locks.request("wa-ring-" + id, { ifAvailable: true }, lock => show(!!lock));
  } else await show(true);
}
self.addEventListener("message", event => {
  const data = event.data;
  if (data?.kind === "wa-handoff") event.waitUntil(callPush(data, true));
  if (data?.kind === "wa-stop") event.waitUntil(callPush(data));
});
async function openCall({ call, until }, action) {
  if (!callId.test(call) || !(until > Date.now()) || await stopped(call)) return;
  const lang = self.navigator.language?.startsWith("en") ? "en" : "ru";
  const url = new URL("/" + lang + "/calls", self.location.origin);
  // Only a real notification click can mint a short-lived answer instruction.
  if (action === "answer" || action === "decline") {
    const token = crypto.randomUUID();
    const cache = await caches.open("deer-call-actions");
    for (const request of await cache.keys()) {
      const old = await cache.match(request);
      if (old && (await old.json()).until < Date.now()) await cache.delete(request);
    }
    await cache.put("/.call/" + token, new Response(JSON.stringify({ call, action, until })));
    url.hash = "wa-action=" + token;
  }
  await self.clients.openWindow(url.href);
}

self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    return;
  }
  if (payload?.kind === "wa-call" || payload?.kind === "wa-stop") {
    event.waitUntil(callPush(payload));
    return;
  }
  if (!payload || !["chat", "deal", "whatsapp"].includes(payload.kind) ||
    typeof payload.path !== "string" || !/^\/(?:chat\?channel=|pipeline\/)[\w-]+$/.test(payload.path)) return;

  const locale = self.navigator.language?.startsWith("en") ? "en" : "ru";
  const destination = payload.kind === "whatsapp"
    ? payload.path.replace("/pipeline/", "/chat?deal=")
    : payload.path;
  const url = `/${locale}${destination}`;
  event.waitUntil(self.registration.showNotification(copy[locale][payload.kind], {
    body: "Deer CRM",
    icon: "/icon-192.png",
    tag: `${payload.kind}:${payload.path}`,
    data: { url },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.notification.data?.call) {
    event.waitUntil(openCall(event.notification.data, event.action));
    return;
  }
  const path = event.notification.data?.url;
  if (typeof path !== "string" || !/^\/(?:ru|en)\/(?:chat\?(?:channel|deal)=|pipeline\/)[\w-]+$/.test(path)) return;
  const url = new URL(path, self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const exact = windows.find((client) => client.url === url);
    if (exact) return exact.focus();
    const current = windows.find((client) => client.url.startsWith(self.location.origin + "/"));
    if (current) {
      const next = await current.navigate(url).catch(() => null);
      if (next) return next.focus();
    }
    return self.clients.openWindow(url);
  })());
});
