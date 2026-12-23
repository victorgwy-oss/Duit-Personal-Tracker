import { useMemo, useState } from 'react'
import Sheet from './Sheet'
import { ChevronLeft, ChevronRight } from './icons'
import { PhaseIcon } from './PhaseIcon'
import {
  useAllTransactions,
  useAssets,
  useCategories,
  useFasts,
  useRecurring,
  useSettings,
  useSteps,
  useWeights,
} from '../hooks/useData'
import { fmtSteps } from '../lib/steps'
import { computeWeek, weekLabel, weekStartOf, type WeekReview } from '../lib/weekly'
import { addDaysISO } from '../lib/wins'
import { formatMoney, todayISO } from '../lib/format'
import { fmtHours } from '../lib/fasting'
import { tint } from '../lib/ui'

// "▼ 0.4 kg", "▲ 0.4 kg" or "no change". Never coloured good or bad.
export function fmtWeightChange(change: number): string {
  if (change === 0) return 'no change'
  return `${change < 0 ? '▼' : '▲'} ${Math.abs(change).toFixed(1)} kg`
}

// Which week Home offers: on Sunday the week that's ending, on Monday the one
// that just ended. Other days: none.
export function reviewWeekForToday(today: string = todayISO()): string | null {
  const day = new Date().getDay()
  if (day === 0) return weekStartOf(today)
  if (day === 1) return addDaysISO(weekStartOf(today), -7)
  return null
}

function useWeek(start: string): WeekReview | null {
  const txns = useAllTransactions()
  const categories = useCategories()
  const fasts = useFasts()
  const weights = useWeights()
  const assets = useAssets()
  const rules = useRecurring()
  const steps = useSteps()
  return useMemo(() => {
    if (!txns || !categories || !fasts || !weights || !assets || !rules || !steps) return null
    const ruleNames = new Map(rules.map((r) => [r.id, r.name]))
    return computeWeek({ txns, categories, fasts, weights, assets, ruleNames, steps }, start)
  }, [txns, categories, fasts, weights, assets, rules, steps, start])
}

