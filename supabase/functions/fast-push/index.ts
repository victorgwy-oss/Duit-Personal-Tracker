// ViGor alerts. Called once a minute by pg_cron (see migration 0010).
// 1. Fasting: running fasts that just reached a new phase or their goal.
// 2. Bills (migration 0011): recurring charges due tomorrow (sent 8 pm) and
//    today (sent 9 am), Malaysia time, one combined alert per person.
// Every alert is claimed in a log table first, so it goes out at most once
// however often this runs. Each phone chooses which kinds it wants.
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

// ---------- Bills ----------

const MYT_OFFSET_MS = 8 * HOUR // Malaysia: UTC+8 all year
const EVE_HOUR = 20 // 8 pm the day before
const DAY_HOUR = 9 // 9 am on the day

interface Rule {
  id: string
  user_id: string
  name: string
  amount: number | string
  cadence: 'weekly' | 'monthly' | 'annual'
  day_of_month: number
  start_date: string
  end_date: string | null
  active: boolean
  deleted: boolean
}

// Same as occurrencesInRange in src/lib/recurring.ts, for a single date.
// Dates are plain YYYY-MM-DD handled in UTC, so the server's zone can't shift them.
const ymd = (d: Date) => d.toISOString().slice(0, 10)
const parse = (iso: string) => new Date(iso + 'T00:00:00Z')
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()

export function firesOn(r: Rule, date: string): boolean {
  if (date < r.start_date) return false
  if (r.end_date && date > r.end_date) return false
  const d = parse(date)
  if (r.cadence === 'weekly') return d.getUTCDay() === ((r.day_of_month % 7) + 7) % 7
  if (r.cadence === 'monthly') {
    const day = Math.min(Math.max(r.day_of_month, 1), lastDay(d.getUTCFullYear(), d.getUTCMonth()))
    return d.getUTCDate() === day
  }
  const s = parse(r.start_date) // annual: same month/day as the start date
  if (d.getUTCMonth() !== s.getUTCMonth()) return false
  return d.getUTCDate() === Math.min(s.getUTCDate(), lastDay(d.getUTCFullYear(), d.getUTCMonth()))
}

export function billSlot(now: number): { slot: 'eve' | 'day'; dueDate: string } | null {
  const myt = new Date(now + MYT_OFFSET_MS)
  const h = myt.getUTCHours()
  if (h === EVE_HOUR) {
    myt.setUTCDate(myt.getUTCDate() + 1)
    return { slot: 'eve', dueDate: ymd(myt) }
  }
  if (h === DAY_HOUR) return { slot: 'day', dueDate: ymd(myt) }
  return null
}

const money = (n: number, cur = 'RM') =>
  cur + n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function billAlerts(
  rules: Rule[],
  now: number,
  currencyOf: (userId: string) => string = () => 'RM',
): { user_id: string; slot: 'eve' | 'day'; due_date: string; title: string; body: string }[] {
  const at = billSlot(now)
  if (!at) return []
  const byUser = new Map<string, Rule[]>()
  for (const r of rules) {
    if (r.deleted || !r.active || !(Number(r.amount) > 0) || !firesOn(r, at.dueDate)) continue
    byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r])
  }
  const when = at.slot === 'eve' ? 'tomorrow' : 'today'
  const icon = at.slot === 'eve' ? '💳' : '📅'
  return [...byUser.entries()].map(([user_id, rs]) => {
    const cur = currencyOf(user_id)
    rs.sort((a, b) => Number(b.amount) - Number(a.amount))
    const total = rs.reduce((t, r) => t + Number(r.amount), 0)
    return rs.length === 1
      ? { user_id, slot: at.slot, due_date: at.dueDate, title: `${icon} Due ${when}: ${rs[0].name}`, body: `${money(total, cur)} · ${rs[0].cadence}` }
      : {
          user_id,
          slot: at.slot,
          due_date: at.dueDate,
          title: `${icon} ${rs.length} charges due ${when} · ${money(total, cur)}`,
          body: rs.map((r) => `${r.name} ${money(Number(r.amount), cur)}`).join(' · '),
        }
  })
}

// ---------- Sending ----------

interface Sub {
  user_id: string
  endpoint: string
  p256dh: string
  auth: string
  fasting?: boolean // missing before migration 0011 = fasting on
  bills?: boolean // missing before migration 0011 = bills off
}

