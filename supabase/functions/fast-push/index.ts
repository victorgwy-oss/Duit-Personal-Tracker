// ViGor fasting alerts. Called once a minute by pg_cron (see migration 0010).
// Finds running fasts that just reached a new phase or their goal and sends a
// web push to each phone that turned alerts on. Every alert is claimed in
// fast_push_log first, so it goes out at most once however often this runs.
//
// Setup (Supabase dashboard): Edge Functions → new function "fast-push" → paste
// this file → Deploy; turn OFF "Enforce JWT verification" for it; add the secret
// VAPID_PRIVATE_KEY. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided.

import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const VAPID_PUBLIC_KEY =
  'BEtZ3B22VGAVRcDyiKjXXITHLvTE_LyabEocfI3-SZjZBNXSR1qo1B5JUDxB8QtbbJb2UA9RKzFXoC6cqrns4iI'
const CONTACT = 'https://duit-personal-tracker.pages.dev'

const HOUR = 3_600_000
// Only announce something that happened in the last 30 minutes: a fast logged
// late (or a start time moved earlier) doesn't fire a burst of old alerts.
const WINDOW_MS = 30 * 60_000

// Same phases as src/lib/fasting.ts (the start of each, in hours).
const PHASES: [number, string, string][] = [
  [4, '📉', 'Blood sugar settling'],
  [12, '🔥', 'Fat burning ramps up'],
  [18, '⚡', 'Ketosis'],
  [24, '🪫', 'Glycogen running out'],
  [48, '✨', 'Deep ketosis'],
  [72, '🌱', 'Prolonged fast'],
]

const fmt = (h: number) => String(Math.round(h * 10) / 10)

interface Due {
  fast_id: string
  user_id: string
  kind: string
  title: string
  body: string
}

export function dueAlerts(
  fasts: { id: string; user_id: string; start_at: number | string; goal_hours: number | string }[],
  now: number,
): Due[] {
  const out: Due[] = []
  for (const f of fasts) {
    const start = Number(f.start_at)
    const goal = Number(f.goal_hours)
    const events: { at: number; kind: string; title: string; body: string }[] = []
    if (goal > 0) {
      events.push({
        at: start + goal * HOUR,
        kind: 'goal',
        title: `🎯 ${fmt(goal)} h goal reached`,
        body: 'Nice work. End your fast whenever you’re ready, or keep going.',
      })
    }
    for (const [h, icon, name] of PHASES) {
      if (Math.abs(h - goal) < 1e-9) continue // the goal alert covers it
      events.push({
        at: start + h * HOUR,
        kind: `phase:${h}`,
        title: `${icon} ${name}`,
        body: goal > h ? `${h} h into your fast · ${fmt(goal - h)} h to your goal` : `${h} h into your fast`,
      })
    }
    for (const e of events) {
      if (e.at <= now && e.at > now - WINDOW_MS) {
        out.push({ fast_id: f.id, user_id: f.user_id, kind: e.kind, title: e.title, body: e.body })
      }
    }
  }
  return out
}

Deno.serve(async () => {
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  if (!privateKey) return new Response('VAPID_PRIVATE_KEY is not set', { status: 500 })
  webpush.setVapidDetails(CONTACT, VAPID_PUBLIC_KEY, privateKey.trim())

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  const now = Date.now()

  const { data: fasts, error } = await db
    .from('fasts')
    .select('id,user_id,start_at,goal_hours')
    .is('end_at', null)
    .eq('deleted', false)
    .gt('start_at', now - 8 * 24 * HOUR)
  if (error) return new Response(error.message, { status: 500 })

  const due = dueAlerts(fasts ?? [], now)
  if (due.length === 0) return new Response('ok: nothing due')

  // Claim first: only rows actually inserted now are sent.
  const { data: claimed, error: claimErr } = await db
    .from('fast_push_log')
    .upsert(
      due.map((d) => ({ fast_id: d.fast_id, kind: d.kind })),
      { onConflict: 'fast_id,kind', ignoreDuplicates: true },
    )
    .select('fast_id,kind')
  if (claimErr) return new Response(claimErr.message, { status: 500 })
  const claimedKeys = new Set((claimed ?? []).map((c) => `${c.fast_id}|${c.kind}`))
  const toSend = due.filter((d) => claimedKeys.has(`${d.fast_id}|${d.kind}`))
  if (toSend.length === 0) return new Response('ok: already sent')

  const users = [...new Set(toSend.map((d) => d.user_id))]
  const { data: subs, error: subErr } = await db
    .from('push_subscriptions')
    .select('user_id,endpoint,p256dh,auth')
    .in('user_id', users)
  if (subErr) return new Response(subErr.message, { status: 500 })

  let sent = 0
  for (const d of toSend) {
    for (const s of (subs ?? []).filter((x) => x.user_id === d.user_id)) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title: d.title, body: d.body, tag: `fast-${d.fast_id}` }),
          { TTL: 3600, urgency: 'high' },
        )
        sent++
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode
        // The phone unsubscribed or the app was uninstalled: forget it.
        if (code === 404 || code === 410) {
          await db.from('push_subscriptions').delete().eq('user_id', s.user_id).eq('endpoint', s.endpoint)
        } else {
          console.error('push failed', code, (e as Error).message)
        }
      }
    }
  }
  return new Response(`ok: sent ${sent}`)
})
