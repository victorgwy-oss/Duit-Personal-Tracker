// Net worth over time. Real monthly snapshots where we have them; earlier months
// are estimated by taking today's values and removing the automatic monthly
// contributions made since. That assumes other balances were unchanged, so those
// points are always labelled as estimates.

import type { Asset, NetWorthSnapshot } from './types'
import { addDaysISO, assetValue, contributionDates, summarizeWorth } from './wins'
import { todayISO } from './format'

export const monthKeyOf = (iso: string) => iso.slice(0, 7)

export function lastDayOfMonth(key: string): string {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(y, m, 0) // day 0 of next month
  return `${y}-${String(m).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function shiftMonth(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

// Net worth on `date`, estimated back from today's values: each automatic
// monthly investment is taken off for every month between then and now (even
// months before it was entered in the app, which is the point of estimating).
// No balance goes below zero; debts and plain balances are held at today's value.
export function estimateWorthAt(assets: Asset[], date: string, today: string = todayISO()): number {
  let worth = 0
  for (const a of assets) {
    if (a.deleted) continue
    const now = assetValue(a, today)
    if (a.kind === 'debt') {
      worth -= now
      continue
    }
    const back = { ...a, addSince: '1970-01-01' }
    const addedSince = contributionDates(back, addDaysISO(date, 1), today).length * (a.monthlyAdd ?? 0)
    worth += Math.max(0, now - addedSince)
  }
  return worth
}

export interface WorthPoint {
  key: string // YYYY-MM
  value: number
  estimated: boolean
}

// The last `months` calendar months, oldest first, ending with this month (live).
export function buildWorthHistory(
  snapshots: NetWorthSnapshot[],
  assets: Asset[],
  months: number,
  today: string = todayISO(),
): WorthPoint[] {
  const snap = new Map(snapshots.filter((s) => !s.deleted).map((s) => [s.id, s]))
  const current = monthKeyOf(today)
  const out: WorthPoint[] = []
  for (let i = months - 1; i >= 0; i--) {
    const key = shiftMonth(current, -i)
    if (key === current) {
      out.push({ key, value: summarizeWorth(assets, today).netWorth, estimated: false })
      continue
    }
    const s = snap.get(key)
    out.push(
      s
        ? { key, value: s.netWorth, estimated: false }
        : { key, value: estimateWorthAt(assets, lastDayOfMonth(key), today), estimated: true },
    )
  }
  return out
}
