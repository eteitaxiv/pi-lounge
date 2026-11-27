// Minimal service worker: makes the app installable; network-first passthrough.
// No offline caching by design — the server is on the tailnet and live data
// must never go stale.
self.addEventListener("install", (e) => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  // Default browser behavior; registered only for installability + future
  // "finished while you were away" notifications.
});
