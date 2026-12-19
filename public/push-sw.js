// Loaded into the app's service worker (vite.config.ts → workbox.importScripts).
// Shows fasting alerts sent by the fast-push Edge Function.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = { title: 'ViGor', body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'ViGor', {
      body: data.body || '',
      tag: data.tag, // a newer alert for the same fast replaces the older one
      renotify: !!data.tag,
      icon: '/pwa-192x192.png',
      badge: '/pwa-64x64.png',
      data: { url: '/?tab=fast' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) {
          c.postMessage({ type: 'open-tab', tab: 'fast' })
          return c.focus()
        }
      }
      return self.clients.openWindow(url)
    }),
  )
})
