import type { Fast, FastProfile } from './types'

// Pure fasting logic — no database or network, so it can be tested directly.

const HOUR = 3_600_000

// ---- Regimens ----

export interface Regimen {
  id: string
  label: string
  hours: number // fasting goal
  hint: string
}

export const REGIMENS: Regimen[] = [
  { id: '12:12', label: '12:12', hours: 12, hint: 'Gentle start' },
  { id: '14:10', label: '14:10', hours: 14, hint: 'Easy daily' },
  { id: '16:8', label: '16:8', hours: 16, hint: 'The classic' },
  { id: '18:6', label: '18:6', hours: 18, hint: 'Stepping up' },
  { id: '20:4', label: '20:4', hours: 20, hint: '"Warrior"' },
  { id: 'OMAD', label: 'OMAD', hours: 23, hint: 'One meal a day' },
  { id: '36h', label: '36 h', hours: 36, hint: '"Monk fast"' },
  { id: '48h', label: '48 h', hours: 48, hint: 'Two days' },
  { id: '72h', label: '72 h', hours: 72, hint: 'Three days' },
  { id: 'custom', label: 'Custom', hours: 0, hint: 'Your own goal' },
]

export function regimenLabel(id: string): string {
  return REGIMENS.find((r) => r.id === id)?.label ?? id
}

export function goalHoursFor(regimen: string, customHours: number): number {
  if (regimen === 'custom') return customHours > 0 ? customHours : 16
  return REGIMENS.find((r) => r.id === regimen)?.hours ?? 16
}

// Daily regimens leave an eating window (e.g. 16:8 → 8 h). Multi-day ones don't.
export function eatingWindowHours(goalHours: number): number | null {
  return goalHours < 24 ? 24 - goalHours : null
}

// ---- Phases ----
// Timings are approximate and vary with your last meal (carb-heavy meals delay
// the switch to fat burning), activity and metabolism. Evidence levels are kept
// honest: several popular claims are well shown in animals but not yet in people.
//
// Sources consulted: ketone (BHB) ~0.1 mmol/L at 12 h and ~2.3 mmol/L at 72 h
// (PMC6153507); 0.5 mmol/L reached ~12 h after a low-carb meal but not after a
// high-carb one (PubMed 40234969); growth hormone rises during 24 h fasts
// (Front. Endocrinol. 2024, 10.3389/fendo.2024.1401780) and in a 59 h human
// fast; human autophagy markers after a 72 h fast were ambiguous; immune
// stem-cell renewal shown in mice with 48–120 h fasts, human data only a small
// phase I trial (Cheng et al. 2014, PubMed 25072352).

export type Evidence = 'established' | 'varies' | 'early'

export interface Phase {
  startHour: number
  name: string
  summary: string
  evidence: Evidence
  note?: string
}

export const PHASES: Phase[] = [
  {
    startHour: 0,
    name: 'Digesting',
    summary: 'Your body is absorbing your last meal. Blood sugar and insulin are up, and spare energy is being stored.',
    evidence: 'established',
  },
  {
    startHour: 4,
    name: 'Blood sugar settling',
    summary: 'Insulin falls and your liver starts releasing its stored sugar (glycogen) to keep blood sugar steady.',
    evidence: 'established',
  },
  {
    startHour: 12,
    name: 'Fat burning ramps up',
    summary:
      'Glycogen is getting low, so your body breaks down more fat for fuel. Ketones begin to rise — sooner if your last meal was low-carb, later if it was carb-heavy.',
    evidence: 'varies',
  },
  {
    startHour: 18,
    name: 'Ketosis',
    summary:
      'Ketones typically reach mild-ketosis levels (about 0.5 mmol/L) by now, and your body leans on fat for energy.',
    evidence: 'varies',
    note:
      "Autophagy (cell 'clean-up') is often said to start here. It's clearly shown in animals, but when it increases in people is still unclear.",
  },
  {
    startHour: 24,
    name: 'Glycogen running out',
    summary:
      'Liver glycogen is largely used up (roughly a day, varies). Your body makes its own glucose from fat and protein, and growth hormone output rises.',
    evidence: 'varies',
  },
  {
    startHour: 48,
    name: 'Deep ketosis',
    summary:
      'Ketones keep climbing and your brain runs largely on them. Insulin is very low and growth hormone stays elevated.',
    evidence: 'established',
  },
  {
    startHour: 72,
    name: 'Prolonged fast',
    summary: 'Ketones are typically around 2 mmol/L or higher (one study measured about 2.3 at 72 h).',
    evidence: 'early',
    note:
      'In mice, 48–120 h fasts followed by refeeding renewed immune stem cells. In people this is still early research.',
  },
]

export const EVIDENCE_LABEL: Record<Evidence, string> = {
  established: 'Well established',
  varies: 'Timing varies',
  early: 'Early research',
}

export function phaseIndexAt(hours: number): number {
  let i = 0
  for (let k = 0; k < PHASES.length; k++) if (hours >= PHASES[k].startHour) i = k
  return i
}

// Show a short safety note for long fasts.
export function needsLongFastNote(goalHours: number, elapsedHours: number): boolean {
  return goalHours >= 48 || elapsedHours >= 48
}

