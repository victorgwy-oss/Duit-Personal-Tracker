// The weekly review: one Monday–Sunday week of money and fasting, compared with
// the week before. Pure functions (no database) so every figure can be tested.

import type { Asset, Category, Fast, StepEntry, Transaction, WeightEntry } from './types'
import { dayKcal, kcalPerStep, stepsBetween } from './steps'
import { addDaysISO, contributionDates } from './wins'
import { fromISO, toISO } from './format'
import { elapsedMs } from './fasting'

const HOUR = 3_600_000

// Monday of the week containing `iso` (local calendar).
export function weekStartOf(iso: string): string {
  const d = fromISO(iso)
  const back = (d.getDay() + 6) % 7 // Mon=0 … Sun=6
  d.setDate(d.getDate() - back)
  return toISO(d)
}

// "14–20 Dec", or "28 Dec – 3 Jan" across months.
export function weekLabel(start: string): string {
  const s = fromISO(start)
  const e = fromISO(addDaysISO(start, 6))
  const mon = (d: Date) => d.toLocaleDateString('en-GB', { month: 'short' })
  return s.getMonth() === e.getMonth()
    ? `${s.getDate()}–${e.getDate()} ${mon(e)}`
    : `${s.getDate()} ${mon(s)} – ${e.getDate()} ${mon(e)}`
}

export interface WeekReview {
  start: string // Monday
  end: string // Sunday
  spent: number
  prevSpent: number
  txnCount: number
  topCategories: { category: Category; spent: number }[]
  bills: { name: string; amount: number }[] // recurring charges that posted this week
  billsTotal: number
  invested: number // automatic contributions that landed this week
  fastHours: number // fasting time inside the week (running fast counted up to now)
  prevFastHours: number
  fastsDone: number // fasts that ended this week
  goalsMet: number
  longestHours: number // longest fast that ended this week
  weightAvg: number | null // average of the week's weigh-ins
  weightChange: number | null // vs the average of the last week that had any
  stepsTotal: number
  stepsDays: number // days with a step count logged
  activeKcal: number // Samsung Health kcal where entered, estimated otherwise
  hasAnything: boolean
}

// Local midnight at the start of an ISO date, as epoch ms.
export const startMs = (iso: string) => fromISO(iso).getTime()

export function fastHoursBetween(fasts: Fast[], fromMs: number, toMs: number, now: number): number {
  let total = 0
  for (const f of fasts) {
    if (f.deleted) continue
    const end = f.endAt ?? now
    const a = Math.max(f.startAt, fromMs)
    const b = Math.min(end, toMs)
    if (b > a) total += b - a
  }
  return total / HOUR
}

export interface WeightWeek {
  start: string // Monday
  points: { date: string; kg: number }[] // one per day weighed, oldest first
  avg: number // to 0.1 kg
  low: number
  high: number
  change: number | null // avg minus the previous weighed week's avg
  prevStart: string | null // that week's Monday (may be more than a week back)
}

const round1 = (n: number) => Math.round(n * 10) / 10

// Every week with at least one weigh-in, oldest first. Averages rather than
// single readings, because daily weight swings with water and food. If a day
// has several entries, the last one logged counts.
export function weightWeeks(weights: WeightEntry[]): WeightWeek[] {
  const byDay = new Map<string, WeightEntry>()
  for (const w of weights) {
    if (w.deleted) continue
    const seen = byDay.get(w.date)
    if (!seen || w.createdAt >= seen.createdAt) byDay.set(w.date, w)
  }
  const byWeek = new Map<string, { date: string; kg: number }[]>()
  for (const w of [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date))) {
    const k = weekStartOf(w.date)
    byWeek.set(k, [...(byWeek.get(k) ?? []), { date: w.date, kg: w.kg }])
  }
  const out: WeightWeek[] = []
  for (const [start, points] of byWeek) {
    const kgs = points.map((p) => p.kg)
    const avg = round1(kgs.reduce((s, n) => s + n, 0) / kgs.length)
    const prev = out[out.length - 1]
    // From the rounded averages, so the figures on screen always add up.
    out.push({ start, points, avg, low: Math.min(...kgs), high: Math.max(...kgs), change: prev ? round1(avg - prev.avg) : null, prevStart: prev?.start ?? null })
  }
  return out
}

