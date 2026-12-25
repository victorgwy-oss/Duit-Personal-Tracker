// "Export for analysis": everything in the app as one Excel workbook, with names
// instead of internal ids and the same figures the app shows. buildSheets is
// pure so it can be tested; downloadSpreadsheet reads the database and saves it.
// (The JSON backup in backup.ts is the one that can be restored.)

import { db } from '../db'
import type {
  Account, Asset, Category, Fast, FastProfile, HealthProfile, IncomeOverride, IncomePayment, IncomeSource,
  NetWorthSnapshot, RecurringRule, Settings, StepEntry, Transaction, Wellbeing, WeightEntry,
} from './types'
import { walletTypeLabel } from './types'
import { getCycle, shiftCycle, cycleStartISO, cycleEndISO, type Cycle } from './cycle'
import { resolveIncome } from './income'
import { addDaysISO, assetValue, inSafetyNet, keptForCycle, savingsTargetFor } from './wins'
import { buildWorthHistory, monthKeyOf } from './netWorthHistory'
import { cadenceLabel, hasEnded, monthlyEquivalent } from './recurring'
import { dayKcal, kcalPerStep } from './steps'
import { walkingKm } from './energy'
import { currentTimeZone, elapsedMs, regimenLabel } from './fasting'
import { fastHoursBetween, startMs } from './weekly'
import { fromISO, toISO } from './format'
import { buildXlsx, type Cell, type Sheet } from './xlsx'

export interface ExportData {
  accounts: Account[]
  categories: Category[]
  transactions: Transaction[]
  recurring: RecurringRule[]
  settings: Settings
  incomeSources: IncomeSource[]
  incomeOverrides: IncomeOverride[]
  incomePayments: IncomePayment[]
  assets: Asset[]
  wellbeing?: Wellbeing
  fasts: Fast[]
  fastProfile?: FastProfile
  weights: WeightEntry[]
  netWorthSnapshots: NetWorthSnapshot[]
  steps: StepEntry[]
  healthProfile?: HealthProfile
}

const GROUP = { fixed: 'Fixed', discretionary: 'Discretionary', other: 'Other' } as const
const SOURCE = { manual: 'Added by hand', recurring: 'Recurring', import: 'Statement import' } as const
const KIND = {
  savings: 'Savings', investment: 'Investment', shares: 'Stocks & shares', property: 'Property', other: 'Other', debt: 'Debt',
} as const

const money = (n: number) => Math.round(n * 100) / 100
const hours = (n: number) => Math.round(n * 100) / 100
const weekday = (iso: string) => fromISO(iso).toLocaleDateString('en-GB', { weekday: 'short' })
const live = <T extends { deleted?: boolean }>(rows: T[]) => rows.filter((r) => !r.deleted)
const byDate = <T extends { date: string; createdAt: number }>(a: T, b: T) =>
  a.date.localeCompare(b.date) || a.createdAt - b.createdAt
const earliest = (dates: string[]) => dates.reduce<string | null>((m, d) => (!m || d < m ? d : m), null)

