// The ViGor game: XP for consistency, levels, a yearly treasury quest and
// badges. Pure (no database) so every rule can be tested.
//
// Ground rules (the user is a self-described min-maxer):
//  - Reward keeping your plan, never pushing past it. Going longer than your
//    fasting goal or far under a budget earns nothing extra.
//  - Weight is never scored. Family spending is never a quest.
//  - XP and badges only ever add up; a bad day or month takes nothing away.

import type {
  Asset,
  Category,
  Fast,
  FastProfile,
  HealthProfile,
  IncomeOverride,
  IncomePayment,
  IncomeSource,
  NetWorthSnapshot,
  Settings,
  StepEntry,
  Transaction,
  Wellbeing,
} from './types'
import { getCycle, shiftCycle, type Cycle } from './cycle'
import { savingsTargetFor, contributionDates, averageMonthlySpend, keptForCycle, previousCycles, summarizeWorth, forMeSpent } from './wins'
import { dateInZone } from './fasting'
import { dayKcal, kcalPerStep } from './steps'
import { strideMetres } from './energy'
import { weekStartOf } from './weekly'
import { lastDayOfMonth, monthKeyOf } from './netWorthHistory'

const HOUR = 3_600_000

// Tuned so a fully consistent player reaches level 50 in about 18–20 months
// (80 XP a perfect day plus monthly and yearly wins ≈ 34,000 XP a year). The
// carried-over streak is a head start only, so it stays small.
export const XP = {
  fastGoal: 40,
  stepGoal: 20,
  kcalGoal: 20,
  savingsMonth: 200,
  budgetMonth: 40,
  treatMonth: 40,
  yearSteady: 800,
  yearStretch: 800,
  veteranPerDay: 2,
}

// ---- Levels: reaching level L needs 25 × L × (L−1) XP in total ----
export const xpForLevel = (level: number) => 25 * level * (level - 1)
export function levelFor(xp: number): number {
  return Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * Math.max(0, xp)) / 25)) / 2))
}

export type Realm = 'health' | 'wealth'
export type BadgeGroup = 'fasting' | 'moving' | 'distance' | 'worth' | 'safety' | 'habits' | 'years'

export const GROUPS: { id: BadgeGroup; name: string; fantasy: string }[] = [
  { id: 'fasting', name: 'Fasting', fantasy: 'Trials of Hunger' },
  { id: 'moving', name: 'Steps & movement', fantasy: 'Feats of Endurance' },
  { id: 'distance', name: 'Distance walked', fantasy: 'The Long Road' },
  { id: 'worth', name: 'Net worth', fantasy: 'The Treasury' },
  { id: 'safety', name: 'Safety net & investing', fantasy: 'War Chest & Tribute' },
  { id: 'habits', name: 'Monthly habits', fantasy: 'Deeds of the Moon' },
  { id: 'years', name: 'Yearly goals', fantasy: 'Chronicles of the Year' },
]

export interface Deed {
  date: string
  realm: Realm
  label: string
  xp: number
}

export interface BadgeDef {
  id: string
  realm: Realm
  group: BadgeGroup
  icon: string
  name: string
  fantasy: string
  desc: string
}

export interface Badge extends BadgeDef {
  earnedOn: string
  count?: number // for repeatable badges (e.g. Strider weeks)
}

export interface YearQuest {
  year: number
  start: number // net worth at the end of last year
  gained: number
  steadyGain: number // 12 months of automatic investments
  stretchGain: number // steady + the user's extra amount
  pace: number // where steady would be by today
  status: 'stretch' | 'steady' | 'ahead' | 'on-pace' | 'building'
}

export interface GameStats {
  km: number
  steps: number
  goalDays: number
  stepDays: number
  kcalDays: number
  netWorth: number
  coverMonths: number | null
}

export interface GameState {
  xp: number
  level: number
  levelStart: number // XP at the start of this level
  levelEnd: number // XP needed for the next
  byRealm: Record<Realm, number>
  deeds: Deed[] // newest first
  badges: Badge[] // earned, newest first
  locked: BadgeDef[] // not earned yet, in catalogue order
  hiddenCount: number // = locked.length
  quest: YearQuest | null
  firstQuestYear: number | null // when there's no quest yet
  stats: GameStats
}

