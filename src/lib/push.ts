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

export type AlertKind = 'fasting' | 'bills'
export interface AlertPrefs {
  fasting: boolean
  bills: boolean
  billsReady: boolean // false until migration 0011 has been run
}

const missingColumn = (msg: string) => /column|schema cache|does not exist/i.test(msg)

async function currentSub(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null
  const reg = await navigator.serviceWorker.getRegistration()
  return reg ? reg.pushManager.getSubscription() : null
}

// What this phone gets alerts for.
export async function getAlertPrefs(): Promise<AlertPrefs> {
  const off = { fasting: false, bills: false, billsReady: true }
  if (!pushSupported() || Notification.permission !== 'granted' || !supabase) return off
  const sub = await currentSub()
  if (!sub) return off
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('fasting,bills')
    .eq('endpoint', sub.endpoint)
    .maybeSingle()
  if (error) {
    // Before migration 0011 there are no per-kind columns: signed up = fasting.
    if (missingColumn(error.message)) return { fasting: true, bills: false, billsReady: false }
    throw new Error(error.message)
  }
  return data ? { fasting: data.fasting !== false, bills: data.bills === true, billsReady: true } : off
}

// Turn one kind of alert on or off for this phone. Returns the new settings.
export async function setAlert(kind: AlertKind, on: boolean, current: AlertPrefs): Promise<AlertPrefs> {
  const next = { ...current, [kind]: on }
  if (!next.fasting && !next.bills) {
    await disableAllAlerts()
    return { ...next, fasting: false, bills: false }
  }
  if (kind === 'bills' && !current.billsReady) {
    throw new Error('Bill reminders need one more Supabase step (migration 0011).')
  }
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
  const existing = await reg.pushManager.getSubscription()
  const sub =
    existing ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }))
  const json = sub.toJSON()
  const { data } = await supabase.auth.getUser()
  if (!data.user) throw new Error('Sign in to turn on alerts.')
  const row: Record<string, unknown> = {
    user_id: data.user.id,
    endpoint: sub.endpoint,
    p256dh: json.keys?.p256dh,
    auth: json.keys?.auth,
    updated_at: Date.now(),
  }
  if (current.billsReady) {
    row.fasting = next.fasting
    row.bills = next.bills
  }
  const { error } = await supabase.from('push_subscriptions').upsert(row)
  if (error) {
    if (!existing) await sub.unsubscribe().catch(() => {})
    if (/push_subscriptions|schema cache|does not exist/i.test(error.message)) {
      throw new Error('Alerts aren’t set up on the server yet (Supabase step still to do).')
    }
    throw new Error(error.message)
  }
  return next
}

export async function disableAllAlerts(): Promise<void> {
  const sub = await currentSub()
  if (!sub) return
  if (supabase) await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}
