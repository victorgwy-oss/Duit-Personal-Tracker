import { useEffect, useMemo, useRef, useState } from 'react'
import Sheet from '../components/Sheet'
import AmountField from '../components/AmountField'
import Keypad, { applyAmountKey } from '../components/Keypad'
import { PHASE_ICON_PATHS, PhaseIcon } from '../components/PhaseIcon'
import { ScreenHeader, SectionHeader } from '../components/ui'
import { useFastProfile, useFasts, useWeights } from '../hooks/useData'
import {
  addWeight,
  deleteFast,
  deleteWeight,
  endFast,
  resumeFast,
  saveFastProfile,
  startFast,
  updateFast,
} from '../lib/repo'
import {
  EVIDENCE_LABEL,
  PHASES,
  REGIMENS,
  computeStats,
  currentTimeZone,
  dateInZone,
  eatingWindowHours,
  elapsedMs,
  fmtClock,
  fmtDuration,
  fmtHours,
  goalHoursFor,
  lastCompletedFast,
  needsLongFastNote,
  phaseIndexAt,
  regimenLabel,
  runningFast,
  type Evidence,
} from '../lib/fasting'
import { formatDayLabel, fromISO, toISO } from '../lib/format'
import { useThemeText } from '../lib/theme'
import type { Fast, FastProfile, WeightEntry } from '../lib/types'

const H = 3_600_000