export interface GameInput {
  today: string
  now: number
  fasts: Fast[]
  fastProfile: FastProfile | null
  steps: StepEntry[]
  health: HealthProfile | null
  txns: Transaction[]
  categories: Category[]
  settings: Settings
  sources: IncomeSource[]
  overrides: IncomeOverride[]
  payments: IncomePayment[]
  assets: Asset[]
  snapshots: NetWorthSnapshot[]
  wellbeing: Wellbeing | null
  stretch: number // extra on top of Steady for the Stretch tier
  seen: Record<string, string> // badge id → date first seen ('' = earned before, date unknown)
}

// ---- Badge catalogue ----

const rm = (n: number) => (n >= 1_000_000 ? `RM${n / 1_000_000}M` : `RM${n / 1000}k`)
const NW: { n: number; name?: string; fantasy?: string }[] = [
  { n: 25_000 },
  { n: 50_000 },
  { n: 75_000 },
  { n: 100_000, name: 'Six figures', fantasy: 'The Hundred Thousand' },
  { n: 150_000 },
  { n: 200_000 },
  { n: 250_000, name: 'Quarter million', fantasy: 'A Quarter of a Fortune' },
  { n: 300_000 },
  { n: 350_000 },
  { n: 400_000 },
  { n: 450_000 },
  { n: 500_000, name: 'Half a million', fantasy: 'Half a Kingdom' },
  { n: 600_000 },
  { n: 700_000 },
  { n: 750_000, name: 'Three-quarter million', fantasy: 'Three Parts of a Fortune' },
  { n: 800_000 },
  { n: 900_000 },
  { n: 1_000_000, name: 'Seven figures', fantasy: 'The Millionth Coin' },
  { n: 1_250_000 },
  { n: 1_500_000 },
  { n: 1_750_000 },
  { n: 2_000_000 },
  { n: 2_500_000 },
  { n: 3_000_000 },
  { n: 4_000_000 },
  { n: 5_000_000 },
]
const nwFantasy = (n: number) =>
  n >= 1_000_000 ? `Vault of ${n / 1_000_000} Million` : n >= 300_000 ? `Dragon’s Hoard of ${n / 1000}k` : `Hoard of ${n / 1000}k`

