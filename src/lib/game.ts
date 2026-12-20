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
import { contributionDates, coverage, averageMonthlySpend, keptForCycle, previousCycles, summarizeWorth, forMeSpent, addDaysISO } from './wins'
import { dateInZone } from './fasting'
import { dayKcal, kcalPerStep } from './steps'
import { strideMetres } from './energy'
import { weekStartOf } from './weekly'
import { monthKeyOf, estimateWorthAt } from './netWorthHistory'

const HOUR = 3_600_000

export const XP = {
  fastGoal: 10,
  stepGoal: 5,
  kcalGoal: 5,
  savingsMonth: 50,
  budgetMonth: 10,
  treatMonth: 10,
  yearSteady: 200,
  yearStretch: 200,
  veteranPerDay: 2,
}

// ---- Levels: reaching level L needs 25 × L × (L−1) XP in total ----
export const xpForLevel = (level: number) => 25 * level * (level - 1)
export function levelFor(xp: number): number {
  return Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * Math.max(0, xp)) / 25)) / 2))
}

export type Realm = 'health' | 'wealth'

export interface Deed {
  date: string
  realm: Realm
  label: string
  xp: number
}

export interface BadgeDef {
  id: string
  realm: Realm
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

export interface GameState {
  xp: number
  level: number
  levelStart: number // XP at the start of this level
  levelEnd: number // XP needed for the next
  byRealm: Record<Realm, number>
  deeds: Deed[] // newest first
  badges: Badge[] // earned, newest first
  hiddenCount: number // badges still to discover
  quest: YearQuest | null
  firstQuestYear: number | null // when there's no quest yet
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
  seen: Record<string, string> // badge id → date first seen (keeps undated badges stable, and earned ones earned)
}

// ---- Badge catalogue ----

const NW_LADDER = [25_000, 50_000, 75_000, 100_000, 150_000, 200_000, 250_000, 300_000, 400_000, 500_000, 750_000, 1_000_000]
const nwName = (n: number) =>
  n === 100_000 ? 'Six figures' : n === 1_000_000 ? 'Seven figures' : `RM${n >= 1_000_000 ? n / 1_000_000 + 'M' : n / 1000 + 'k'} net worth`
const KM = [
  { km: 42.2, name: 'Marathon distance', fantasy: 'The Messenger’s Run', icon: '🏃' },
  { km: 150, name: 'KL to Melaka', fantasy: 'Road to the Straits', icon: '🛤️' },
  { km: 350, name: 'KL to Penang', fantasy: 'Pilgrim of the Pearl', icon: '🏝️' },
  { km: 800, name: 'Length of the peninsula', fantasy: 'Wanderer of the Peninsula', icon: '🗺️' },
  { km: 1450, name: 'KL to Bangkok', fantasy: 'Far Roads North', icon: '🐘' },
]
const FAST_FIRSTS = [
  { h: 18, name: 'First 18-hour fast', fantasy: 'Trial of Eighteen', icon: '⚡' },
  { h: 24, name: 'First 24-hour fast', fantasy: 'A Day Without Bread', icon: '🪫' },
  { h: 48, name: 'First 48-hour fast', fantasy: 'Two Moons Fasting', icon: '✨' },
  { h: 72, name: 'First 72-hour fast', fantasy: 'The Long Trial', icon: '🌱' },
]
const GOAL_COUNTS = [50, 100, 250, 500]
const COVER = [3, 6, 12]

export const CATALOGUE: BadgeDef[] = [
  { id: 'veteran', realm: 'health', icon: '🛡️', name: 'Veteran', fantasy: 'Veteran of the Long Watch', desc: 'Your fasting streak carried over from your old tracker' },
  ...FAST_FIRSTS.map((f) => ({ id: `fast-${f.h}`, realm: 'health' as Realm, icon: f.icon, name: f.name, fantasy: f.fantasy, desc: `Completed a fast of ${f.h} hours or more` })),
  ...GOAL_COUNTS.map((n) => ({ id: `goals-${n}`, realm: 'health' as Realm, icon: '🎯', name: `${n} fasting goals`, fantasy: `${n} Trials Won`, desc: `Hit your fasting goal on ${n} days` })),
  { id: 'strider', realm: 'health', icon: '👣', name: 'Strider week', fantasy: 'Strider', desc: 'Hit your step target on 5 days of a week' },
  { id: 'furnace', realm: 'health', icon: '🔥', name: 'Furnace week', fantasy: 'Inner Furnace', desc: 'Hit your active kcal target on 5 days of a week' },
  ...KM.map((k) => ({ id: `km-${k.km}`, realm: 'health' as Realm, icon: k.icon, name: k.name, fantasy: k.fantasy, desc: `Walked ${k.km.toLocaleString('en-MY')} km in total` })),
  ...NW_LADDER.map((n) => ({ id: `nw-${n}`, realm: 'wealth' as Realm, icon: n >= 100_000 ? '👑' : '💰', name: nwName(n), fantasy: `Hoard of ${n.toLocaleString('en-MY')}`, desc: `Net worth reached RM${n.toLocaleString('en-MY')}` })),
  ...COVER.map((m) => ({ id: `cover-${m}`, realm: 'wealth' as Realm, icon: '🛡️', name: `${m}-month safety net`, fantasy: `War Chest of ${m} Moons`, desc: `Your safety net covers ${m} months of usual spending` })),
  { id: 'steady-hand', realm: 'wealth', icon: '⚖️', name: 'Steady hand', fantasy: 'The Steady Hand', desc: '12 months of automatic investing' },
  { id: 'chronicler', realm: 'wealth', icon: '📜', name: 'Chronicler', fantasy: 'Keeper of the Chronicle', desc: 'A full year of monthly net worth records' },
  { id: 'save-first', realm: 'wealth', icon: '🐷', name: 'First month on target', fantasy: 'First Hoard', desc: 'Finished a month on your savings target' },
  { id: 'save-3', realm: 'wealth', icon: '🌾', name: '3 months on target in a row', fantasy: 'Three Moons of Plenty', desc: 'Savings target met three months running' },
  { id: 'treat', realm: 'wealth', icon: '💝', name: 'Treated yourself', fantasy: 'A Well-Earned Feast', desc: 'Used your “Just for me” money' },
]

const yearBadge = (y: number, tier: 'steady' | 'stretch'): BadgeDef => ({
  id: `year-${tier}-${y}`,
  realm: 'wealth',
  icon: tier === 'steady' ? '🏆' : '👑',
  name: `${y}: ${tier === 'steady' ? 'Steady' : 'Stretch'} reached`,
  fantasy: tier === 'steady' ? `Year of the Steady Hand, ${y}` : `Crown of ${y}`,
  desc: tier === 'steady' ? `Net worth grew by a year of automatic investing in ${y}` : `Net worth beat your Stretch goal in ${y}`,
})

// ---- Compute ----

export function computeGame(g: GameInput): GameState {
  const deeds: Deed[] = []
  const earned = new Map<string, { earnedOn: string; count?: number }>()
  const earn = (id: string, date: string, count?: number) => {
    const prev = earned.get(id)
    if (!prev || date < prev.earnedOn) earned.set(id, { earnedOn: g.seen[id] && g.seen[id] < date ? g.seen[id] : date, count })
    else if (count != null) prev.count = count
  }
  const undated = (id: string) => g.seen[id] ?? g.today

  // -- Health: veteran --
  const fp = g.fastProfile
  if (fp && fp.baselineStreak > 0 && fp.baselineDate) {
    deeds.push({ date: fp.baselineDate, realm: 'health', label: `Carried over: ${fp.baselineStreak.toLocaleString('en-MY')}-day fasting streak`, xp: fp.baselineStreak * XP.veteranPerDay })
    earn('veteran', fp.baselineDate)
  }

  // -- Health: fasts --
  const done = g.fasts
    .filter((f) => !f.deleted && f.endAt != null)
    .sort((a, b) => a.endAt! - b.endAt!)
  const goalDays = new Set<string>()
  for (const f of done) {
    const hours = (f.endAt! - f.startAt) / HOUR
    const day = dateInZone(f.endAt!, f.tz)
    if (hours + 1e-6 >= f.goalHours && !goalDays.has(day)) {
      goalDays.add(day)
      deeds.push({ date: day, realm: 'health', label: `Fasting goal met (${Math.round(f.goalHours * 10) / 10} h)`, xp: XP.fastGoal })
      const n = goalDays.size
      for (const c of GOAL_COUNTS) if (n === c) earn(`goals-${c}`, day)
    }
    for (const ff of FAST_FIRSTS) if (hours >= ff.h) earn(`fast-${ff.h}`, day)
  }
  if (fp && fp.baselineDate) for (const ff of FAST_FIRSTS) if (fp.baselineLongestHours >= ff.h) earn(`fast-${ff.h}`, fp.baselineDate)

  // -- Health: steps & kcal --
  const steps = g.steps.filter((e) => !e.deleted).sort((a, b) => a.id.localeCompare(b.id))
  const stepGoal = g.health?.stepGoal ?? null
  const kcalGoal = g.health?.kcalGoal ?? null
  const ratio = kcalPerStep(steps)
  const stepWeeks = new Map<string, number>()
  const kcalWeeks = new Map<string, number>()
  for (const e of steps) {
    if (stepGoal && e.steps >= stepGoal) {
      deeds.push({ date: e.id, realm: 'health', label: `${stepGoal.toLocaleString('en-MY')} steps`, xp: XP.stepGoal })
      const w = weekStartOf(e.id)
      stepWeeks.set(w, (stepWeeks.get(w) ?? 0) + 1)
    }
    const k = dayKcal(e, ratio)
    if (kcalGoal && k && k.kcal >= kcalGoal) {
      deeds.push({ date: e.id, realm: 'health', label: `${kcalGoal.toLocaleString('en-MY')} active kcal`, xp: XP.kcalGoal })
      const w = weekStartOf(e.id)
      kcalWeeks.set(w, (kcalWeeks.get(w) ?? 0) + 1)
    }
  }
  const weeksAt5 = (m: Map<string, number>) => [...m.entries()].filter(([, n]) => n >= 5).map(([w]) => w).sort()
  const sw = weeksAt5(stepWeeks)
  if (sw.length) earn('strider', addDaysISO(sw[0], 6) > g.today ? g.today : addDaysISO(sw[0], 6), sw.length)
  const kw = weeksAt5(kcalWeeks)
  if (kw.length) earn('furnace', addDaysISO(kw[0], 6) > g.today ? g.today : addDaysISO(kw[0], 6), kw.length)

  const stride = g.health?.heightCm ? strideMetres(g.health.heightCm, g.health.sex) : 0.75
  let km = 0
  for (const e of steps) {
    const before = km
    km += (e.steps * stride) / 1000
    for (const k of KM) if (before < k.km && km >= k.km) earn(`km-${k.km}`, e.id)
  }

  // -- Wealth: months (completed cycles only) --
  const s = g.settings
  const current = getCycle(s.cycleStartDay, new Date(g.now))
  const firstTxn = g.txns.filter((t) => !t.deleted).reduce<string | null>((m, t) => (!m || t.date < m ? t.date : m), null)
  const forMeCat = g.wellbeing?.forMeCategoryId
  let streak = 0
  let savedAny = false
  if (firstTxn) {
    const cycles: Cycle[] = []
    for (let c = shiftCycle(current, s.cycleStartDay, -1), i = 0; i < 36; i++, c = shiftCycle(c, s.cycleStartDay, -1)) {
      const endIso = ymdLocal(c.end)
      if (endIso < firstTxn) break
      cycles.unshift(c)
    }
    for (const c of cycles) {
      const kc = keptForCycle(c, g.txns, g.sources, g.overrides, g.payments)
      if (!kc.hasSpending) {
        streak = 0
        continue
      }
      const endDay = kc.end
      if (s.savingsTarget > 0 && kc.kept >= s.savingsTarget) {
        deeds.push({ date: endDay, realm: 'wealth', label: `Savings target met · ${c.label}`, xp: XP.savingsMonth })
        if (!savedAny) earn('save-first', endDay)
        savedAny = true
        streak++
        if (streak >= 3) earn('save-3', endDay)
      } else streak = 0
      for (const cat of g.categories) {
        if (cat.archived || !(cat.monthlyBudget > 0) || isFamily(cat)) continue
        const spent = g.txns.reduce((t, x) => (!x.deleted && x.categoryId === cat.id && x.date >= kc.start && x.date <= kc.end ? t + x.amount : t), 0)
        if (spent <= cat.monthlyBudget) deeds.push({ date: endDay, realm: 'wealth', label: `${cat.name} within budget · ${c.label}`, xp: XP.budgetMonth })
      }
      if (forMeCat && forMeSpent(g.txns, forMeCat, kc.start, kc.end) > 0) {
        deeds.push({ date: endDay, realm: 'wealth', label: `Treated yourself · ${c.label}`, xp: XP.treatMonth })
        earn('treat', endDay)
      }
    }
  }

  // -- Wealth: net worth --
  const worth = summarizeWorth(g.assets, g.today)
  const snaps = g.snapshots.filter((x) => !x.deleted).sort((a, b) => a.id.localeCompare(b.id))
  if (worth.hasAny) {
    const points = [...snaps.map((x) => ({ date: `${x.id}-01`, value: x.netWorth })), { date: g.today, value: worth.netWorth }]
    for (const n of NW_LADDER) {
      const hit = points.find((p) => p.value >= n)
      if (hit) earn(`nw-${n}`, hit.date > g.today ? g.today : hit.date)
    }
    // Safety-net cover, using the same usual-spending figure as Home.
    const past = previousCycles(current, s.cycleStartDay, 3).map((c) => keptForCycle(c, g.txns, g.sources, g.overrides, g.payments))
    const cover = coverage(worth.safetyNet, averageMonthlySpend(past))
    for (const m of COVER) if (cover && cover.months >= m) earn(`cover-${m}`, undated(`cover-${m}`))
    // 12 automatic contributions within the last year.
    const yearAgo = addDaysISO(g.today, -365)
    if (g.assets.some((a) => contributionDates(a, addDaysISO(yearAgo, 1), g.today).length >= 12)) earn('steady-hand', undated('steady-hand'))
    if (snaps.length >= 12) earn('chronicler', `${snaps[11].id}-01`)
  }

  // -- Wealth: yearly treasury quest --
  const year = Number(g.today.slice(0, 4))
  const steadyGain = 12 * worth.monthlyInvesting
  const byId = new Map(snaps.map((x) => [x.id, x.netWorth]))
  const extraBadges: BadgeDef[] = []
  // Finished years (both year-end snapshots recorded).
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
    const stretchGain = steadyGain + Math.max(0, g.stretch)
    const status: YearQuest['status'] =
      gained >= stretchGain ? 'stretch' : gained >= steadyGain ? 'steady' : gained >= pace * 1.05 ? 'ahead' : gained >= pace * 0.9 ? 'on-pace' : 'building'
    quest = { year, start, gained, steadyGain, stretchGain, pace, status }
    awardYear(year, gained, null)
  }

