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

self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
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
