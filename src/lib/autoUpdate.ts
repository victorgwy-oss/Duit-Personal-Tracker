import { registerSW } from 'virtual:pwa-register'

// Keep every device on the latest build. A stale cached build once re-posted
// old data (Sep 2026), and new features otherwise only appear after a second
// full reopen.
//
// - Checks for a new version on open, whenever the app comes back to the
//   foreground, and every 15 minutes while it stays open.
// - When one is ready it reloads into it, but never while the user is busy:
//   a sheet is open or a text field has focus. It waits until they're done.
//   Saved entries are already in IndexedDB / the sync queue, so a reload
//   loses nothing that was saved.

const CHECK_EVERY_MS = 15 * 60_000

export function isBusy(): boolean {
  const a = document.activeElement as HTMLElement | null
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable)) {
    return true
  }
  return document.querySelector('[data-sheet]') != null
}

export function startAutoUpdate(): void {
  if (!('serviceWorker' in navigator)) return
  let pending = false
  let applying = false

  const apply = () => {
    if (!pending || applying || isBusy()) return
    applying = true
    void updateSW(true)
  }

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      pending = true
      apply()
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return
      const check = () => {
        if (navigator.onLine) reg.update().catch(() => {})
      }
      setInterval(check, CHECK_EVERY_MS)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
    },
  })

  // Retry soon after the user finishes what they were doing.
  setInterval(apply, 3000)
}