// Approximate road distances from KL.
const KM = [
  { km: 10, name: 'First 10 km', fantasy: 'First Steps on the Road', icon: '👟', note: '' },
  { km: 42.2, name: 'Marathon distance', fantasy: 'The Messenger’s Run', icon: '🏃', note: '' },
  { km: 60, name: 'Up to Genting Highlands', fantasy: 'Ascent to the Misty Peaks', icon: '⛰️', note: 'KL to Genting' },
  { km: 95, name: 'KL to Port Dickson', fantasy: 'To the Western Shore', icon: '🏖️', note: 'KL to Port Dickson' },
  { km: 150, name: 'KL to Melaka', fantasy: 'Road to the Straits', icon: '🛤️', note: 'KL to Melaka' },
  { km: 205, name: 'KL to Ipoh', fantasy: 'City of the Limestone Hills', icon: '🪨', note: 'KL to Ipoh' },
  { km: 250, name: 'KL to Kuantan', fantasy: 'Across the Spine to the East', icon: '🌅', note: 'KL to Kuantan' },
  { km: 330, name: 'KL to Johor Bahru', fantasy: 'The Southern Gate', icon: '🌉', note: 'KL to JB' },
  { km: 350, name: 'KL to Penang', fantasy: 'Pilgrim of the Pearl', icon: '🏝️', note: 'KL to Penang' },
  { km: 450, name: 'KL to Kota Bharu', fantasy: 'Through the Jungle to the Northeast', icon: '🌴', note: 'KL to Kota Bharu' },
  { km: 520, name: 'KL to Hat Yai', fantasy: 'Beyond the Northern Border', icon: '🛂', note: 'KL to Hat Yai' },
  { km: 800, name: 'Length of the peninsula', fantasy: 'Wanderer of the Peninsula', icon: '🗺️', note: 'JB to Perlis' },
  { km: 950, name: 'KL to Phuket', fantasy: 'The Andaman Isles', icon: '🐚', note: 'KL to Phuket' },
  { km: 1450, name: 'KL to Bangkok', fantasy: 'Far Roads North', icon: '🐘', note: 'KL to Bangkok' },
  { km: 2150, name: 'KL to Chiang Mai', fantasy: 'City of the Northern Temples', icon: '🛕', note: 'KL to Chiang Mai' },
  { km: 3300, name: 'KL to Hanoi', fantasy: 'The Far Kingdom', icon: '🏯', note: 'KL to Hanoi' },
  { km: 10_000, name: 'Quarter of the way round the world', fantasy: 'The Endless Road', icon: '🧭', note: '' },
  { km: 40_075, name: 'Around the world', fantasy: 'Circumnavigator', icon: '🌍', note: 'the Earth’s circumference' },
]
const FAST_FIRSTS = [
  { h: 18, name: 'First 18-hour fast', fantasy: 'Trial of Eighteen', icon: '⚡' },
  { h: 24, name: 'First 24-hour fast', fantasy: 'A Day Without Bread', icon: '🪫' },
  { h: 48, name: 'First 48-hour fast', fantasy: 'Two Moons Fasting', icon: '✨' },
  { h: 72, name: 'First 72-hour fast', fantasy: 'The Long Trial', icon: '🌱' },
]
const GOAL_COUNTS = [10, 25, 50, 100, 250, 500, 750, 1000]
const STEP_DAYS = [10, 30, 100, 250, 500, 1000]
const KCAL_DAYS = [10, 30, 100, 250, 500, 1000]
const WEEKS = [4, 12, 26, 52, 104]
const LIFETIME_STEPS = [250_000, 500_000, 1_000_000, 2_500_000, 5_000_000, 10_000_000, 25_000_000]
// Stops at 12: past a year of cover, more cash in low-yield savings isn't a win.
const COVER = [3, 6, 12]
const CONTRIB = [12, 24, 36, 60, 120]
const SNAP_MONTHS = [12, 24, 60]
const SAVE_MONTHS = [6, 12, 24, 36, 60]
const BUDGET_MONTHS = [10, 25, 50, 100, 250]
const TREAT_MONTHS = [6, 12, 24]
const fmt = (n: number) => n.toLocaleString('en-MY')
const stepsLabel = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000} million` : `${n / 1000}k`)

const H = 'health' as const
const W = 'wealth' as const

export const CATALOGUE: BadgeDef[] = [
  // Fasting
  { id: 'veteran', realm: H, group: 'fasting', icon: '🛡️', name: 'Veteran', fantasy: 'Veteran of the Long Watch', desc: 'Brought a fasting streak over from your old tracker' },
  ...FAST_FIRSTS.map((f) => ({ id: `fast-${f.h}`, realm: H, group: 'fasting' as const, icon: f.icon, name: f.name, fantasy: f.fantasy, desc: `Complete a fast of ${f.h} hours or more` })),
  ...GOAL_COUNTS.map((n) => ({ id: `goals-${n}`, realm: H, group: 'fasting' as const, icon: '🎯', name: `${fmt(n)} fasting goals`, fantasy: `${fmt(n)} Trials Won`, desc: `Hit your fasting goal on ${fmt(n)} days` })),
  // Steps & movement
  { id: 'strider', realm: H, group: 'moving', icon: '👣', name: 'Strider week', fantasy: 'Strider', desc: 'Hit your step target on 5 days of a week' },
  ...WEEKS.map((n) => ({ id: `strider-${n}`, realm: H, group: 'moving' as const, icon: '👣', name: `${n} Strider weeks`, fantasy: `Strider of ${n} Weeks`, desc: `${n} weeks with your step target hit on 5+ days` })),
  { id: 'furnace', realm: H, group: 'moving', icon: '🔥', name: 'Furnace week', fantasy: 'Inner Furnace', desc: 'Hit your active kcal target on 5 days of a week' },
  ...WEEKS.map((n) => ({ id: `furnace-${n}`, realm: H, group: 'moving' as const, icon: '🔥', name: `${n} Furnace weeks`, fantasy: `Furnace of ${n} Weeks`, desc: `${n} weeks with your kcal target hit on 5+ days` })),
  ...STEP_DAYS.map((n) => ({ id: `stepdays-${n}`, realm: H, group: 'moving' as const, icon: '🚶', name: `${fmt(n)} step-target days`, fantasy: `${fmt(n)} Days on the March`, desc: `Hit your step target on ${fmt(n)} days` })),
  ...KCAL_DAYS.map((n) => ({ id: `kcaldays-${n}`, realm: H, group: 'moving' as const, icon: '⚡', name: `${fmt(n)} kcal-target days`, fantasy: `${fmt(n)} Days of Fire`, desc: `Hit your active kcal target on ${fmt(n)} days` })),
  ...LIFETIME_STEPS.map((n) => ({ id: `steps-${n}`, realm: H, group: 'moving' as const, icon: '🥾', name: `${stepsLabel(n)} steps`, fantasy: `${stepsLabel(n)} Footfalls`, desc: `Log ${fmt(n)} steps in total` })),
  // Distance
  ...KM.map((k) => ({
    id: `km-${k.km}`,
    realm: H,
    group: 'distance' as const,
    icon: k.icon,
    name: k.name,
    fantasy: k.fantasy,
    desc: `Walk about ${fmt(k.km)} km in total${k.note ? ` (≈ ${k.note})` : ''}`,
  })),
  // Net worth
  ...NW.map((x) => ({
    id: `nw-${x.n}`,
    realm: W,
    group: 'worth' as const,
    icon: x.n >= 1_000_000 ? '💎' : x.n >= 100_000 ? '👑' : '💰',
    name: x.name ?? `${rm(x.n)} net worth`,
    fantasy: x.fantasy ?? nwFantasy(x.n),
    desc: `Net worth reaches RM${fmt(x.n)}`,
  })),
  // Safety net & investing
  ...COVER.map((m) => ({ id: `cover-${m}`, realm: W, group: 'safety' as const, icon: '🛟', name: `${m}-month safety net`, fantasy: `War Chest of ${m} Moons`, desc: `Your safety net covers ${m} months of usual spending` })),
  ...CONTRIB.map((n) => ({
    id: n === 12 ? 'steady-hand' : `steady-${n}`,
    realm: W,
    group: 'safety' as const,
    icon: '⚖️',
    name: n === 12 ? 'Steady hand' : `Steady hand: ${n / 12} years`,
    fantasy: n === 12 ? 'The Steady Hand' : `${n / 12} Years of Tribute`,
    desc: `${n} automatic monthly investments into one holding`,
  })),
  ...SNAP_MONTHS.map((n) => ({
    id: n === 12 ? 'chronicler' : `chronicler-${n}`,
    realm: W,
    group: 'safety' as const,
    icon: '📜',
    name: n === 12 ? 'Chronicler' : `Chronicler: ${n / 12} years`,
    fantasy: n === 12 ? 'Keeper of the Chronicle' : `Chronicle of ${n / 12} Years`,
    desc: `${n} months of net worth records`,
  })),
  // Monthly habits
  { id: 'save-first', realm: W, group: 'habits', icon: '🐷', name: 'First month on target', fantasy: 'First Hoard', desc: 'Finish a month on your savings target' },
  { id: 'save-3', realm: W, group: 'habits', icon: '🌾', name: '3 months on target in a row', fantasy: 'Three Moons of Plenty', desc: 'Savings target met three months running' },
  ...SAVE_MONTHS.map((n) => ({ id: `save-${n}m`, realm: W, group: 'habits' as const, icon: '🌾', name: `${n} months on target`, fantasy: `${n} Moons of Plenty`, desc: `Finish ${n} months on your savings target (any order)` })),
  ...BUDGET_MONTHS.map((n) => ({ id: `budget-${n}`, realm: W, group: 'habits' as const, icon: '📒', name: `${n} budgets kept`, fantasy: `${n} Provisions Kept`, desc: `Keep a budget for the month ${n} times (family never counts)` })),
  { id: 'treat', realm: W, group: 'habits', icon: '💝', name: 'Treated yourself', fantasy: 'A Well-Earned Feast', desc: 'Use your “Just for me” money in a month' },
  ...TREAT_MONTHS.map((n) => ({ id: `treat-${n}`, realm: W, group: 'habits' as const, icon: '💝', name: `Treated yourself ${n} months`, fantasy: `${n} Feasts Well Earned`, desc: `Use your “Just for me” money in ${n} months` })),
]

const yearBadge = (y: number, tier: 'steady' | 'stretch'): BadgeDef => ({
  id: `year-${tier}-${y}`,
  realm: 'wealth',
  group: 'years',
  icon: tier === 'steady' ? '🏆' : '👑',
  name: `${y}: ${tier === 'steady' ? 'Steady' : 'Stretch'} reached`,
  fantasy: tier === 'steady' ? `Year of the Steady Hand, ${y}` : `Crown of ${y}`,
  desc: tier === 'steady' ? `Net worth grows by a year of automatic investing in ${y}` : `Net worth beats your Stretch goal in ${y}`,
})

// ---- Compute ----

export function computeGame(g: GameInput): GameState {
  const deeds: Deed[] = []
  const earned = new Map<string, { earnedOn: string; count?: number }>()
  const cap = (d: string) => (d > g.today ? g.today : d)
  // The computed date wins; a remembered date only if it's earlier and known.
  const earn = (id: string, date: string, count?: number) => {
    const s = g.seen[id]
    const d = cap(s && s < date ? s : date)
    const prev = earned.get(id)
    if (!prev || d < prev.earnedOn) earned.set(id, { earnedOn: d, count: count ?? prev?.count })
    else if (count != null) prev.count = count
  }
  const nth = (list: string[], n: number) => (list.length >= n ? list[n - 1] : null)

  // -- Health: veteran --
  const fp = g.fastProfile
  if (fp && fp.baselineStreak > 0 && fp.baselineDate) {
    deeds.push({ date: fp.baselineDate, realm: 'health', label: `Carried over: ${fmt(fp.baselineStreak)}-day fasting streak`, xp: fp.baselineStreak * XP.veteranPerDay })
    earn('veteran', fp.baselineDate)
  }

  // -- Health: fasts --
  const done = g.fasts.filter((f) => !f.deleted && f.endAt != null).sort((a, b) => a.endAt! - b.endAt!)
  const goalDays: string[] = []
  const goalSet = new Set<string>()
  for (const f of done) {
    const hours = (f.endAt! - f.startAt) / HOUR
    const day = dateInZone(f.endAt!, f.tz)
    if (hours + 1e-6 >= f.goalHours && !goalSet.has(day)) {
      goalSet.add(day)
      goalDays.push(day)
      deeds.push({ date: day, realm: 'health', label: `Fasting goal met (${Math.round(f.goalHours * 10) / 10} h)`, xp: XP.fastGoal })
    }
    for (const ff of FAST_FIRSTS) if (hours >= ff.h) earn(`fast-${ff.h}`, day)
  }
  for (const c of GOAL_COUNTS) {
    const d = nth(goalDays, c)
    if (d) earn(`goals-${c}`, d)
  }
  if (fp && fp.baselineDate) for (const ff of FAST_FIRSTS) if (fp.baselineLongestHours >= ff.h) earn(`fast-${ff.h}`, fp.baselineDate)

  // -- Health: steps & kcal --
  const steps = g.steps.filter((e) => !e.deleted).sort((a, b) => a.id.localeCompare(b.id))
  const stepGoal = g.health?.stepGoal ?? null
  const kcalGoal = g.health?.kcalGoal ?? null
  const ratio = kcalPerStep(steps)
  const stepWeeks = new Map<string, number>()
  const kcalWeeks = new Map<string, number>()
  const stepDays: string[] = []
  const kcalDays: string[] = []
  for (const e of steps) {
    if (stepGoal && e.steps >= stepGoal) {
      deeds.push({ date: e.id, realm: 'health', label: `${fmt(stepGoal)} steps`, xp: XP.stepGoal })
      stepDays.push(e.id)
      const w = weekStartOf(e.id)
      stepWeeks.set(w, (stepWeeks.get(w) ?? 0) + 1)
    }
    const k = dayKcal(e, ratio)
    if (kcalGoal && k && k.kcal >= kcalGoal) {
      deeds.push({ date: e.id, realm: 'health', label: `${fmt(kcalGoal)} active kcal`, xp: XP.kcalGoal })
      kcalDays.push(e.id)
      const w = weekStartOf(e.id)
      kcalWeeks.set(w, (kcalWeeks.get(w) ?? 0) + 1)
    }
  }
  for (const n of STEP_DAYS) {
    const d = nth(stepDays, n)
    if (d) earn(`stepdays-${n}`, d)
  }
  for (const n of KCAL_DAYS) {
    const d = nth(kcalDays, n)
    if (d) earn(`kcaldays-${n}`, d)
  }
  // A week counts on the day its 5th target day lands.
  const weekHits = (days: string[]) => {
    const per = new Map<string, number>()
    const out: string[] = []
    for (const d of days) {
      const w = weekStartOf(d)
      const n = (per.get(w) ?? 0) + 1
      per.set(w, n)
      if (n === 5) out.push(d)
    }
    return out
  }
  const sw = weekHits(stepDays)
  if (sw.length) earn('strider', sw[0], sw.length)
  for (const n of WEEKS) if (sw.length >= n) earn(`strider-${n}`, sw[n - 1])
  const kw = weekHits(kcalDays)
  if (kw.length) earn('furnace', kw[0], kw.length)
  for (const n of WEEKS) if (kw.length >= n) earn(`furnace-${n}`, kw[n - 1])

  const stride = g.health?.heightCm ? strideMetres(g.health.heightCm, g.health.sex) : 0.75
  let km = 0
  let total = 0
  for (const e of steps) {
    const kmBefore = km
    const stepsBefore = total
    km += (e.steps * stride) / 1000
    total += e.steps
    for (const k of KM) if (kmBefore < k.km && km >= k.km) earn(`km-${k.km}`, e.id)
    for (const n of LIFETIME_STEPS) if (stepsBefore < n && total >= n) earn(`steps-${n}`, e.id)
  }

  // -- Wealth: months (completed cycles only) --
  const s = g.settings
  const current = getCycle(s.cycleStartDay, new Date(g.now))
  const firstTxn = g.txns.filter((t) => !t.deleted).reduce<string | null>((m, t) => (!m || t.date < m ? t.date : m), null)
  const forMeCat = g.wellbeing?.forMeCategoryId
  let streak = 0
  const savedMonths: string[] = []
  const budgetKept: string[] = []
  const treatMonths: string[] = []
  if (firstTxn) {
    const cycles: Cycle[] = []
    for (let c = shiftCycle(current, s.cycleStartDay, -1), i = 0; i < 120; i++, c = shiftCycle(c, s.cycleStartDay, -1)) {
      if (ymdLocal(c.end) < firstTxn) break
      cycles.unshift(c)
    }
    for (const c of cycles) {
      const kc = keptForCycle(c, g.txns, g.sources, g.overrides, g.payments)
      if (!kc.hasSpending) {
        streak = 0
        continue
      }
      const endDay = kc.end
      const target = savingsTargetFor(s, c.key)
      if (target > 0 && kc.kept >= target) {
        deeds.push({ date: endDay, realm: 'wealth', label: `Savings target met · ${c.label}`, xp: XP.savingsMonth })
        savedMonths.push(endDay)
        streak++
        if (streak >= 3) earn('save-3', endDay)
      } else streak = 0
      for (const cat of g.categories) {
        if (cat.archived || !(cat.monthlyBudget > 0) || isFamily(cat)) continue
        const spent = g.txns.reduce((t, x) => (!x.deleted && x.categoryId === cat.id && x.date >= kc.start && x.date <= kc.end ? t + x.amount : t), 0)
        if (spent <= cat.monthlyBudget) {
          deeds.push({ date: endDay, realm: 'wealth', label: `${cat.name} within budget · ${c.label}`, xp: XP.budgetMonth })
          budgetKept.push(endDay)
        }
      }
      if (forMeCat && forMeSpent(g.txns, forMeCat, kc.start, kc.end) > 0) {
        deeds.push({ date: endDay, realm: 'wealth', label: `Treated yourself · ${c.label}`, xp: XP.treatMonth })
        treatMonths.push(endDay)
      }
    }
  }
  if (savedMonths.length) earn('save-first', savedMonths[0])
  for (const n of SAVE_MONTHS) if (savedMonths.length >= n) earn(`save-${n}m`, savedMonths[n - 1])
  for (const n of BUDGET_MONTHS) if (budgetKept.length >= n) earn(`budget-${n}`, budgetKept[n - 1])
  if (treatMonths.length) earn('treat', treatMonths[0])
  for (const n of TREAT_MONTHS) if (treatMonths.length >= n) earn(`treat-${n}`, treatMonths[n - 1])

  // -- Wealth: net worth --
  const worth = summarizeWorth(g.assets, g.today)
  const snaps = g.snapshots.filter((x) => !x.deleted).sort((a, b) => a.id.localeCompare(b.id))
  // A monthly record holds that month's latest value; it was reached on the
  // day it was last written (kept inside its month).
  const snapDate = (x: NetWorthSnapshot) => {
    const first = `${x.id}-01`
    const last = cap(lastDayOfMonth(x.id))
    if (!x.updatedAt) return last
    const d = ymdLocal(new Date(x.updatedAt))
    return d < first ? first : d > last ? last : d
  }
  const past = previousCycles(current, s.cycleStartDay, 3).map((c) => keptForCycle(c, g.txns, g.sources, g.overrides, g.payments))
  const avgSpend = averageMonthlySpend(past)
  let coverMonths: number | null = null
  if (worth.hasAny) {
    const thisMonth = monthKeyOf(g.today)
    const points = [
      ...snaps.filter((x) => x.id < thisMonth).map((x) => ({ date: snapDate(x), value: x.netWorth, safety: x.safetyNet })),
      ...snaps.filter((x) => x.id === thisMonth).map((x) => ({ date: snapDate(x), value: x.netWorth, safety: x.safetyNet })),
      { date: g.today, value: worth.netWorth, safety: worth.safetyNet },
    ]
    for (const x of NW) {
      const hit = points.find((p) => p.value >= x.n)
      if (hit) earn(`nw-${x.n}`, hit.date)
    }
    // Safety-net cover, using the same usual-spending figure as Home.
    if (avgSpend > 0) {
      coverMonths = worth.safetyNet / avgSpend
      for (const m of COVER) {
        const hit = points.find((p) => p.safety / avgSpend >= m)
        if (hit) earn(`cover-${m}`, hit.date)
      }
    }
    // N automatic contributions into one holding.
    const contrib = g.assets.map((a) => contributionDates(a, '1970-01-01', g.today))
    for (const n of CONTRIB) {
      const dates = contrib.map((c) => nth(c, n)).filter((d): d is string => !!d).sort()
      if (dates.length) earn(n === 12 ? 'steady-hand' : `steady-${n}`, dates[0])
    }
    for (const n of SNAP_MONTHS) if (snaps.length >= n) earn(n === 12 ? 'chronicler' : `chronicler-${n}`, cap(lastDayOfMonth(snaps[n - 1].id)))
  }

  // -- Wealth: yearly treasury quest --
  const year = Number(g.today.slice(0, 4))
  const steadyGain = 12 * worth.monthlyInvesting
  const stretchGain = steadyGain + Math.max(0, g.stretch)
  const byId = new Map(snaps.map((x) => [x.id, x.netWorth]))
  const yearDefs: BadgeDef[] = []
  const awardYear = (y: number, gained: number, date: string) => {
    for (const tier of ['steady', 'stretch'] as const) {
      if (gained < (tier === 'steady' ? steadyGain : stretchGain)) continue
      const def = yearBadge(y, tier)
      yearDefs.push(def)
      earn(def.id, date)
      deeds.push({ date, realm: 'wealth', label: def.name, xp: tier === 'steady' ? XP.yearSteady : XP.yearStretch })
    }
  }
  for (let y = year - 5; y < year; y++) {
    const a = byId.get(`${y - 1}-12`)
    const b = byId.get(`${y}-12`)
    if (a == null || b == null || steadyGain <= 0) continue
    awardYear(y, b - a, `${y}-12-31`)
  }
  let quest: YearQuest | null = null
  const start = byId.get(`${year - 1}-12`)
  if (start != null && worth.hasAny && steadyGain > 0) {
    const gained = worth.netWorth - start
    const dayOfYear = (Date.parse(g.today) - Date.parse(`${year}-01-01`)) / 86_400_000 + 1
    const daysInYear = (Date.parse(`${year + 1}-01-01`) - Date.parse(`${year}-01-01`)) / 86_400_000
    const pace = (steadyGain * dayOfYear) / daysInYear
    const status: YearQuest['status'] =
      gained >= stretchGain ? 'stretch' : gained >= steadyGain ? 'steady' : gained >= pace * 1.05 ? 'ahead' : gained >= pace * 0.9 ? 'on-pace' : 'building'
    quest = { year, start, gained, steadyGain, stretchGain, pace, status }
    awardYear(year, gained, g.seen[`year-steady-${year}`] || g.today)
  }
  const firstQuestYear = quest ? null : steadyGain > 0 && (byId.has(`${year}-12`) || monthKeyOf(g.today) === `${year}-12`) ? year + 1 : null
  const questYear = quest?.year ?? firstQuestYear

  // Earned stays earned: anything remembered is kept even if it no longer holds.
  const defs = new Map([...CATALOGUE, ...yearDefs].map((d) => [d.id, d]))
  for (const [id, date] of Object.entries(g.seen)) {
    if (id.startsWith('year-') && !defs.has(id)) {
      const [, tier, y] = id.split('-')
      if (tier === 'steady' || tier === 'stretch') defs.set(id, yearBadge(Number(y), tier))
    }
    if (defs.has(id) && !earned.has(id)) earned.set(id, { earnedOn: date || g.today })
  }

  const badges: Badge[] = [...earned.entries()]
    .filter(([id]) => defs.has(id))
    .map(([id, e]) => ({ ...defs.get(id)!, earnedOn: e.earnedOn, count: e.count }))
    .sort((a, b) => b.earnedOn.localeCompare(a.earnedOn) || a.name.localeCompare(b.name))

  const locked: BadgeDef[] = CATALOGUE.filter((d) => !earned.has(d.id))
  if (questYear) for (const tier of ['steady', 'stretch'] as const) {
    const d = yearBadge(questYear, tier)
    if (!earned.has(d.id)) locked.push(d)
  }

  deeds.sort((a, b) => b.date.localeCompare(a.date))
  const byRealm = { health: 0, wealth: 0 }
  for (const d of deeds) byRealm[d.realm] += d.xp
  const xp = byRealm.health + byRealm.wealth
  const level = levelFor(xp)
  return {
    xp,
    level,
    levelStart: xpForLevel(level),
    levelEnd: xpForLevel(level + 1),
    byRealm,
    deeds,
    badges,
    locked,
    hiddenCount: locked.length,
    quest,
    firstQuestYear,
    stats: {
      km,
      steps: total,
      goalDays: goalDays.length,
      stepDays: stepDays.length,
      kcalDays: kcalDays.length,
      netWorth: worth.netWorth,
      coverMonths,
    },
  }
}

// Spending on family is never something to be scored on.
const isFamily = (c: Category) => /famil|kid|child|baby|parent|nanny|sitter/i.test(c.name) || c.icon.includes('👨')

function ymdLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