// ---- Time helpers ----

export function currentTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

const fmtCache = new Map<string, Intl.DateTimeFormat>()
function zoneFormatter(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz)
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    } catch {
      f = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: '2-digit', day: '2-digit' })
    }
    fmtCache.set(tz, f)
  }
  return f
}

// Calendar date (YYYY-MM-DD) of an instant as seen in a given timezone.
export function dateInZone(ms: number, tz: string): string {
  const parts = zoneFormatter(tz).formatToParts(new Date(ms))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + days))
  return t.toISOString().slice(0, 10)
}

export function elapsedMs(f: Fast, now: number): number {
  return Math.max(0, (f.endAt ?? now) - f.startAt)
}

// Every calendar day a fast touches, in the timezone it started in — so a
// multi-day fast counts toward each day of your streak, and flying mid-fast
// doesn't shuffle which days it covered.
export function coveredDates(f: Fast, now: number): string[] {
  const first = dateInZone(f.startAt, f.tz)
  const last = dateInZone(f.endAt ?? now, f.tz)
  const out: string[] = []
  for (let d = first, guard = 0; d <= last && guard < 400; d = addDaysISO(d, 1), guard++) out.push(d)
  return out
}

export function runningFast(fasts: Fast[]): Fast | undefined {
  return fasts
    .filter((f) => !f.deleted && f.endAt == null)
    .sort((a, b) => b.startAt - a.startAt)[0]
}

export function lastCompletedFast(fasts: Fast[]): Fast | undefined {
  return fasts
    .filter((f) => !f.deleted && f.endAt != null)
    .sort((a, b) => (b.endAt ?? 0) - (a.endAt ?? 0))[0]
}

// ---- Stats ----

export interface FastStats {
  streak: number
  longestHours: number
  totalHours: number
  totalDays: number // whole days of fasting time (total hours ÷ 24)
  totalDaysRemHours: number // the hours left over
  completed: number // fasts finished in this app
  goalsMet: number
  last7Count: number
  last7AvgHours: number
}

// `today` is the current local date (YYYY-MM-DD).
export function computeStats(fasts: Fast[], profile: FastProfile | null, now: number, today: string): FastStats {
  const live = fasts.filter((f) => !f.deleted)
  const baselineAt = profile?.baselineAt ?? null
  const baselineDate = baselineAt != null ? profile?.baselineDate ?? null : null

  // Totals: carried-over hours plus fasting time AFTER the switchover only, so a
  // fast that overlapped the switchover can't be counted twice.
  let totalHours = baselineAt != null ? profile?.baselineHours ?? 0 : 0
  let longestHours = baselineAt != null ? profile?.baselineLongestHours ?? 0 : 0
  for (const f of live) {
    const end = f.endAt ?? now
    const from = baselineAt != null ? Math.max(f.startAt, baselineAt) : f.startAt
    if (end > from) totalHours += (end - from) / HOUR
    longestHours = Math.max(longestHours, elapsedMs(f, now) / HOUR)
  }

  // Streak: consecutive days touched by a fast, ending today — or yesterday, as
  // today isn't over yet. Days up to the switchover date come from the
  // carried-over streak.
  const covered = new Set<string>()
  for (const f of live) for (const d of coveredDates(f, now)) covered.add(d)
  const isCovered = (d: string) => covered.has(d) || (baselineDate != null && d <= baselineDate)

  let day = today
  if (!isCovered(day)) day = addDaysISO(day, -1)
  let streak = 0
  while (isCovered(day) && !(baselineDate != null && day <= baselineDate)) {
    streak++
    day = addDaysISO(day, -1)
  }
  if (baselineDate != null && day <= baselineDate && isCovered(day)) streak += profile?.baselineStreak ?? 0

  const done = live.filter((f) => f.endAt != null)
  const goalsMet = done.filter((f) => elapsedMs(f, now) / HOUR >= f.goalHours - 1e-9).length
  const weekAgo = now - 7 * 24 * HOUR
  const recent = done.filter((f) => (f.endAt ?? 0) >= weekAgo)
  const last7AvgHours = recent.length ? recent.reduce((s, f) => s + elapsedMs(f, now), 0) / recent.length / HOUR : 0

  return {
    streak,
    longestHours,
    totalHours,
    totalDays: Math.floor(totalHours / 24),
    totalDaysRemHours: Math.floor(totalHours - Math.floor(totalHours / 24) * 24),
    completed: done.length,
    goalsMet,
    last7Count: recent.length,
    last7AvgHours,
  }
}

// ---- Formatting ----

export function fmtDuration(ms: number): string {
  const totalMin = Math.floor(ms / 60_000)
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return `${h}h ${String(m).padStart(2, '0')}m`
}

// Live countdowns, down to the second: "2h 05m 09s".
export function fmtDurationSec(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`
}

export function fmtClock(ms: number): string {
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function fmtHours(h: number): string {
  return h >= 100 ? Math.round(h).toLocaleString('en-MY') : (Math.round(h * 10) / 10).toLocaleString('en-MY')
}
