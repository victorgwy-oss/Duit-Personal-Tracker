// Step-count helpers. Pure, so they can be tested.
import type { StepEntry } from './types'
import { addDaysISO } from './wins'

export interface StepDay {
  date: string
  steps: number | null // null = not logged
}

// The `n` days ending on `today`, oldest first.
export function lastDays(entries: StepEntry[], today: string, n = 7): StepDay[] {
  const map = new Map(entries.filter((e) => !e.deleted).map((e) => [e.id, e.steps]))
  const out: StepDay[] = []
  for (let i = n - 1; i >= 0; i--) {
    const date = addDaysISO(today, -i)
    out.push({ date, steps: map.get(date) ?? null })
  }
  return out
}

// Average over the days that were logged (unlogged days aren't counted as 0).
export function averageLogged(days: StepDay[]): number | null {
  const logged = days.filter((d) => d.steps != null) as { date: string; steps: number }[]
  if (logged.length === 0) return null
  return Math.round(logged.reduce((s, d) => s + d.steps, 0) / logged.length)
}

export function stepsBetween(entries: StepEntry[], start: string, end: string): { total: number; days: number } {
  let total = 0
  let days = 0
  for (const e of entries) {
    if (e.deleted || e.id < start || e.id > end) continue
    total += e.steps
    days++
  }
  return { total, days }
}

export const fmtSteps = (n: number) => n.toLocaleString('en-MY')

// Your own kcal-per-step from days where Samsung Health's kcal was entered
// (it counts all active movement, so it runs higher than a walking formula).
export function kcalPerStep(entries: StepEntry[]): number | null {
  let k = 0
  let s = 0
  for (const e of entries) {
    if (e.deleted || e.kcal == null || e.kcal <= 0 || e.steps <= 0) continue
    k += e.kcal
    s += e.steps
  }
  return s > 0 ? k / s : null
}

// A day's active kcal: entered value, else an estimate from your own ratio.
export function dayKcal(e: { steps: number; kcal?: number | null }, ratio: number | null): { kcal: number; estimated: boolean } | null {
  if (e.kcal != null && e.kcal > 0) return { kcal: e.kcal, estimated: false }
  if (ratio != null) return { kcal: Math.round(e.steps * ratio), estimated: true }
  return null
}