Deno.serve(async () => {
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  if (!privateKey) return new Response('VAPID_PRIVATE_KEY is not set', { status: 500 })
  webpush.setVapidDetails(CONTACT, VAPID_PUBLIC_KEY, privateKey.trim())

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  const now = Date.now()

  const report: string[] = []

  async function send(sub: Sub, payload: Record<string, string>): Promise<boolean> {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
        { TTL: 3600, urgency: 'high' },
      )
      return true
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode
      // The phone unsubscribed or the app was uninstalled: forget it.
      if (code === 404 || code === 410) {
        await db.from('push_subscriptions').delete().eq('user_id', sub.user_id).eq('endpoint', sub.endpoint)
      } else {
        console.error('push failed', code, (e as Error).message)
      }
      return false
    }
  }

  async function subsFor(users: string[]): Promise<Sub[]> {
    if (users.length === 0) return []
    const { data, error } = await db.from('push_subscriptions').select('*').in('user_id', users)
    if (error) throw new Error(error.message)
    return (data ?? []) as Sub[]
  }

  // ---- 1. Fasting ----
  try {
    const { data: fasts, error } = await db
      .from('fasts')
      .select('id,user_id,start_at,goal_hours')
      .is('end_at', null)
      .eq('deleted', false)
      .gt('start_at', now - 8 * 24 * HOUR)
    if (error) throw new Error(error.message)
    const due = dueAlerts(fasts ?? [], now)
    let sent = 0
    if (due.length) {
      // Claim first: only rows actually inserted now are sent.
      const { data: claimed, error: claimErr } = await db
        .from('fast_push_log')
        .upsert(
          due.map((d) => ({ fast_id: d.fast_id, kind: d.kind })),
          { onConflict: 'fast_id,kind', ignoreDuplicates: true },
        )
        .select('fast_id,kind')
      if (claimErr) throw new Error(claimErr.message)
      const keys = new Set(((claimed ?? []) as { fast_id: string; kind: string }[]).map((c) => `${c.fast_id}|${c.kind}`))
      const toSend = due.filter((d) => keys.has(`${d.fast_id}|${d.kind}`))
      const subs = (await subsFor([...new Set(toSend.map((d) => d.user_id))])).filter((x) => x.fasting !== false)
      for (const d of toSend) {
        for (const sub of subs.filter((x) => x.user_id === d.user_id)) {
          if (await send(sub, { title: d.title, body: d.body, tag: `fast-${d.fast_id}`, tab: 'fast' })) sent++
        }
      }
    }
    report.push(`fasting: ${due.length} due, ${sent} sent`)
  } catch (e) {
    report.push(`fasting error: ${(e as Error).message}`)
  }

  // ---- 2. Bills ----
  try {
    if (billSlot(now)) {
      const { data: rules, error } = await db
        .from('recurring_rules')
        .select('id,user_id,name,amount,cadence,day_of_month,start_date,end_date,active,deleted')
        .eq('deleted', false)
        .eq('active', true)
      if (error) throw new Error(error.message)
      const { data: settings } = await db.from('settings').select('user_id,currency')
      const cur = new Map<string, string>(((settings ?? []) as { user_id: string; currency: string | null }[]).map((x) => [x.user_id, x.currency || 'RM']))
      const due = billAlerts((rules ?? []) as Rule[], now, (u) => cur.get(u) ?? 'RM')
      // Only people with at least one phone that wants bill reminders.
      const subs = (await subsFor(due.map((d) => d.user_id))).filter((x) => x.bills === true)
      const wanted = due.filter((d) => subs.some((x) => x.user_id === d.user_id))
      let sent = 0
      if (wanted.length) {
        const { data: claimed, error: claimErr } = await db
          .from('bill_push_log')
          .upsert(
            wanted.map((d) => ({ user_id: d.user_id, slot: d.slot, due_date: d.due_date })),
            { onConflict: 'user_id,slot,due_date', ignoreDuplicates: true },
          )
          .select('user_id')
        if (claimErr) throw new Error(claimErr.message)
        const ok = new Set(((claimed ?? []) as { user_id: string }[]).map((c) => c.user_id))
        for (const d of wanted.filter((w) => ok.has(w.user_id))) {
          for (const sub of subs.filter((x) => x.user_id === d.user_id)) {
            if (await send(sub, { title: d.title, body: d.body, tag: `bills-${d.slot}-${d.due_date}`, tab: 'recurring' })) sent++
          }
        }
        await db.from('bill_push_log').delete().lt('sent_at', new Date(now - 60 * 24 * HOUR).toISOString())
      }
      report.push(`bills: ${wanted.length} due, ${sent} sent`)
    }
  } catch (e) {
    report.push(`bills error: ${(e as Error).message}`)
  }

  return new Response('ok: ' + report.join('; '))
})