// "YYYY-MM-DD HH:mm" as the clock read in that timezone.
function clockIn(ms: number, tz: string): string {
  const opts: Intl.DateTimeFormatOptions = {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }
  let f: Intl.DateTimeFormat
  try {
    f = new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: tz })
  } catch {
    f = new Intl.DateTimeFormat('en-GB', opts)
  }
  const parts = f.formatToParts(new Date(ms))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`
}

export function buildSheets(d: ExportData, now: number = Date.now()): Sheet[] {
  const today = toISO(new Date(now))
  const s = d.settings
  const category = new Map(d.categories.map((c) => [c.id, c]))
  const account = new Map(d.accounts.map((a) => [a.id, a]))
  const stream = new Map(d.incomeSources.map((x) => [x.id, x]))
  const txns = live(d.transactions).sort(byDate)
  const payments = live(d.incomePayments).sort(byDate)
  const fasts = live(d.fasts).sort((a, b) => a.startAt - b.startAt)
  const weights = live(d.weights).sort(byDate)
  const steps = live(d.steps).sort((a, b) => a.id.localeCompare(b.id))
  const catName = (id: string) => category.get(id)?.name ?? 'Unknown'
  const walletName = (id: string) => account.get(id)?.name ?? 'Unknown'
  const cycleOf = (iso: string) => getCycle(s.cycleStartDay, fromISO(iso)).key

  // Budget months from the first spending or income record up to the current one.
  const current = getCycle(s.cycleStartDay, new Date(now))
  const firstMoney = earliest([
    ...txns.map((t) => t.date),
    ...payments.map((p) => p.date),
    ...live(d.incomeOverrides).map((o) => `${o.monthKey}-28`),
  ])
  const cycles: Cycle[] = [current]
  if (firstMoney) {
    for (let c = shiftCycle(current, s.cycleStartDay, -1), i = 0; i < 240 && cycleEndISO(c) >= firstMoney; i++) {
      cycles.unshift(c)
      c = shiftCycle(c, s.cycleStartDay, -1)
    }
  }

  // ---- Monthly summary ----
  const monthly: Cell[][] = []
  const incomeRows: Cell[][] = []
  for (const c of cycles) {
    const k = keptForCycle(c, txns, d.incomeSources, d.incomeOverrides, payments)
    const inMonth = txns.filter((t) => t.date >= k.start && t.date <= k.end)
    const groupSum = (g: string) =>
      money(inMonth.reduce((n, t) => ((category.get(t.categoryId)?.group ?? 'other') === g ? n + t.amount : n), 0))
    const done = c.key !== current.key
    const target = savingsTargetFor(s, c.key)
    const any = k.hasSpending
    monthly.push([
      c.key, k.start, k.end, done ? 'Complete' : 'In progress', money(k.income),
      any ? money(k.spent) : null, any ? money(k.kept) : null, any && k.income > 0 ? k.kept / k.income : null,
      target, any && done && target > 0 ? k.kept >= target : null,
      any ? groupSum('fixed') : null, any ? groupSum('discretionary') : null, any ? groupSum('other') : null, inMonth.length,
    ])
    const lines = resolveIncome(d.incomeSources, d.incomeOverrides, c.key, payments, { start: k.start, end: k.end }).lines
    for (const l of lines) {
      const basis = l.tracked
        ? l.overridden ? 'Set for the month + payments' : 'Payments'
        : l.overridden ? 'Set for the month' : 'Usual amount (assumed)'
      incomeRows.push([c.key, l.source.name, money(l.amount), basis])
    }
  }

  // ---- Category by month: one row per category and month, ready to pivot ----
  const catMonth: Cell[][] = []
  for (const c of cycles) {
    const start = cycleStartISO(c)
    const end = cycleEndISO(c)
    const sums = new Map<string, { spent: number; n: number }>()
    for (const t of txns) {
      if (t.date < start || t.date > end) continue
      const e = sums.get(t.categoryId) ?? { spent: 0, n: 0 }
      sums.set(t.categoryId, { spent: e.spent + t.amount, n: e.n + 1 })
    }
    for (const [id, e] of [...sums].sort((a, b) => b[1].spent - a[1].spent)) {
      const cat = category.get(id)
      catMonth.push([c.key, catName(id), cat ? GROUP[cat.group] : null, money(e.spent), e.n, cat && cat.monthlyBudget > 0 ? cat.monthlyBudget : null])
    }
  }

  // ---- Daily: spending and health side by side ----
  // Blank means nothing was being recorded yet; 0 means recorded as nothing.
  const firstTxn = txns[0]?.date ?? null
  const firstFast = fasts.length ? toISO(new Date(fasts[0].startAt)) : null
  const firstDay = earliest([firstTxn, firstFast, weights[0]?.date, steps[0]?.id].filter((x): x is string => !!x))
  const spentOn = new Map<string, number>()
  const countOn = new Map<string, number>()
  for (const t of txns) {
    spentOn.set(t.date, (spentOn.get(t.date) ?? 0) + t.amount)
    countOn.set(t.date, (countOn.get(t.date) ?? 0) + 1)
  }
  const stepsOn = new Map(steps.map((e) => [e.id, e]))
  const weighed = new Map(weights.map((w) => [w.date, w.kg])) // the last entry of a day wins
  const ratio = kcalPerStep(steps)
  const height = d.healthProfile?.heightCm ?? null
  const daily: Cell[][] = []
  for (let day = firstDay; day && day <= today; day = addDaysISO(day, 1)) {
    const e = stepsOn.get(day)
    const k = e ? dayKcal(e, ratio) : null
    const tracking = firstTxn != null && day >= firstTxn
    daily.push([
      day, weekday(day), cycleOf(day),
      tracking ? money(spentOn.get(day) ?? 0) : null, tracking ? countOn.get(day) ?? 0 : null,
      firstFast && day >= firstFast ? hours(fastHoursBetween(fasts, startMs(day), startMs(addDaysISO(day, 1)), now)) : null,
      e?.steps, k?.kcal, k ? (k.estimated ? 'Estimated' : 'Entered') : null,
      e && height ? hours(walkingKm(e.steps, height, d.healthProfile?.sex ?? null)) : null,
      weighed.get(day),
    ])
  }

  // ---- Net worth ----
  const assets = live(d.assets)
  const firstSnap = earliest(live(d.netWorthSnapshots).map((x) => x.id))
  const firstWorth = earliest([firstSnap, firstTxn && monthKeyOf(firstTxn), monthKeyOf(today)].filter((x): x is string => !!x))!
  const [fy, fm] = firstWorth.split('-').map(Number)
  const [ty, tm] = today.split('-').map(Number)
  const snap = new Map(live(d.netWorthSnapshots).map((x) => [x.id, x]))
  const thisMonth = monthKeyOf(today)
  const worth = assets.length || snap.size
    ? buildWorthHistory(d.netWorthSnapshots, d.assets, Math.min(240, (ty - fy) * 12 + (tm - fm) + 1), today)
    : []

  const w = d.wellbeing
  const fp = d.fastProfile
  const hp = d.healthProfile
  const settingRows: Cell[][] = [
    ['Currency', s.currency],
    ['Budget month starts on day', s.cycleStartDay],
    ['Savings target per month', s.savingsTarget],
    ...Object.entries(s.savingsTargets ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]): Cell[] => [k === '0000-00' ? 'Savings target before the first change' : `Savings target from ${k}`, v]),
    ['Just for me, per month', w?.forMeMonthly],
    ['Just for me category', w?.forMeCategoryId ? catName(w.forMeCategoryId) : null],
    ['Past emergency', w?.emergencyLabel],
    ['Past emergency cost', w?.emergencyAmount],
    ['Fasting plan', fp ? regimenLabel(fp.regimen) : null],
    ...(fp?.baselineAt != null
      ? ([
          ['Fasting carried over: up to', fp.baselineDate],
          ['Fasting carried over: total hours', fp.baselineHours],
          ['Fasting carried over: streak (days)', fp.baselineStreak],
          ['Fasting carried over: longest fast (hours)', fp.baselineLongestHours],
        ] as Cell[][])
      : []),
    ['Daily step goal', hp?.stepGoal],
    ['Daily active kcal goal', hp?.kcalGoal],
    ['Height (cm)', hp?.heightCm],
    ['Year of birth', hp?.birthYear],
    ['Sex (for calorie formulas)', hp?.sex],
  ].filter((r) => r[1] != null && r[1] !== '') as Cell[][]

  const sheets: Sheet[] = [
    {
      name: 'Transactions',
      columns: [
        { header: 'Date', type: 'date' }, { header: 'Day' , width: 8 }, { header: 'Budget month', type: 'month' },
        { header: 'Amount', type: 'money' }, { header: 'Category', width: 22 }, { header: 'Group' }, { header: 'Wallet' },
        { header: 'Wallet type' }, { header: 'Note', width: 36 }, { header: 'How it was added' },
        { header: 'Matched to statement' }, { header: 'Has receipt' }, { header: 'Recorded at', type: 'datetime' },
      ],
      rows: txns.map((t) => {
        const c = category.get(t.categoryId)
        const a = account.get(t.accountId)
        return [
          t.date, weekday(t.date), cycleOf(t.date), money(t.amount), catName(t.categoryId), c ? GROUP[c.group] : null,
          walletName(t.accountId), a ? walletTypeLabel(a.type) : null, t.note, SOURCE[t.source] ?? t.source,
          !!t.reconciled, !!t.receiptPath, t.createdAt ? clockIn(t.createdAt, currentTimeZone()) : null,
        ]
      }),
    },
    {
      name: 'Monthly summary',
      columns: [
        { header: 'Budget month', type: 'month' }, { header: 'From', type: 'date' }, { header: 'To', type: 'date' }, { header: 'Status' },
        { header: 'Income', type: 'money' }, { header: 'Spent', type: 'money' }, { header: 'Kept', type: 'money' },
        { header: 'Kept % of income', type: 'percent' }, { header: 'Savings target', type: 'money' }, { header: 'Target met' },
        { header: 'Fixed', type: 'money' }, { header: 'Discretionary', type: 'money' }, { header: 'Other', type: 'money' },
        { header: 'Transactions', type: 'integer' },
      ],
      rows: monthly,
    },
    {
      name: 'Category by month',
      columns: [
        { header: 'Budget month', type: 'month' }, { header: 'Category', width: 22 }, { header: 'Group' }, { header: 'Spent', type: 'money' },
        { header: 'Transactions', type: 'integer' }, { header: 'Budget now', type: 'money' },
      ],
      rows: catMonth,
    },
    {
      name: 'Daily',
      columns: [
        { header: 'Date', type: 'date' }, { header: 'Day', width: 8 }, { header: 'Budget month', type: 'month' }, { header: 'Spent', type: 'money' },
        { header: 'Transactions', type: 'integer' }, { header: 'Hours fasted', type: 'number' }, { header: 'Steps', type: 'integer' },
        { header: 'Active kcal', type: 'integer' }, { header: 'Kcal basis' }, { header: 'Distance km', type: 'number' }, { header: 'Weight kg', type: 'number' },
      ],
      rows: daily,
    },
    {
      name: 'Income by month',
      columns: [{ header: 'Budget month', type: 'month' }, { header: 'Income stream', width: 24 }, { header: 'Amount', type: 'money' }, { header: 'Based on', width: 30 }],
      rows: incomeRows,
    },
    {
      name: 'Income payments',
      columns: [{ header: 'Date', type: 'date' }, { header: 'Budget month', type: 'month' }, { header: 'Income stream', width: 24 }, { header: 'Amount', type: 'money' }, { header: 'Note', width: 36 }],
      rows: payments.map((p) => [p.date, cycleOf(p.date), stream.get(p.sourceId)?.name ?? 'Unknown', money(p.amount), p.note]),
    },
    {
      name: 'Recurring',
      columns: [
        { header: 'Name', width: 26 }, { header: 'Amount', type: 'money' }, { header: 'How often' }, { header: 'Per month', type: 'money' },
        { header: 'Category', width: 22 }, { header: 'Wallet' }, { header: 'Starts', type: 'date' }, { header: 'Ends', type: 'date' }, { header: 'Status' },
      ],
      rows: live(d.recurring).map((r) => [
        r.name, money(r.amount), cadenceLabel(r), money(monthlyEquivalent(r)), catName(r.categoryId), walletName(r.accountId),
        r.startDate, r.endDate, !r.active ? 'Paused' : hasEnded(r, today) ? 'Ended' : 'Active',
      ]),
    },
    {
      name: 'Categories',
      columns: [{ header: 'Category', width: 22 }, { header: 'Group' }, { header: 'Monthly budget', type: 'money' }, { header: 'Archived' }],
      rows: d.categories.map((c) => [c.name, GROUP[c.group], c.monthlyBudget > 0 ? c.monthlyBudget : null, !!c.archived]),
    },
    {
      name: 'Wallets',
      columns: [{ header: 'Wallet', width: 22 }, { header: 'Type' }, { header: 'Archived' }],
      rows: d.accounts.map((a) => [a.name, walletTypeLabel(a.type), !!a.archived]),
    },
    {
      name: 'Net worth items',
      columns: [
        { header: 'Name', width: 26 }, { header: 'Kind' }, { header: 'Part of' }, { header: 'Value today', type: 'money' },
        { header: 'Last entered', type: 'money' }, { header: 'Entered on', type: 'date' }, { header: 'Added monthly', type: 'money' }, { header: 'In safety net' },
      ],
      rows: assets.map((a) => {
        const sign = a.kind === 'debt' ? -1 : 1 // so the column adds up to net worth
        return [a.name, KIND[a.kind] ?? a.kind, a.group, money(sign * assetValue(a, today)), money(sign * a.amount), a.asOf, a.monthlyAdd || null, inSafetyNet(a)]
      }),
    },
    {
      name: 'Net worth by month',
      columns: [{ header: 'Month', type: 'month' }, { header: 'Net worth', type: 'money' }, { header: 'Safety net', type: 'money' }, { header: 'Basis' }],
      rows: worth.map((p) => [
        p.key, money(p.value),
        p.key === thisMonth ? money(assets.filter(inSafetyNet).reduce((n, a) => n + assetValue(a, today), 0)) : snap.has(p.key) ? money(snap.get(p.key)!.safetyNet) : null,
        p.key === thisMonth ? 'Today' : p.estimated ? 'Estimated' : 'Recorded',
      ]),
    },
    {
      name: 'Fasts',
      columns: [
        { header: 'Started', type: 'datetime' }, { header: 'Ended', type: 'datetime' }, { header: 'Hours', type: 'number' }, { header: 'Goal hours', type: 'number' },
        { header: 'Goal met' }, { header: 'Plan' }, { header: 'Note', width: 36 }, { header: 'Timezone', width: 20 },
      ],
      rows: fasts.map((f) => {
        const h = elapsedMs(f, now) / 3_600_000
        const ended = f.endAt != null
        return [
          clockIn(f.startAt, f.tz), ended ? clockIn(f.endAt!, f.tz) : 'Still running', hours(h), f.goalHours,
          ended || h >= f.goalHours ? h >= f.goalHours - 1e-9 : null, regimenLabel(f.regimen), f.note, f.tz,
        ]
      }),
    },
    {
      name: 'Weight',
      columns: [{ header: 'Date', type: 'date' }, { header: 'Weight kg', type: 'number' }, { header: 'Note', width: 36 }],
      rows: weights.map((x) => [x.date, x.kg, x.note]),
    },
    { name: 'Settings', columns: [{ header: 'Setting', width: 44 }, { header: 'Value', width: 24 }], rows: settingRows },
  ]

  const about: Cell[][] = [
    ['Exported', clockIn(now, currentTimeZone())],
    ['Currency', s.currency],
    ['Budget month', s.cycleStartDay === 1 ? 'A calendar month' : `Starts on day ${s.cycleStartDay}, named after the month it starts in`],
    ['Amounts', 'Spending is positive; refunds are negative. Kept = income minus spent.'],
    ['Blank cells', 'Nothing was recorded. A 0 means recorded as nothing.'],
    ['Assumed income', 'Months where you never set a figure use the usual amount of that stream. See "Based on" in Income by month.'],
    ['Budgets', 'Only the current budget is kept, so past months are shown next to today\'s budget.'],
    ['Estimates', 'Net worth marked Estimated and kcal marked Estimated are calculated, not recorded. Distance is always estimated from steps and height.'],
    ['Later dates', 'Daily and monthly sheets stop at the current month. Anything dated later is only in Transactions and Income payments.'],
    ['Fasting history', 'Fasts from before this app are only totals, listed in Settings.'],
    ['Not a backup', 'This file cannot be restored into the app. Use Back up for that.'],
    ...sheets.map((x): Cell[] => [`Sheet: ${x.name}`, `${x.rows.length} rows`]),
  ]
  return [{ name: 'About', columns: [{ header: 'About this file', width: 28 }, { header: 'Details', width: 110 }], rows: about }, ...sheets]
}

export async function downloadSpreadsheet(): Promise<void> {
  const [
    accounts, categories, transactions, recurring, settings, incomeSources, incomeOverrides, incomePayments,
    assets, wellbeing, fasts, fastProfile, weights, netWorthSnapshots, steps, healthProfile,
  ] = await Promise.all([
    db.accounts.toArray(), db.categories.toArray(), db.transactions.toArray(), db.recurring.toArray(), db.settings.get('singleton'),
    db.incomeSources.toArray(), db.incomeOverrides.toArray(), db.incomePayments.toArray(), db.assets.toArray(), db.wellbeing.get('singleton'),
    db.fasts.toArray(), db.fastProfile.get('profile'), db.weights.toArray(), db.netWorthSnapshots.toArray(), db.steps.toArray(), db.healthProfile.get('health'),
  ])
  if (!settings) throw new Error('Nothing to export yet.')
  const bytes = buildXlsx(buildSheets({
    accounts, categories, transactions, recurring, settings, incomeSources, incomeOverrides, incomePayments,
    assets, wellbeing, fasts, fastProfile, weights, netWorthSnapshots, steps, healthProfile,
  }))
  const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `vigor-data-${toISO(new Date())}.xlsx`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000) // some phones read the file a moment after the click
}
