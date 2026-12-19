// Fasting alerts via web push. This phone subscribes with the browser's push
// service and saves the subscription in Supabase; the fast-push Edge Function
// reads running fasts and sends an alert at each new phase and at the goal.

import { supabase } from './supabase'

// Public half of the VAPID key pair (the private half lives only in Supabase).
export const VAPID_PUBLIC_KEY =
  'BEtZ3B22VGAVRcDyiKjXXITHLvTE_LyabEocfI3-SZjZBNXSR1qo1B5JUDxB8QtbbJb2UA9RKzFXoC6cqrns4iI'

export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4)
  const raw = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 8000)),
  ])
  if (!reg) throw new Error('The app isn’t fully installed yet. Reopen it and try again.')
  return reg
}

// True when this phone is subscribed and notifications are allowed.
export async function alertsOn(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== 'granted') return false
  const reg = await navigator.serviceWorker.getRegistration()
  return !!(reg && (await reg.pushManager.getSubscription()))
}

export async function enableFastAlerts(): Promise<void> {
  if (!pushSupported()) throw new Error('This browser can’t show alerts. Open ViGor from your home screen in Chrome.')
  if (!supabase) throw new Error('Sign in to turn on alerts.')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') {
    throw new Error(
      perm === 'denied'
        ? 'Notifications are blocked for ViGor. Allow them in Android Settings → Apps → ViGor → Notifications, then try again.'
        : 'Notifications weren’t allowed.',
    )
  }
  const reg = await registration()
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }))
  const json = sub.toJSON()
  const { data } = await supabase.auth.getUser()
  if (!data.user) throw new Error('Sign in to turn on alerts.')
  const { error } = await supabase.from('push_subscriptions').upsert({
    user_id: data.user.id,
    endpoint: sub.endpoint,
    p256dh: json.keys?.p256dh,
    auth: json.keys?.auth,
    updated_at: Date.now(),
  })
  if (error) {
    await sub.unsubscribe().catch(() => {})
    if (/push_subscriptions|schema cache|does not exist/i.test(error.message)) {
      throw new Error('Alerts aren’t set up on the server yet (Supabase step still to do).')
    }
    throw new Error(error.message)
  }
}

export async function disableFastAlerts(): Promise<void> {
  if (!pushSupported()) return
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = reg && (await reg.pushManager.getSubscription())
  if (!sub) return
  if (supabase) await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}