export function computeWeek(
  input: {
    txns: Transaction[]
    categories: Category[]
    fasts: Fast[]
    weights: WeightEntry[]
    assets: Asset[]
    ruleNames?: Map<string, string>
    steps?: StepEntry[]
  },
  start: string,
  now: number = Date.now(),
): WeekReview {
  const end = addDaysISO(start, 6)
  const prevStart = addDaysISO(start, -7)
  const prevEnd = addDaysISO(start, -1)
  const live = input.txns.filter((t) => !t.deleted)
  const inWeek = live.filter((t) => t.date >= start && t.date <= end)
  const inPrev = live.filter((t) => t.date >= prevStart && t.date <= prevEnd)
  const sum = (ts: Transaction[]) => ts.reduce((s, t) => s + t.amount, 0)

  const catMap = new Map(input.categories.map((c) => [c.id, c]))
  const byCat = new Map<string, number>()
  for (const t of inWeek) byCat.set(t.categoryId, (byCat.get(t.categoryId) ?? 0) + t.amount)
  const topCategories = [...byCat.entries()]
    .map(([id, spent]) => ({ category: catMap.get(id), spent }))
    .filter((x): x is { category: Category; spent: number } => !!x.category && x.spent > 0)
    .sort((a, b) => b.spent - a.spent)
    .slice(0, 3)

  const billTxns = inWeek.filter((t) => t.source === 'recurring' && t.amount > 0)
  const bills = billTxns.map((t) => ({
    name: (t.recurringId && input.ruleNames?.get(t.recurringId)) || t.note || catMap.get(t.categoryId)?.name || 'Bill',
    amount: t.amount,
  }))

  const invested = input.assets.reduce(
    (s, a) => s + contributionDates(a, start, end).length * (a.monthlyAdd ?? 0),
    0,
  )

  const weekFrom = startMs(start)
  const weekTo = startMs(addDaysISO(end, 1))
  const fastHours = fastHoursBetween(input.fasts, weekFrom, Math.min(weekTo, now), now)
  const prevFastHours = fastHoursBetween(input.fasts, startMs(prevStart), weekFrom, now)
  const ended = input.fasts.filter((f) => !f.deleted && f.endAt != null && f.endAt >= weekFrom && f.endAt < weekTo)
  const goalsMet = ended.filter((f) => elapsedMs(f, now) / HOUR >= f.goalHours - 1e-9).length
  const longestHours = ended.reduce((m, f) => Math.max(m, elapsedMs(f, now) / HOUR), 0)

  const weightWeek = weightWeeks(input.weights).find((w) => w.start === start)

  const st = stepsBetween(input.steps ?? [], start, end)
  const ratio = kcalPerStep(input.steps ?? [])
  const activeKcal = (input.steps ?? [])
    .filter((e) => !e.deleted && e.id >= start && e.id <= end)
    .reduce((t, e) => t + (dayKcal(e, ratio)?.kcal ?? 0), 0)
  const spent = sum(inWeek)
  return {
    start,
    end,
    spent,
    prevSpent: sum(inPrev),
    txnCount: inWeek.length,
    topCategories,
    bills,
    billsTotal: sum(billTxns),
    invested,
    fastHours,
    prevFastHours,
    fastsDone: ended.length,
    goalsMet,
    longestHours,
    weightAvg: weightWeek?.avg ?? null,
    weightChange: weightWeek?.change ?? null,
    stepsTotal: st.total,
    stepsDays: st.days,
    activeKcal,
    hasAnything: inWeek.length > 0 || fastHours > 0 || weightWeek != null || invested > 0 || st.days > 0,
  }
}
