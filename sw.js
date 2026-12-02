const CACHE_NAME = "genia-calendar-v1";

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    await self.clients.claim();
  })());
});

self.addEventListener("push", event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "" };
  }
  const title = payload.title || "Genia Calendar";
  const options = {
    body: payload.body || "Hai un nuovo promemoria.",
    icon: "./icon.svg",
    badge: "./icon.svg",
    tag: payload.tag || "genia-notification",
    renotify: false,
    data: { url: payload.url || "./" }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const rawUrl = event.notification.data && event.notification.data.url;
  let target = new URL("./", self.location.origin).href;
  if (typeof rawUrl === "string") {
    try {
      const parsed = new URL(rawUrl, self.location.origin);
      if (parsed.origin === self.location.origin || parsed.hostname === "wa.me") target = parsed.href;
    } catch {}
  }
  event.waitUntil((async () => {
    if (target.startsWith(self.location.origin)) {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if ("focus" in client) {
          if ("navigate" in client) await client.navigate(target);
          await client.focus();
          return;
        }
      }
    }
    await self.clients.openWindow(target);
  })());
});
