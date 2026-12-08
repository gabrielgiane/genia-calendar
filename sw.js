const CACHE_NAME = "genia-calendar-v2";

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
  const scopeUrl = new URL(self.registration.scope);
  let target = new URL("./", self.registration.scope).href;
  const rawUrl = event.notification.data && event.notification.data.url;

  if (typeof rawUrl === "string") {
    try {
      const parsed = new URL(rawUrl, self.registration.scope);
      const isInsideApp = parsed.origin === scopeUrl.origin &&
        parsed.pathname.startsWith(scopeUrl.pathname);
      const isWhatsApp = parsed.protocol === "https:" &&
        parsed.hostname === "wa.me";
      if (isInsideApp || isWhatsApp) target = parsed.href;
    } catch {}
  }

  event.waitUntil((async () => {
    if (target.startsWith(scopeUrl.origin + scopeUrl.pathname)) {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (client.url.startsWith(scopeUrl.origin + scopeUrl.pathname)) {
          if ("navigate" in client) await client.navigate(target);
          await client.focus();
          return;
        }
      }
    }
    await self.clients.openWindow(target);
  })());
});
