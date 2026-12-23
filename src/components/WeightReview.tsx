import { useMemo, useState } from 'react'
import Sheet from './Sheet'
import { Block, Mini, WeekSwitcher, fmtWeightChange } from './WeeklyReview'
import { useWeights } from '../hooks/useData'
import { weekLabel, weekStartOf, weightWeeks, type WeightWeek } from '../lib/weekly'
import { addDaysISO } from '../lib/wins'
import { todayISO } from '../lib/format'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// What a week's change is measured against: usually last week, but the last
// week with a weigh-in if some were skipped.
function against(w: WeightWeek): string {
  if (!w.prevStart) return ''
  return w.prevStart === addDaysISO(w.start, -7) ? 'vs the week before' : `vs ${weekLabel(w.prevStart)}`
}

// One week of weigh-ins against the week before, then the recent weeks.
export default function WeightReviewSheet({ onClose }: { onClose: () => void }) {
  const weights = useWeights()
  const weeks = useMemo(() => weightWeeks(weights ?? []), [weights])
  const [start, setStart] = useState(weekStartOf(todayISO()))
  const week = weeks.find((w) => w.start === start)
  const recent = [...weeks].reverse().slice(0, 8)

  return (
    <Sheet open onClose={onClose} title="Weekly weight" full>
      <WeekSwitcher start={start} onChange={setStart} />
      {!weights ? (
        <p className="text-ink-500 text-sm">Loading…</p>
      ) : (
        <div className="space-y-4 pb-4">
          {!week ? (
            <p className="text-sm text-ink-500 text-center py-8">No weigh-ins this week.</p>
          ) : (
            <>
              <div className="hero relative overflow-hidden rounded-3xl border border-brand-500/25 bg-gradient-to-br from-brand-500/20 via-ink-800/60 to-ink-900 p-5">
                <div className="text-sm text-ink-300">Average for the week</div>
                <div className="text-[30px] leading-tight font-bold text-white tabular-nums mt-1">{week.avg.toFixed(1)} kg</div>
                <div className="text-sm text-ink-300 tabular-nums mt-1">
                  {week.change == null ? 'Your first week of weigh-ins' : `${fmtWeightChange(week.change)} ${against(week)}`}
                </div>
              </div>

              <Block title="Day by day">
                <div className="grid grid-cols-7 gap-1 text-center py-1">
                  {DAYS.map((d, i) => {
                    const p = week.points.find((x) => x.date === addDaysISO(week.start, i))
                    return (
                      <div key={d}>
                        <div className="text-[11px] text-ink-500">{d}</div>
                        <div className={`text-[13px] tabular-nums mt-0.5 ${p ? 'text-ink-100 font-medium' : 'text-ink-600'}`}>
                          {p ? p.kg.toFixed(1) : '·'}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </Block>

              {week.points.length > 1 && (
                <div className="grid grid-cols-2 gap-2">
                  <Mini label="Lowest" value={`${week.low.toFixed(1)} kg`} />
                  <Mini label="Highest" value={`${week.high.toFixed(1)} kg`} />
                </div>
              )}
            </>
          )}

          {recent.length > 0 && (
            <Block title="Week by week">
              {recent.map((w) => (
                <button
                  key={w.start}
                  onClick={() => setStart(w.start)}
                  className={`w-full flex items-center gap-3 py-2 text-sm text-left ${w.start === start ? 'text-brand-400' : 'text-ink-300'}`}
                >
                  <span className="flex-1">{weekLabel(w.start)}</span>
                  <span className="text-xs text-ink-400 tabular-nums">{w.change == null ? 'first week' : fmtWeightChange(w.change)}</span>
                  <span className="w-16 text-right font-semibold text-ink-100 tabular-nums">{w.avg.toFixed(1)} kg</span>
                </button>
              ))}
            </Block>
          )}

          <p className="text-xs text-ink-500">
            Weight can move a kilo or two in a day from water, salt and food. The weekly average smooths that out, so it's
            a fairer picture than any single weigh-in.
          </p>
        </div>
      )}
    </Sheet>
  )
}