  function awardYear(y: number, gained: number, date: string | null) {
    const stretchGain = steadyGain + Math.max(0, g.stretch)
    for (const tier of ['steady', 'stretch'] as const) {
      if (gained < (tier === 'steady' ? steadyGain : stretchGain)) continue
      const def = yearBadge(y, tier)
      extraBadges.push(def)
      const d = date ?? undated(def.id)
      earn(def.id, d)
      deeds.push({ date: d, realm: 'wealth', label: def.name, xp: tier === 'steady' ? XP.yearSteady : XP.yearStretch })
    }
  }

  // Earned stays earned: anything seen before is kept even if it no longer holds.
  const defs = new Map([...CATALOGUE, ...extraBadges].map((d) => [d.id, d]))
  for (const [id, date] of Object.entries(g.seen)) {
    if (id.startsWith('year-')) {
      const [, tier, y] = id.split('-')
      if (!defs.has(id)) defs.set(id, yearBadge(Number(y), tier as 'steady' | 'stretch'))
    }
    if (defs.has(id) && !earned.has(id)) earned.set(id, { earnedOn: date })
  }

  const badges: Badge[] = [...earned.entries()]
    .filter(([id]) => defs.has(id))
    .map(([id, e]) => ({ ...defs.get(id)!, earnedOn: e.earnedOn, count: e.count }))
    .sort((a, b) => b.earnedOn.localeCompare(a.earnedOn) || a.name.localeCompare(b.name))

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
    hiddenCount: CATALOGUE.filter((d) => !earned.has(d.id)).length,
    quest,
    firstQuestYear: quest ? null : byId.has(`${year}-12`) || monthKeyOf(g.today) === `${year}-12` ? year + 1 : null,
  }
}

// Spending on family is never something to be scored on.
const isFamily = (c: Category) => /famil|kid|child|baby|parent|nanny|sitter/i.test(c.name) || c.icon.includes('👨')

function ymdLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Kept for callers that want an estimate of last year's end (not used for the
// quest itself, which only starts from a recorded year-end).
export const estimatedYearStart = (assets: Asset[], year: number, today: string) =>
  estimateWorthAt(assets, `${year - 1}-12-31`, today)