const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const fmtWhen = (ms: number) => `${formatDayLabel(toISO(new Date(ms)))}, ${fmtTime(ms)}`
// <input type="datetime-local"> works in the phone's local time.
function toLocalInput(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
const fromLocalInput = (s: string) => new Date(s).getTime()

interface Toast {
  text: string
  action?: { label: string; run: () => void }
}

export default function FastingScreen() {
  const t = useThemeText()
  const fasts = useFasts()
  const profile = useFastProfile()
  const weights = useWeights()

  // Tick every second while this tab is open.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const [toast, setToast] = useState<Toast | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  function showToast(t: Toast, ms = 6000) {
    setToast(t)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), ms)
  }

  const [regimenOpen, setRegimenOpen] = useState(false)
  const [switchoverOpen, setSwitchoverOpen] = useState(false)
  const [weightOpen, setWeightOpen] = useState(false)
  const [editing, setEditing] = useState<Fast | null>(null)
  const [phasesOpen, setPhasesOpen] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)

  const list = fasts ?? []
  const running = runningFast(list)
  const last = lastCompletedFast(list)
  const prof = profile
  const defaultGoal = prof ? goalHoursFor(prof.regimen, prof.customHours) : 16
  const goalHours = running ? running.goalHours : defaultGoal
  const elapsed = running ? elapsedMs(running, now) : 0
  const hours = elapsed / H
  const phaseIdx = running ? phaseIndexAt(hours) : -1
  const goalDone = !!running && hours >= running.goalHours
  const tzNow = currentTimeZone()

  // Stats only need minute precision.
  const minute = Math.floor(now / 60_000) * 60_000
  const stats = useMemo(
    () => computeStats(list, prof ?? null, minute, dateInZone(minute, tzNow)),
    [list, prof, minute, tzNow],
  )

  // Announce phase changes and reaching the goal while the app is open.
  const seen = useRef<{ id: string; phase: number; goal: boolean } | null>(null)
  useEffect(() => {
    if (!running) {
      seen.current = null
      return
    }
    const prev = seen.current
    if (prev && prev.id === running.id) {
      if (phaseIdx > prev.phase) showToast({ text: `New phase: ${PHASES[phaseIdx].name}` })
      if (!prev.goal && goalDone) showToast({ text: `Goal reached — ${fmtHours(running.goalHours)} h 🎉` })
    }
    seen.current = { id: running.id, phase: phaseIdx, goal: goalDone }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running?.id, phaseIdx, goalDone])

  async function onStart() {
    if (!prof) return
    await startFast({ goalHours: defaultGoal, regimen: prof.regimen })
  }

  async function onEnd() {
    if (!running) return
    const previousBest = computeStats(
      list.filter((f) => f.id !== running.id),
      prof ?? null,
      now,
      dateInZone(now, tzNow),
    ).longestHours
    const id = running.id
    await endFast(id, now)
    const record = hours > previousBest && previousBest > 0
    showToast(
      {
        text: record ? `New record: ${fmtHours(hours)} h! 🏆` : `Fast ended · ${fmtDuration(elapsed)}`,
        action: { label: 'Undo', run: () => resumeFast(id) },
      },
      8000,
    )
  }

  // Not fasting: is the eating window still open?
  const windowHours = last ? eatingWindowHours(last.goalHours) : null
  const windowEnds = last?.endAt != null && windowHours != null ? last.endAt + windowHours * H : null
  const inWindow = !running && windowEnds != null && now < windowEnds

  if (!prof) return <div className="p-6 text-ink-500">Loading…</div>

  const history = [...list].sort((a, b) => b.startAt - a.startAt).slice(0, 30)
  const nextPhase = running && phaseIdx < PHASES.length - 1 ? PHASES[phaseIdx + 1] : null

  return (
    <div className="px-5 pt-6 pb-16 safe-top">
      <ScreenHeader
        title={t('Fast', 'Trial of hunger')}
        right={
          <button
            onClick={() => setRegimenOpen(true)}
            className="px-3.5 py-2 rounded-full bg-ink-800/70 border border-white/[0.08] text-sm text-ink-100 font-medium mb-0.5 active:scale-95 transition"
          >
            {regimenLabel(running ? running.regimen : prof.regimen)} · {fmtHours(goalHours)} h ▾
          </button>
        }
      />

      {prof.baselineAt == null && (
        <button
          onClick={() => setSwitchoverOpen(true)}
          className="w-full text-left rounded-2xl border border-brand-500/40 bg-brand-500/10 p-4 mb-4"
        >
          <div className="text-sm font-semibold text-brand-400">Bring over your records</div>
          <div className="text-xs text-ink-300 mt-0.5">
            Carry your streak, longest fast and total hours over from your old app — do it right after you end a fast
            there.
          </div>
        </button>
      )}

      {/* Timer */}
      <div className="relative overflow-hidden card p-5 mb-4 rise">
        <span
          className={`pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 h-56 w-56 rounded-full blur-3xl ${
            goalDone ? 'bg-good/15' : running ? 'bg-brand-500/15' : 'bg-brand-500/[0.06]'
          }`}
        />
        <Ring goalHours={goalHours} hours={hours} active={!!running} done={goalDone}>
          {running ? (
            <>
              <div className="text-xs text-ink-400">
                {goalDone ? 'Goal reached' : 'Elapsed'} ·{' '}
                <span className={`font-semibold tabular-nums ${goalDone ? 'text-good' : 'text-ink-200'}`}>
                  {Math.floor((hours / running.goalHours) * 100)}%
                </span>
              </div>
              <div className="text-4xl font-bold text-ink-100 tabular-nums mt-0.5">{fmtClock(elapsed)}</div>
              <div className="text-xs text-ink-400 mt-1">
                {goalDone
                  ? `+${fmtDuration(elapsed - running.goalHours * H)} over goal`
                  : `${fmtDuration(running.goalHours * H - elapsed)} to go`}
              </div>
              <div className="text-xs font-medium text-brand-400 mt-2 px-6 flex items-center justify-center gap-1">
                <PhaseIcon index={phaseIdx} size={14} />
                {PHASES[phaseIdx].name}
              </div>
            </>
          ) : inWindow && windowEnds != null ? (
            <>
              <div className="text-xs text-ink-400">Eating window</div>
              <div className="text-3xl font-bold text-ink-100 tabular-nums mt-0.5">{fmtDuration(windowEnds - now)}</div>
              <div className="text-xs text-ink-400 mt-1">left · closes {fmtTime(windowEnds)}</div>
            </>
          ) : (
            <>
              <div className="text-xs text-ink-400">Not fasting</div>
              <div className="text-2xl font-bold text-ink-100 mt-0.5">Ready when you are</div>
              {last?.endAt != null && (
                <div className="text-xs text-ink-400 mt-1">Last fast {fmtDuration(elapsedMs(last, now))}</div>
              )}
            </>
          )}
        </Ring>

        {running && (
          <div className="mt-4 grid grid-cols-2 gap-2 text-center">
            <button onClick={() => setEditing(running)} className="relative rounded-2xl bg-ink-950/40 border border-white/[0.05] py-2.5">
              <div className="text-[11px] text-ink-500">Started · edit</div>
              <div className="text-sm text-ink-100">{fmtWhen(running.startAt)}</div>
            </button>
            <div className="relative rounded-2xl bg-ink-950/40 border border-white/[0.05] py-2.5">
              <div className="text-[11px] text-ink-500">Goal at</div>
              <div className="text-sm text-ink-100">{fmtWhen(running.startAt + running.goalHours * H)}</div>
            </div>
          </div>
        )}
        {running && running.tz !== tzNow && (
          <p className="text-[11px] text-ink-500 mt-2 text-center">
            Started in {running.tz.replace(/_/g, ' ')} time · shown in your current time zone. The duration is exact.
          </p>
        )}

        <button
          onClick={running ? () => setConfirmEnd(true) : onStart}
          className={`relative mt-4 w-full py-4 rounded-2xl font-semibold text-lg active:scale-[0.99] transition ${
            running
              ? 'bg-ink-800 text-ink-100 border border-white/10'
              : 'bg-gradient-to-b from-brand-400 to-brand-500 text-ink-950 shadow-lg shadow-brand-500/25'
          }`}
        >
          {running ? 'End fast' : `Start ${fmtHours(defaultGoal)} h fast`}
        </button>
      </div>

      {/* Current phase */}
      {running && (
        <div className="card !rounded-2xl p-4 mb-4 rise">
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-sm font-semibold text-ink-100 flex items-center gap-2">
              <span className="h-7 w-7 rounded-full bg-brand-500/15 text-brand-400 flex items-center justify-center shrink-0">
                <PhaseIcon index={phaseIdx} size={16} />
              </span>
              {PHASES[phaseIdx].name}
            </span>
            <EvidenceBadge e={PHASES[phaseIdx].evidence} />
          </div>
          <p className="text-sm text-ink-300">{PHASES[phaseIdx].summary}</p>
          {PHASES[phaseIdx].note && <p className="text-xs text-ink-500 mt-1.5">{PHASES[phaseIdx].note}</p>}
          {nextPhase && (
            <p className="text-xs text-ink-400 mt-2">
              Next: <span className="text-ink-200">{nextPhase.name}</span> at {nextPhase.startHour} h · in{' '}
              {fmtDuration(nextPhase.startHour * H - elapsed)} ({fmtTime(running.startAt + nextPhase.startHour * H)})
            </p>
          )}
        </div>
      )}

      {needsLongFastNote(goalHours, hours) && (
        <div className="rounded-2xl border border-warn/30 bg-warn/10 p-3 mb-4 text-xs text-ink-300">
          <span className="font-semibold text-warn">Long fasts: </span>
          drink water and keep up electrolytes (salt, potassium, magnesium). Stop if you feel faint, confused or unwell,
          check with your doctor if you take medication, and break the fast gently with a small meal.
        </div>
      )}

      {/* Phase timeline */}
      <section className="mb-6">
        <button
          onClick={() => setPhasesOpen(!phasesOpen)}
          className="w-full flex items-center justify-between text-sm font-semibold text-ink-300 mb-2"
        >
          <span>Fasting phases</span>
          <span className="text-xs text-ink-500">{phasesOpen ? 'Hide' : 'Show all'}</span>
        </button>
        {phasesOpen && (
          <div className="space-y-2">
            {PHASES.map((p, i) => {
              const state = !running ? 'idle' : i < phaseIdx ? 'done' : i === phaseIdx ? 'now' : 'next'
              const end = PHASES[i + 1]?.startHour
              return (
                <div
                  key={p.name}
                  className={`rounded-xl border px-3 py-2.5 ${
                    state === 'now' ? 'border-brand-500/50 bg-brand-500/10' : 'border-ink-700 bg-ink-800/60'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`text-xs w-14 shrink-0 tabular-nums ${state === 'done' ? 'text-good' : 'text-ink-500'}`}>
                      {state === 'done' ? '✓ ' : ''}
                      {end != null ? `${p.startHour}–${end} h` : `${p.startHour} h+`}
                    </span>
                    <span
                      className={`text-sm flex-1 flex items-center gap-1.5 ${state === 'next' || state === 'idle' ? 'text-ink-300' : 'text-ink-100'}`}
                    >
                      <PhaseIcon index={i} size={14} className={state === 'now' ? 'text-brand-400' : 'text-ink-500'} />
                      {p.name}
                    </span>
                    {running && state === 'next' && (
                      <span className="text-[11px] text-ink-500">{fmtTime(running.startAt + p.startHour * H)}</span>
                    )}
                  </div>
                  <p className="text-xs text-ink-500 mt-1 ml-16">{p.summary}</p>
                  <div className="ml-16 mt-1">
                    <EvidenceBadge e={p.evidence} />
                  </div>
                </div>
              )
            })}
            <p className="text-[11px] text-ink-500">
              Timings are approximate: a carb-heavy last meal delays the switch to fat burning, and activity and
              metabolism shift everything. Badges show how solid the evidence is.
            </p>
          </div>
        )}
      </section>

      {/* Stats */}
      <section className="mb-6">
        <SectionHeader title="Your record" />
        <div className="grid grid-cols-2 gap-2">
          <Stat label="Current streak" value={`${stats.streak.toLocaleString('en-MY')} days`} />
          <Stat label="Longest fast" value={`${fmtHours(stats.longestHours)} h`} />
          <Stat label="Total fasting" value={`${Math.floor(stats.totalHours).toLocaleString('en-MY')} h`} />
          <Stat label="Total days" value={`${stats.totalDays.toLocaleString('en-MY')} d ${stats.totalDaysRemHours} h`} />
          <Stat
            label="Last 7 days"
            value={stats.last7Count ? `${stats.last7Count} · avg ${fmtHours(stats.last7AvgHours)} h` : '—'}
          />
          <Stat label="Goals met" value={stats.completed ? `${stats.goalsMet} of ${stats.completed}` : '—'} />
        </div>
        {prof.baselineAt != null && (
          <button onClick={() => setSwitchoverOpen(true)} className="text-xs text-ink-500 mt-2">
            Includes records carried over on {formatDayLabel(prof.baselineDate ?? toISO(new Date(prof.baselineAt)))} ·{' '}
            <span className="text-brand-400">edit</span>
          </button>
        )}
      </section>

      {/* Weight */}
      <WeightCard weights={weights ?? []} onOpen={() => setWeightOpen(true)} />

      {/* History */}
      <section className="mb-4">
        <SectionHeader title="History" />
        {history.length === 0 ? (
          <p className="text-sm text-ink-500 text-center py-6">Your fasts will show up here.</p>
        ) : (
          <div className="card !rounded-2xl px-1.5 py-1 divide-y divide-white/[0.04]">
            {history.map((f) => {
              const dur = elapsedMs(f, now)
              const met = dur >= f.goalHours * H
              return (
                <button
                  key={f.id}
                  onClick={() => setEditing(f)}
                  className="w-full flex items-center gap-3 py-3 px-2 rounded-xl hover:bg-white/[0.03] active:bg-white/[0.05] transition text-left"
                >
                  <span
                    className={`h-10 w-10 rounded-xl flex items-center justify-center text-sm shrink-0 ${
                      f.endAt == null ? 'bg-brand-500/20 text-brand-400' : met ? 'bg-good/15 text-good' : 'bg-ink-800 text-ink-400'
                    }`}
                  >
                    {f.endAt == null ? '⏱' : met ? '✓' : '·'}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-ink-100">{formatDayLabel(toISO(new Date(f.startAt)))}</div>
                    <div className="text-xs text-ink-500 truncate">
                      {fmtTime(f.startAt)} → {f.endAt != null ? fmtTime(f.endAt) : 'now'} · {regimenLabel(f.regimen)}
                      {f.note ? ` · ${f.note}` : ''}
                    </div>
                  </div>
                  <span className="text-sm font-medium text-ink-100 tabular-nums">{fmtDuration(dur)}</span>
                </button>
              )
            })}
          </div>
        )}
      </section>

      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 w-[calc(100%-2.5rem)] max-w-sm z-50 rounded-2xl bg-ink-800/95 backdrop-blur border border-white/10 shadow-2xl shadow-black/50 px-4 py-3 flex items-center gap-3">
          <span className="flex-1 text-sm text-ink-100">{toast.text}</span>
          {toast.action && (
            <button
              onClick={() => {
                toast.action?.run()
                setToast(null)
              }}
              className="text-sm font-semibold text-brand-400"
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}

      <Sheet open={confirmEnd && !!running} onClose={() => setConfirmEnd(false)} title="End your fast?">
        {running && (
          <div>
            <div className="rounded-2xl bg-ink-800/60 border border-ink-700 p-4 text-center mb-4">
              <div className="text-3xl font-bold text-ink-100 tabular-nums">{fmtDuration(elapsed)}</div>
              <div className={`text-sm mt-1 ${goalDone ? 'text-good' : 'text-warn'}`}>
                {goalDone
                  ? `Goal of ${fmtHours(running.goalHours)} h reached 🎉`
                  : `${fmtDuration(running.goalHours * H - elapsed)} short of your ${fmtHours(running.goalHours)} h goal`}
              </div>
              <div className="text-xs text-ink-500 mt-1">
                {PHASES[phaseIdx].name} · started {fmtWhen(running.startAt)}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setConfirmEnd(false)}
                className="py-3.5 rounded-2xl bg-ink-800 border border-ink-700 text-ink-100 font-semibold"
              >
                Keep fasting
              </button>
              <button
                onClick={() => {
                  setConfirmEnd(false)
                  void onEnd()
                }}
                className="py-3.5 rounded-2xl bg-brand-500 text-ink-950 font-semibold"
              >
                End fast
              </button>
            </div>
          </div>
        )}
      </Sheet>
      <RegimenSheet open={regimenOpen} onClose={() => setRegimenOpen(false)} profile={prof} running={running} />
      {switchoverOpen && <SwitchoverSheet profile={prof} onClose={() => setSwitchoverOpen(false)} />}
      {weightOpen && <WeightSheet weights={weights ?? []} onClose={() => setWeightOpen(false)} />}
      {editing && (
        <FastEditor
          fast={list.find((f) => f.id === editing.id) ?? editing}
          isLatest={editing.id === last?.id && !running}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

// The ring is a 300° gauge with the gap at the bottom, so the start and the goal never overlap.
// Phase icons sit on the track where each phase begins; a knob rides the progress tip.
const ARC_START = 210 // degrees clockwise from 12 o'clock
const ARC_SWEEP = 300

function Ring({
  goalHours,
  hours,
  active,
  done,
  children,
}: {
  goalHours: number
  hours: number
  active: boolean
  done: boolean
  children: React.ReactNode
}) {
  const S = 252
  const c = S / 2
  const r = 106
  const pt = (deg: number): [number, number] => {
    const a = (deg * Math.PI) / 180
    return [c + r * Math.sin(a), c - r * Math.cos(a)]
  }
  const [sx, sy] = pt(ARC_START)
  const [ex, ey] = pt(ARC_START + ARC_SWEEP)
  const arc = `M ${sx} ${sy} A ${r} ${r} 0 1 1 ${ex} ${ey}`
  const p = active ? Math.min(Math.max(hours / goalHours, 0), 1) : 0
  const current = active ? phaseIndexAt(hours) : -1

  // Phase markers that fall within this goal; skip one that would crowd the previous marker.
  const markers: { i: number; deg: number }[] = []
  let prev = -Infinity
  PHASES.forEach((ph, i) => {
    if (ph.startHour > goalHours) return
    const deg = ARC_START + (ARC_SWEEP * ph.startHour) / goalHours
    if (deg - prev < 16) return
    markers.push({ i, deg })
    prev = deg
  })

  const icon = (i: number, x: number, y: number, size: number, cls: string) => (
    <g transform={`translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`} className={cls}>
      <path
        d={PHASE_ICON_PATHS[i]}
        fill="none"
        stroke="currentColor"
        strokeWidth={(1.7 * 24) / size}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  )
  const [kx, ky] = pt(ARC_START + ARC_SWEEP * p)

  return (
    <div className="relative mx-auto" style={{ width: S, height: S }}>
      <svg viewBox={`0 0 ${S} ${S}`} className="w-full h-full">
        <path d={arc} fill="none" stroke="currentColor" strokeWidth="14" strokeLinecap="round" className="text-ink-800" />
        {p > 0 && (
          <path
            d={arc}
            pathLength={100}
            fill="none"
            stroke="currentColor"
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={`${p * 100} 100`}
            className={done ? 'text-good' : 'text-brand-500'}
            style={{ transition: 'stroke-dasharray 1s linear' }}
          />
        )}
        {markers.map(({ i, deg }) => {
          const [x, y] = pt(deg)
          const reached = active && hours >= PHASES[i].startHour
          return (
            <g key={i}>
              <circle cx={x} cy={y} r={12} fill="currentColor" className="text-ink-900" />
              <circle
                cx={x}
                cy={y}
                r={12}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                className={reached ? (done ? 'text-good' : 'text-brand-500') : 'text-ink-700'}
              />
              {icon(i, x, y, 14, reached ? 'text-ink-100' : 'text-ink-500')}
            </g>
          )
        })}
        {active && (
          <g>
            <circle cx={kx} cy={ky} r={19} fill="currentColor" className="text-ink-100" />
            <circle
              cx={kx}
              cy={ky}
              r={19}
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              className={done ? 'text-good' : 'text-brand-500'}
            />
            {icon(current, kx, ky, 20, 'text-ink-950')}
          </g>
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  )
}

function EvidenceBadge({ e }: { e: Evidence }) {
  const cls =
    e === 'established' ? 'bg-good/15 text-good' : e === 'varies' ? 'bg-warn/15 text-warn' : 'bg-ink-700 text-ink-300'
  return <span className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded ${cls}`}>{EVIDENCE_LABEL[e]}</span>
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-gradient-to-b from-ink-800/70 to-ink-900/80 px-3.5 py-3">
      <div className="text-[11px] text-ink-500">{label}</div>
      <div className="text-base font-semibold text-ink-100 tabular-nums mt-0.5">{value}</div>
    </div>
  )
}

// ---- Regimen ----

function RegimenSheet({
  open,
  onClose,
  profile,
  running,
}: {
  open: boolean
  onClose: () => void
  profile: FastProfile
  running: Fast | undefined
}) {
  async function choose(regimen: string, customHours = profile.customHours) {
    await saveFastProfile({ regimen, customHours })
    if (running) await updateFast(running.id, { regimen, goalHours: goalHoursFor(regimen, customHours) })
  }
  return (
    <Sheet open={open} onClose={onClose} title="Fasting plan">
      <div className="grid grid-cols-2 gap-2">
        {REGIMENS.filter((r) => r.id !== 'custom').map((r) => {
          const active = profile.regimen === r.id
          return (
            <button
              key={r.id}
              onClick={() => choose(r.id).then(onClose)}
              className={`text-left rounded-xl border px-3 py-2.5 ${
                active ? 'border-brand-500 bg-brand-500/15' : 'border-ink-700 bg-ink-800'
              }`}
            >
              <div className={`text-base font-semibold ${active ? 'text-brand-400' : 'text-ink-100'}`}>{r.label}</div>
              <div className="text-[11px] text-ink-400">
                {r.hours} h fast · {r.hint}
              </div>
            </button>
          )
        })}
      </div>
      <div
        className={`mt-3 rounded-xl border p-3 ${
          profile.regimen === 'custom' ? 'border-brand-500 bg-brand-500/15' : 'border-ink-700 bg-ink-800'
        }`}
      >
        <div className="text-sm font-semibold text-ink-100 mb-2">Custom goal</div>
        <AmountField
          value={profile.customHours}
          onChange={(n) => (n > 0 ? choose('custom', Math.round(n * 10) / 10) : undefined)}
          currency=""
          suffix="h"
          title="Custom fasting goal"
        />
      </div>
      <p className="text-xs text-ink-500 mt-3">
        {running ? 'This also updates the goal of the fast you’re on now.' : 'Used for your next fast.'}
      </p>
    </Sheet>
  )
}

// ---- Switchover from the old app ----

function SwitchoverSheet({ profile, onClose }: { profile: FastProfile; onClose: () => void }) {
  const first = profile.baselineAt == null
  // Pre-filled with the records shared when this tracker was set up (18 Dec 2026).
  const [longest, setLongest] = useState(first ? 137 : profile.baselineLongestHours)
  const [streak, setStreak] = useState(first ? 2315 : profile.baselineStreak)
  const [hours, setHours] = useState(first ? 35951 : profile.baselineHours)

  async function save() {
    const at = profile.baselineAt ?? Date.now()
    await saveFastProfile({
      baselineAt: at,
      baselineDate: profile.baselineDate ?? dateInZone(at, currentTimeZone()),
      baselineLongestHours: longest,
      baselineStreak: Math.round(streak),
      baselineHours: hours,
    })
    onClose()
  }

  return (
    <Sheet open onClose={onClose} title={first ? 'Bring over your records' : 'Carried-over records'}>
      <div className="space-y-4">
        {first && (
          <p className="text-sm text-ink-300">
            Do this <span className="text-ink-100 font-medium">right after you end a fast in your old app</span>, before
            starting the next one, and check these numbers against what it shows. Then start your next fast here.
          </p>
        )}
        <Field label="Longest fast">
          <AmountField value={longest} onChange={setLongest} currency="" suffix="h" title="Longest fast (hours)" />
        </Field>
        <Field label="Current streak (days with a fast)">
          <AmountField value={streak} onChange={setStreak} currency="" suffix="days" title="Current streak (days)" />
        </Field>
        <Field label="Total fasting time">
          <AmountField value={hours} onChange={setHours} currency="" suffix="h" title="Total fasting hours" />
          <p className="text-xs text-ink-500 mt-1.5">
            = {Math.floor(hours / 24).toLocaleString('en-MY')} days {Math.floor(hours - Math.floor(hours / 24) * 24)} h
            (your “total fast days” is this number ÷ 24)
          </p>
        </Field>
        <button onClick={save} className="w-full py-3 rounded-xl bg-brand-500 text-ink-950 font-semibold">
          {first ? 'Carry over my records' : 'Save'}
        </button>
      </div>
    </Sheet>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-ink-400 mb-1.5">{label}</div>
      {children}
    </div>
  )
}

// ---- Edit a fast ----

function FastEditor({ fast, isLatest, onClose }: { fast: Fast; isLatest: boolean; onClose: () => void }) {
  const running = fast.endAt == null
  const [start, setStart] = useState(toLocalInput(fast.startAt))
  const [end, setEnd] = useState(fast.endAt != null ? toLocalInput(fast.endAt) : '')
  const [goal, setGoal] = useState(fast.goalHours)
  const [note, setNote] = useState(fast.note)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const startMs = fromLocalInput(start)
  const endMs = running ? null : fromLocalInput(end)
  const nowMs = Date.now() + 60_000
  const error = Number.isNaN(startMs)
    ? 'Pick a start time.'
    : startMs > nowMs
      ? 'The start can’t be in the future.'
      : endMs != null && (Number.isNaN(endMs) || endMs <= startMs)
        ? 'The end has to be after the start.'
        : endMs != null && endMs > nowMs
          ? 'The end can’t be in the future.'
          : ''

  async function save() {
    if (error) return
    await updateFast(fast.id, {
      startAt: startMs,
      ...(endMs != null ? { endAt: endMs } : {}),
      goalHours: goal > 0 ? goal : fast.goalHours,
      note: note.trim(),
    })
    onClose()
  }

  return (
    <Sheet open onClose={onClose} title={running ? 'Current fast' : 'Edit fast'}>
      <div className="space-y-4">
        <Field label="Started">
          <input
            type="datetime-local"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className="w-full bg-ink-800 border border-ink-700 rounded-xl px-3 py-2.5 text-ink-100"
          />
        </Field>
        {!running && (
          <Field label="Ended">
            <input
              type="datetime-local"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              className="w-full bg-ink-800 border border-ink-700 rounded-xl px-3 py-2.5 text-ink-100"
            />
          </Field>
        )}
        <Field label="Goal">
          <AmountField value={goal} onChange={setGoal} currency="" suffix="h" title="Fasting goal (hours)" />
        </Field>
        <Field label="Note">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="How did it go? (optional)"
            className="w-full bg-ink-800 border border-ink-700 rounded-xl px-3 py-2.5 text-sm text-ink-100 placeholder:text-ink-500"
          />
        </Field>
        {error && <p className="text-sm text-bad">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button
            onClick={async () => {
              if (!confirmDelete) return setConfirmDelete(true)
              await deleteFast(fast.id)
              onClose()
            }}
            className="px-4 py-3 rounded-xl border border-bad/40 text-bad text-sm"
          >
            {confirmDelete ? 'Tap again to delete' : 'Delete'}
          </button>
          <button
            onClick={save}
            disabled={!!error}
            className="flex-1 py-3 rounded-xl bg-brand-500 text-ink-950 font-semibold disabled:opacity-40"
          >
            Save
          </button>
        </div>
        {isLatest && (
          <button
            onClick={async () => {
              await resumeFast(fast.id)
              onClose()
            }}
            className="w-full py-2.5 rounded-xl bg-ink-800 border border-ink-700 text-ink-300 text-sm"
          >
            Ended by mistake? Resume this fast
          </button>
        )}
      </div>
    </Sheet>
  )
}

// ---- Weight ----

function sortedWeights(weights: WeightEntry[]): WeightEntry[] {
  return [...weights].sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date.localeCompare(b.date)))
}

function WeightCard({ weights, onOpen }: { weights: WeightEntry[]; onOpen: () => void }) {
  const sorted = sortedWeights(weights)
  const latest = sorted[sorted.length - 1]
  // Change over ~30 days: compare with the last entry on or before 30 days ago.
  const monthAgo = latest
    ? [...sorted].reverse().find((w) => w.date <= toISO(new Date(fromISO(latest.date).getTime() - 30 * 86_400_000)))
    : undefined
  const ref = monthAgo ?? (sorted.length > 1 ? sorted[0] : undefined)
  const delta = latest && ref ? latest.kg - ref.kg : null
  const points = sorted.slice(-30)

  return (
    <button onClick={onOpen} className="w-full text-left card !rounded-2xl p-4 mb-6 active:scale-[0.99] transition">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs text-ink-400">Weight</div>
          {latest ? (
            <>
              <div className="text-2xl font-bold text-ink-100 tabular-nums mt-0.5">{latest.kg} kg</div>
              <div className="text-xs text-ink-500 mt-0.5">
                {delta != null && Math.abs(delta) >= 0.05
                  ? `${delta < 0 ? '▼' : '▲'} ${Math.abs(delta).toFixed(1)} kg ${monthAgo ? 'in 30 days' : 'since first entry'}`
                  : formatDayLabel(latest.date)}
              </div>
            </>
          ) : (
            <div className="text-sm text-ink-300 mt-1">Log your weight to see a trend next to your fasting.</div>
          )}
        </div>
        {points.length > 1 ? <Sparkline values={points.map((w) => w.kg)} /> : <span className="text-sm text-brand-400">+ Log</span>}
      </div>
    </button>
  )
}

function Sparkline({ values }: { values: number[] }) {
  const w = 110
  const h = 40
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * w},${h - 4 - ((v - min) / span) * (h - 8)}`)
    .join(' ')
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="text-brand-400 shrink-0">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

function WeightSheet({ weights, onClose }: { weights: WeightEntry[]; onClose: () => void }) {
  const [kg, setKg] = useState('')
  const [date, setDate] = useState(toISO(new Date()))
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const recent = sortedWeights(weights).reverse().slice(0, 20)
  const value = parseFloat(kg || '0')

  async function save() {
    if (!(value > 0)) return
    await addWeight({ date, kg: Math.round(value * 100) / 100 })
    setKg('')
  }

  return (
    <Sheet open onClose={onClose} title="Weight" full>
      <div className="flex flex-col gap-4">
        <div className="text-center">
          <div className="text-5xl font-bold text-ink-100 tabular-nums">
            {kg || '0'}
            <span className="text-2xl text-ink-500 ml-1">kg</span>
          </div>
          {recent[0] && <div className="text-xs text-ink-500 mt-1">Last: {recent[0].kg} kg</div>}
        </div>
        <label className="flex items-center justify-between gap-3 bg-ink-800 border border-ink-700 rounded-xl px-3 py-2.5 text-sm">
          <span className="text-ink-400">Date</span>
          <input
            type="date"
            value={date}
            max={toISO(new Date())}
            onChange={(e) => setDate(e.target.value || toISO(new Date()))}
            className="bg-transparent text-ink-100 focus:outline-none"
          />
        </label>
        <Keypad onPress={(k) => setKg((p) => applyAmountKey(p, k))} />
        <button
          onClick={save}
          disabled={!(value > 0)}
          className="w-full py-3 rounded-xl bg-brand-500 text-ink-950 font-semibold disabled:opacity-40"
        >
          Save weight
        </button>

        {recent.length > 0 && (
          <div>
            <div className="text-xs text-ink-400 mb-1.5">Recent</div>
            <div className="space-y-1">
              {recent.map((w) => (
                <div key={w.id} className="flex items-center gap-3 py-1.5">
                  <span className="text-sm text-ink-300 flex-1">{formatDayLabel(w.date)}</span>
                  <span className="text-sm text-ink-100 tabular-nums">{w.kg} kg</span>
                  <button
                    onClick={async () => {
                      if (confirmId !== w.id) return setConfirmId(w.id)
                      await deleteWeight(w.id)
                      setConfirmId(null)
                    }}
                    className={`text-xs px-2 py-1 rounded ${confirmId === w.id ? 'text-bad' : 'text-ink-500'}`}
                  >
                    {confirmId === w.id ? 'Delete?' : '✕'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  )
}
