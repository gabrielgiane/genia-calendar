const CACHE_NAME = "genia-calendar-v5";

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("genia-calendar-") && key !== CACHE_NAME).map(key => caches.delete(key)));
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
    icon: "./file_000000007e2c8210896ac2b03d372209.png",
    badge: "./file_000000007e2c8210896ac2b03d372209.png",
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
          try {
            await client.focus();
            if ("navigate" in client) {
              const navigated = await client.navigate(target);
              if (navigated) return;
            }
          } catch (error) {
            console.warn("Genia: apertura notifica nella finestra esistente non riuscita", error);
          }
        }
      }
    }
    await self.clients.openWindow(target);
  })());
});