// Home card, shown on Sunday and Monday.
export function WeeklyReviewCard({ onOpen }: { onOpen: (start: string) => void }) {
  const start = reviewWeekForToday()
  const week = useWeek(start ?? weekStartOf(todayISO()))
  const settings = useSettings()
  if (!start || !week || !week.hasAnything) return null
  const currency = settings?.currency ?? 'RM'
  return (
    <button
      onClick={() => onOpen(start)}
      className="hero relative overflow-hidden w-full rounded-3xl border border-violet-400/25 bg-gradient-to-br from-violet-500/20 via-ink-800/60 to-ink-900 p-4 mb-4 text-left active:scale-[0.99] transition rise"
    >
      <span className="pointer-events-none absolute -top-12 -right-8 h-36 w-36 rounded-full bg-violet-500/20 blur-3xl" />
      <div className="relative flex items-center gap-3">
        <span className="chip-icon h-10 w-10 bg-violet-400/20 text-lg">🗓️</span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold text-ink-100">Your week in review</span>
          <span className="block text-xs text-ink-400">{weekLabel(start)}</span>
        </span>
        <ChevronRight width={18} height={18} className="text-ink-400" />
      </div>
      <div className={`relative mt-3 grid gap-2 text-center ${week.weightAvg != null ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <div className="rounded-2xl bg-ink-950/40 border border-white/[0.05] py-2">
          <div className="text-[11px] text-ink-400">Spent</div>
          <div className="text-sm font-semibold text-ink-100 tabular-nums">{formatMoney(week.spent, currency)}</div>
        </div>
        <div className="rounded-2xl bg-ink-950/40 border border-white/[0.05] py-2">
          <div className="text-[11px] text-ink-400">Fasted</div>
          <div className="text-sm font-semibold text-ink-100 tabular-nums">{fmtHours(week.fastHours)} h</div>
        </div>
        {week.weightAvg != null && (
          <div className="rounded-2xl bg-ink-950/40 border border-white/[0.05] py-2">
            <div className="text-[11px] text-ink-400">Weight</div>
            <div className="text-sm font-semibold text-ink-100 tabular-nums">
              {week.weightChange != null ? fmtWeightChange(week.weightChange) : `${week.weightAvg.toFixed(1)} kg`}
            </div>
          </div>
        )}
      </div>
    </button>
  )
}

export default function WeeklyReviewSheet({
  open,
  initialStart,
  onClose,
}: {
  open: boolean
  initialStart: string | null
  onClose: () => void
}) {
  if (!open) return null
  return <Inner initialStart={initialStart ?? weekStartOf(todayISO())} onClose={onClose} />
}

function Inner({ initialStart, onClose }: { initialStart: string; onClose: () => void }) {
  const [start, setStart] = useState(initialStart)
  const week = useWeek(start)
  const settings = useSettings()
  const currency = settings?.currency ?? 'RM'
  const money = (n: number) => formatMoney(n, currency)

  return (
    <Sheet open onClose={onClose} title="Weekly review" full>
      <WeekSwitcher start={start} onChange={setStart} />

      {!week ? (
        <p className="text-ink-500 text-sm">Loading…</p>
      ) : !week.hasAnything ? (
        <p className="text-sm text-ink-500 text-center py-10">Nothing recorded this week.</p>
      ) : (
        <div className="space-y-4 pb-4">
          {/* Money headline */}
          <div className="hero relative overflow-hidden rounded-3xl border border-brand-500/25 bg-gradient-to-br from-brand-500/20 via-ink-800/60 to-ink-900 p-5">
            <span className="pointer-events-none absolute -top-14 -right-10 h-40 w-40 rounded-full bg-brand-500/20 blur-3xl" />
            <div className="relative text-sm text-ink-300">Spent this week</div>
            <div className="relative text-[30px] leading-tight font-bold text-white tabular-nums mt-1">{money(week.spent)}</div>
            <div className="relative text-xs mt-1">
              <SpendDelta now={week.spent} prev={week.prevSpent} money={money} />
            </div>
            <div className="relative text-xs text-ink-400 mt-0.5">
              {week.txnCount} transaction{week.txnCount === 1 ? '' : 's'}
            </div>
          </div>

          {week.topCategories.length > 0 && (
            <Block title="Where most of it went">
              {week.topCategories.map((c) => (
                <div key={c.category.id} className="flex items-center gap-3 py-2">
                  <span className="chip-icon h-9 w-9 text-base" style={{ backgroundColor: tint(c.category.color, 0.16) }}>
                    {c.category.icon}
                  </span>
                  <span className="flex-1 text-sm text-ink-200 truncate">{c.category.name}</span>
                  <span className="text-sm font-semibold text-ink-100 tabular-nums">{money(c.spent)}</span>
                </div>
              ))}
            </Block>
          )}

          {(week.bills.length > 0 || week.invested > 0) && (
            <Block title="Bills & automatic money">
              {week.bills.map((b, i) => (
                <div key={i} className="flex items-center justify-between py-1.5 text-sm">
                  <span className="text-ink-300 truncate pr-2">{b.name}</span>
                  <span className="text-ink-100 tabular-nums">{money(b.amount)}</span>
                </div>
              ))}
              {week.invested > 0 && (
                <div className="flex items-center justify-between py-1.5 text-sm">
                  <span className="text-good">Invested automatically</span>
                  <span className="text-good tabular-nums">+{money(week.invested)}</span>
                </div>
              )}
            </Block>
          )}

          <Block
            title={
              <span className="flex items-center gap-1.5">
                <PhaseIcon index={2} size={14} className="text-brand-400" /> Health
              </span>
            }
          >
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Mini label="Hours fasted" value={`${fmtHours(week.fastHours)} h`} sub={hoursDelta(week.fastHours, week.prevFastHours)} />
              <Mini label="Fasts done" value={String(week.fastsDone)} sub={week.fastsDone ? `${week.goalsMet} hit the goal` : undefined} />
              <Mini label="Longest" value={week.longestHours ? `${fmtHours(week.longestHours)} h` : '—'} />
              <Mini
                label="Average weight"
                value={week.weightAvg != null ? `${week.weightAvg.toFixed(1)} kg` : '—'}
                sub={week.weightChange != null ? fmtWeightChange(week.weightChange) : undefined}
              />
              {week.stepsDays > 0 && (
                <Mini
                  label="Steps a day"
                  value={fmtSteps(Math.round(week.stepsTotal / week.stepsDays))}
                  sub={`${fmtSteps(week.stepsTotal)} total${week.activeKcal ? ` · ${fmtSteps(week.activeKcal)} kcal` : ''} · ${week.stepsDays} day${week.stepsDays === 1 ? '' : 's'}`}
                />
              )}
            </div>
          </Block>
        </div>
      )}
    </Sheet>
  )
}

// ‹ 14–20 Dec › : steps a week at a time, never past this week.
export function WeekSwitcher({ start, onChange }: { start: string; onChange: (start: string) => void }) {
  const thisWeek = weekStartOf(todayISO())
  return (
    <div className="flex items-center gap-2 mb-4">
      <button
        onClick={() => onChange(addDaysISO(start, -7))}
        className="h-10 w-10 rounded-full bg-ink-800/70 border border-white/[0.06] text-ink-300 flex items-center justify-center"
        aria-label="Previous week"
      >
        <ChevronLeft width={18} height={18} />
      </button>
      <div className="flex-1 h-11 rounded-2xl bg-ink-800/50 border border-white/[0.06] flex flex-col items-center justify-center">
        <span className="text-sm font-semibold text-ink-100 leading-tight">{weekLabel(start)}</span>
        <span className="text-[11px] text-ink-500">
          {start === thisWeek ? 'This week (so far)' : start === addDaysISO(thisWeek, -7) ? 'Last week' : 'Mon – Sun'}
        </span>
      </div>
      <button
        onClick={() => onChange(addDaysISO(start, 7))}
        disabled={start >= thisWeek}
        className="h-10 w-10 rounded-full bg-ink-800/70 border border-white/[0.06] text-ink-300 flex items-center justify-center disabled:opacity-30"
        aria-label="Next week"
      >
        <ChevronRight width={18} height={18} />
      </button>
    </div>
  )
}

function SpendDelta({ now, prev, money }: { now: number; prev: number; money: (n: number) => string }) {
  if (prev <= 0) return <span className="text-ink-400">Nothing recorded the week before</span>
  const diff = now - prev
  if (Math.abs(diff) < 0.005) return <span className="text-ink-300">Same as last week</span>
  // Calm colours: spending less is good news; more is just information.
  return diff < 0 ? (
    <span className="text-good">{money(-diff)} less than last week</span>
  ) : (
    <span className="text-ink-300">{money(diff)} more than last week</span>
  )
}

function hoursDelta(now: number, prev: number): string | undefined {
  const d = Math.round(now - prev)
  if (prev <= 0 || d === 0) return undefined
  return `${d > 0 ? '+' : '−'}${Math.abs(d)} h vs last week`
}

export function Block({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="card !rounded-2xl px-4 py-3">
      <div className="text-xs font-semibold text-ink-400 mb-1">{title}</div>
      {children}
    </div>
  )
}

export function Mini({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-ink-950/40 border border-white/[0.05] px-3 py-2.5">
      <div className="text-[11px] text-ink-500">{label}</div>
      <div className="text-base font-semibold text-ink-100 tabular-nums">{value}</div>
      {sub && <div className="text-[11px] text-ink-400 mt-0.5">{sub}</div>}
    </div>
  )
}
