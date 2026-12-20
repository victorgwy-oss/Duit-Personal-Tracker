import { useEffect, useMemo, useState } from 'react'
import {
  useAccounts,
  useCategories,
  useIncomeOverrides,
  useIncomePayments,
  useFasts,
  useIncomeSources,
  useRecurring,
  useSettings,
  useTransactionsInRange,
} from '../hooks/useData'
import { describeCover, useWins, type WinsPicture } from '../hooks/useWins'
import { getCycle, shiftCycle, cycleStartISO, cycleEndISO, cycleProgress } from '../lib/cycle'
import { computeDashboard } from '../lib/selectors'
import { resolveIncome } from '../lib/income'
import { forMeSpent } from '../lib/wins'
import { formatMoney, formatMoneyShort, formatShortDate, fromISO } from '../lib/format'
import { greeting, rise, tint } from '../lib/ui'
import { cadenceLabel } from '../lib/recurring'
import {
  CalendarIcon,
  CameraIcon,
  CardIcon,
  CheckIcon,
  ChevronLeft,
  ChevronRight,
  PieIcon,
  TargetIcon,
  TrendUpIcon,
  WalletIcon,
} from '../components/icons'
import { PhaseIcon } from '../components/PhaseIcon'
import { SectionHeader } from '../components/ui'
import WeeklyReviewSheet, { WeeklyReviewCard } from '../components/WeeklyReview'
import { useFantasyName, useThemeText } from '../lib/theme'
import IncomeSheet from '../components/IncomeSheet'
import BudgetSheet from '../components/BudgetSheet'
import GroundingSheet from '../components/GroundingSheet'
import AssetsSheet from '../components/AssetsSheet'
import WellbeingSheet from '../components/WellbeingSheet'
import HallOfDeeds, { GameCelebration, LevelChip, QuestLine } from '../components/HallOfDeeds'
import { PHASES, elapsedMs, fmtDurationSec, phaseIndexAt, runningFast } from '../lib/fasting'

export default function Dashboard({ onScan, onOpenFast }: { onScan: () => void; onOpenFast?: () => void }) {
  const settings = useSettings()
  const t = useThemeText()
  const fantasyName = useFantasyName()
  const hello = t(greeting(), `${greeting()}, ${fantasyName.trim() || 'adventurer'}`)
  const wins = useWins()
  const [offset, setOffset] = useState(0)
  const [incomeOpen, setIncomeOpen] = useState(false)
  const [budgetOpen, setBudgetOpen] = useState(false)
  const [groundingOpen, setGroundingOpen] = useState(false)
  const [assetsOpen, setAssetsOpen] = useState(false)
  const [wellbeingOpen, setWellbeingOpen] = useState(false)
  const [reviewWeek, setReviewWeek] = useState<string | null>(null)
  const [hallOpen, setHallOpen] = useState(false)

  const cycle = useMemo(() => {
    if (!settings) return null
    const base = getCycle(settings.cycleStartDay)
    return offset === 0 ? base : shiftCycle(base, settings.cycleStartDay, offset)
  }, [settings, offset])

  const startISO = cycle ? cycleStartISO(cycle) : '0000-00-00'
  const endISO = cycle ? cycleEndISO(cycle) : '0000-00-00'
  const txns = useTransactionsInRange(startISO, endISO)
  const categories = useCategories()
  const accounts = useAccounts()
  const recurring = useRecurring()
  const incomeSources = useIncomeSources()
  const incomeOverrides = useIncomeOverrides()
  const incomePayments = useIncomePayments()

  const cycleIncome = useMemo(
    () =>
      resolveIncome(incomeSources ?? [], incomeOverrides ?? [], cycle?.key ?? '', incomePayments ?? [], {
        start: startISO,
        end: endISO,
      }).total,
    [incomeSources, incomeOverrides, incomePayments, cycle, startISO, endISO],
  )

  const data = useMemo(() => {
    if (!cycle || !txns || !categories || !accounts || !recurring || !settings) return null
    return computeDashboard(txns, categories, accounts, recurring, settings, cycle, cycleIncome)
  }, [cycle, txns, categories, accounts, recurring, settings, cycleIncome])

  if (!settings || !cycle || !data) return <div className="p-6 text-ink-500">Loading…</div>

  const { fraction } = cycleProgress(cycle)
  const currency = settings.currency

  const perWalletTotal = data.perWallet.reduce((t, w) => t + Math.max(w.spent, 0), 0)
  const catMax = data.byCategory[0]?.spent ?? 0
  let n = 0 // entrance order

  return (
    <div className="px-5 pt-6 pb-16 safe-top">
      {/* Greeting */}
      <header className="mb-4 rise flex items-end justify-between gap-3" style={rise(n++)}>
        <div className="min-w-0">
          <div className="text-[13px] text-ink-400">
            {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
          </div>
          <h1 className={`screen-title ${hello.length > 24 ? 'text-[21px]' : 'text-[26px]'} leading-tight font-bold text-ink-100`}>
            {hello}
          </h1>
        </div>
        <LevelChip onOpen={() => setHallOpen(true)} />
      </header>
      <GameCelebration onOpen={() => setHallOpen(true)} />
      <HallOfDeeds open={hallOpen} onClose={() => setHallOpen(false)} currency={settings.currency} />

      <FastingChip onOpen={onOpenFast} />

      {/* Cycle switcher */}
      <div className="flex items-center gap-2 mb-5 rise" style={rise(n++)}>
        <button
          onClick={() => setOffset(offset - 1)}
          className="h-10 w-10 rounded-full bg-ink-800/70 border border-white/[0.06] text-ink-300 flex items-center justify-center active:scale-95 transition"
          aria-label="Previous cycle"
        >
          <ChevronLeft width={18} height={18} />
        </button>
        <div className="flex-1 h-12 rounded-2xl bg-ink-800/50 border border-white/[0.06] flex items-center justify-center gap-2.5 px-3 min-w-0">
          <span className="text-center min-w-0">
            <span className="block text-sm font-semibold text-ink-100 truncate leading-tight">{cycle.label}</span>
            <span className="block text-[11px] text-ink-500 truncate">
              {formatShortDate(startISO)} – {formatShortDate(endISO)}
            </span>
          </span>
          {offset === 0 && (
            <span className="text-[11px] font-medium text-brand-400 bg-brand-500/10 rounded-full px-2 py-0.5 shrink-0">
              {data.daysLeft}d left
            </span>
          )}
        </div>
        <button
          onClick={() => setOffset(offset + 1)}
          disabled={offset >= 0}
          className="h-10 w-10 rounded-full bg-ink-800/70 border border-white/[0.06] text-ink-300 flex items-center justify-center active:scale-95 transition disabled:opacity-30"
          aria-label="Next cycle"
        >
          <ChevronRight width={18} height={18} />
        </button>
      </div>

      {offset === 0 && <WeeklyReviewCard onOpen={setReviewWeek} />}

      {/* A gentle way in when money suddenly feels scary — instead of a bank app. */}
      <button
        onClick={() => setGroundingOpen(true)}
        className="w-full mb-4 rounded-2xl border border-good/15 bg-good/[0.06] px-4 py-3 text-left flex items-center gap-3 active:scale-[0.99] transition rise"
        style={rise(n++)}
      >
        <span className="chip-icon h-9 w-9 bg-good/15 text-lg">🌿</span>
        <span className="flex-1">
          <span className="block text-sm font-medium text-ink-100">Feeling broke?</span>
          <span className="block text-xs text-ink-400">Let's look at what's true today</span>
        </span>
        <ChevronRight width={18} height={18} className="text-ink-500" />
      </button>

      {/* Wins first: what you've built, not just what went out. */}
      <div className="rise" style={rise(n++)}>
        <WinsHero wins={wins} currency={currency} onManage={() => setAssetsOpen(true)} />
      </div>

      {/* Savings projection */}
      <div className="rise" style={rise(n++)}>
        <SavingsProjection data={data} currency={currency} onEditIncome={() => setIncomeOpen(true)} />
      </div>

      {/* Just for me: permission, not a limit. */}
      {wins && wins.wellbeing.forMeMonthly > 0 && (
        <div className="rise" style={rise(n++)}>
          <JustForMeCard
            fund={wins.wellbeing.forMeMonthly}
            spent={forMeSpent(txns ?? [], wins.wellbeing.forMeCategoryId, startISO, endISO)}
            fraction={fraction}
            currency={currency}
            onEdit={() => setWellbeingOpen(true)}
          />
        </div>
      )}

      {/* Spending this cycle, with the wallet split. */}
      <div className="card p-5 mb-4 rise" style={rise(n++)}>
        <div className="flex items-center gap-2.5">
          <span className="chip-icon h-8 w-8 bg-brand-500/15 text-brand-400">
            <WalletIcon width={17} height={17} />
          </span>
          <span className="text-sm text-ink-300">{t('Spent this cycle', 'Gold spent this moon')}</span>
        </div>
        <div className="text-[32px] leading-tight font-bold text-ink-100 mt-2 tabular-nums">
          {formatMoney(data.totalSpent, currency)}
        </div>
        {perWalletTotal > 0 && (
          <div className="flex h-2 rounded-full overflow-hidden bg-ink-800 mt-4 gap-0.5">
            {data.perWallet
              .filter((w) => w.spent > 0)
              .map(({ account, spent }) => (
                <div key={account.id} style={{ width: `${(spent / perWalletTotal) * 100}%`, backgroundColor: account.color }} />
              ))}
          </div>
        )}
        <div className="mt-4 space-y-2.5">
          {data.perWallet.map(({ account, spent }) => (
            <div key={account.id} className="flex items-center gap-3">
              <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: account.color }} />
              <span className="text-sm text-ink-300 flex-1">{account.name}</span>
              {perWalletTotal > 0 && spent > 0 && (
                <span className="text-xs text-ink-500 tabular-nums">{Math.round((spent / perWalletTotal) * 100)}%</span>
              )}
              <span className="text-sm font-medium text-ink-100 tabular-nums w-24 text-right">
                {formatMoney(spent, currency)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Credit card total so far, so the bill is never a surprise. */}
      <div className="rise" style={rise(n++)}>
        <CardBalanceTile balance={data.cardBalance} currency={currency} onScan={onScan} />
      </div>

      {/* Budget bars */}
      <section className="mt-6 rise" style={rise(n++)}>
        <SectionHeader
          icon={<TargetIcon width={15} height={15} />}
          title={t('Budgets', 'Provisions')}
          action={
            <button onClick={() => setBudgetOpen(true)} className="text-xs font-medium text-brand-400">
              {data.byCategory.some((c) => c.budget > 0) ? 'Edit' : '+ Add budget'}
            </button>
          }
        />
        {data.byCategory.some((c) => c.budget > 0) ? (
          <div className="card p-4 space-y-4">
            {data.byCategory
              .filter((c) => c.budget > 0)
              .map((c) => (
                <BudgetBar
                  key={c.category.id}
                  spent={c.spent}
                  budget={c.budget}
                  name={c.category.name}
                  icon={c.category.icon}
                  color={c.category.color}
                  currency={currency}
                  fraction={fraction}
                />
              ))}
          </div>
        ) : (
          <button
            onClick={() => setBudgetOpen(true)}
            className="w-full py-4 rounded-2xl border border-dashed border-ink-600 text-ink-400 text-sm"
          >
            Set a monthly cap on any category — food, transport, shopping…
          </button>
        )}
      </section>

      {/* Committed upcoming recurring */}
      {data.upcoming.length > 0 && (
        <section className="mt-6 rise" style={rise(n++)}>
          <SectionHeader
            icon={<CalendarIcon width={15} height={15} />}
            title={t('Still coming this cycle', 'Dragon still to be fed')}
            action={
              <span className="text-xs text-ink-400 tabular-nums">{formatMoney(data.remainingRecurring, currency)}</span>
            }
          />
          <div className="card divide-y divide-white/[0.05]">
            {data.upcoming.map((u, i) => {
              const d = fromISO(u.date)
              return (
                <div key={i} className="flex items-center gap-3 px-4 py-3">
                  <span className="date-seal chip-icon h-11 w-11 flex-col bg-ink-800 border border-white/[0.06] rounded-2xl leading-none">
                    <span className="text-[15px] font-bold text-ink-100">{d.getDate()}</span>
                    <span className="text-[10px] uppercase text-ink-500 mt-0.5">
                      {d.toLocaleDateString([], { month: 'short' })}
                    </span>
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-ink-100 truncate">{u.rule.name}</span>
                    <span className="block text-xs text-ink-500">{cadenceLabel(u.rule)}</span>
                  </span>
                  <span className="text-sm font-semibold text-ink-100 tabular-nums">{formatMoney(u.amount, currency)}</span>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Category breakdown */}
      {data.byCategory.length > 0 && (
        <section className="mt-6 pb-4 rise" style={rise(n++)}>
          <SectionHeader icon={<PieIcon width={15} height={15} />} title={t('Where it went', 'Where the gold went')} />
          <div className="card p-4 space-y-3.5">
            {data.byCategory.slice(0, 8).map((c) => (
              <div key={c.category.id} className="flex items-center gap-3">
                <span className="chip-icon h-9 w-9 text-base" style={{ backgroundColor: tint(c.category.color, 0.16) }}>
                  {c.category.icon}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-sm text-ink-200 truncate">{c.category.name}</span>
                    <span className="text-sm font-semibold text-ink-100 tabular-nums">{formatMoney(c.spent, currency)}</span>
                  </span>
                  <span className="block h-1.5 rounded-full bg-ink-800 mt-1.5 overflow-hidden">
                    <span
                      className="block h-full rounded-full"
                      style={{
                        width: `${catMax > 0 ? Math.max((c.spent / catMax) * 100, 2) : 0}%`,
                        backgroundColor: c.category.color,
                      }}
                    />
                  </span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <IncomeSheet open={incomeOpen} onClose={() => setIncomeOpen(false)} initialOffset={offset} />
      <GroundingSheet open={groundingOpen} onClose={() => setGroundingOpen(false)} />
      <AssetsSheet open={assetsOpen} onClose={() => setAssetsOpen(false)} />
      <WellbeingSheet open={wellbeingOpen} onClose={() => setWellbeingOpen(false)} />
      <BudgetSheet open={budgetOpen} onClose={() => setBudgetOpen(false)} />
      <WeeklyReviewSheet open={reviewWeek != null} initialStart={reviewWeek} onClose={() => setReviewWeek(null)} />
    </div>
  )
}

function WinsHero({
  wins,
  currency,
  onManage,
}: {
  wins: WinsPicture | null
  currency: string
  onManage: () => void
}) {
  const t = useThemeText()
  if (!wins) return null
  const { worth, coverUsual } = wins
  if (!worth.hasAny) {
    return (
      <button
        onClick={onManage}
        className="w-full rounded-3xl border border-dashed border-good/40 bg-good/5 p-5 mb-4 text-left"
      >
        <div className="text-sm font-semibold text-good">Your wins, not just your spending</div>
        <div className="text-xs text-ink-400 mt-1">
          Add your bank accounts, FD, investments and EPF. See everything you've built in one place, growing
          right here.
        </div>
      </button>
    )
  }
  return (
    <button
      onClick={onManage}
      className="hero relative overflow-hidden w-full rounded-3xl border border-good/25 p-6 mb-4 text-left bg-gradient-to-br from-emerald-500/25 via-cyan-500/10 to-ink-900 shadow-[0_16px_40px_-20px_rgba(52,211,153,0.45)] active:scale-[0.99] transition"
    >
      {/* soft glow */}
      <span className="pointer-events-none absolute -top-16 -right-10 h-44 w-44 rounded-full bg-good/25 blur-3xl" />
      <span className="pointer-events-none absolute -bottom-20 -left-10 h-40 w-40 rounded-full bg-brand-500/15 blur-3xl" />
      <div className="relative flex items-center justify-between">
        <span className="flex items-center gap-2 text-sm text-ink-200">
          <span className="chip-icon h-8 w-8 bg-good/20 text-good">
            <TrendUpIcon width={17} height={17} />
          </span>
          {t('Your net worth', 'Your treasury')}
        </span>
        <span className="text-xs text-ink-200 font-medium bg-white/10 rounded-full px-2.5 py-1">Update</span>
      </div>
      <div className="relative text-[38px] leading-tight font-bold text-white mt-3 tabular-nums">
        {formatMoney(worth.netWorth, currency)}
      </div>
      <div className="relative mt-3 flex flex-wrap gap-1.5 text-xs">
        {worth.safetyNet > 0 && (
          <span className="rounded-full bg-black/20 border border-white/10 px-2.5 py-1 text-ink-200">
            {t('🛟 Safety net', '🛡️ War chest')} {formatMoneyShort(worth.safetyNet, currency)}
            {coverUsual ? ` · ${describeCover(coverUsual)}` : ''}
          </span>
        )}
        {worth.monthlyInvesting > 0 && (
          <span className="rounded-full bg-good/15 border border-good/20 px-2.5 py-1 text-good">
            +{formatMoneyShort(worth.monthlyInvesting, currency)}
            {t('/mo invested', ' tribute each moon')}
          </span>
        )}
      </div>
      <QuestLine currency={currency} />
    </button>
  )
}

function JustForMeCard({
  fund,
  spent,
  fraction,
  currency,
  onEdit,
}: {
  fund: number
  spent: number
  fraction: number
  currency: string
  onEdit: () => void
}) {
  const left = fund - spent
  const pct = fund > 0 ? Math.min(Math.max(spent / fund, 0), 1) : 0
  const note =
    spent <= 0
      ? fraction >= 0.33
        ? "You haven't used any of it yet this month. It's already approved. It's there for you."
        : 'Already approved for you this month.'
      : left > 0
        ? `${formatMoney(left, currency)} still waiting for you this month.`
        : "You've enjoyed all of this month's fund. That's what it's for."
  return (
    <button
      onClick={onEdit}
      className="hero relative w-full rounded-3xl p-4 mb-4 border border-pink-400/20 bg-gradient-to-br from-pink-500/15 to-ink-900/60 text-left active:scale-[0.99] transition"
    >
      <div className="flex items-center gap-3 mb-3">
        <span className="chip-icon h-9 w-9 bg-pink-400/15 text-lg">💛</span>
        <span className="flex-1">
          <span className="block text-sm font-semibold text-pink-200">Just for me</span>
          <span className="block text-xs text-ink-400 tabular-nums">
            {formatMoney(Math.max(spent, 0), currency)} of {formatMoneyShort(fund, currency)} enjoyed
          </span>
        </span>
      </div>
      <div className="h-2 rounded-full bg-ink-800/80 overflow-hidden">
        <div className="h-full rounded-full bg-gradient-to-r from-pink-400 to-rose-300" style={{ width: `${pct * 100}%` }} />
      </div>
      <div className="text-xs text-ink-300 mt-2.5">{note}</div>
    </button>
  )
}

function CardBalanceTile({ balance, currency, onScan }: { balance: number; currency: string; onScan: () => void }) {
  return (
    <div className="card p-4 mb-4 flex items-center gap-3.5">
      <span className="chip-icon h-11 w-11 rounded-2xl bg-gradient-to-br from-pink-400/30 to-violet-500/20 text-pink-200">
        <CardIcon width={20} height={20} />
      </span>
      <div className="flex-1 min-w-0">
        <div className="text-xs text-ink-400">Credit card this cycle</div>
        <div className="text-[22px] leading-tight font-bold text-ink-100 tabular-nums">{formatMoney(balance, currency)}</div>
        <div className="text-[11px] text-ink-500 mt-0.5">Your next bill so far, so it's never a surprise</div>
      </div>
      <button
        onClick={onScan}
        className="h-10 px-3 rounded-xl bg-brand-500/15 border border-brand-500/25 text-brand-400 flex items-center gap-1.5 text-sm font-medium active:scale-95 transition shrink-0"
      >
        <CameraIcon width={17} height={17} /> Scan
      </button>
    </div>
  )
}

function SavingsProjection({
  data,
  currency,
  onEditIncome,
}: {
  data: ReturnType<typeof computeDashboard>
  currency: string
  onEditIncome: () => void
}) {
  const onTrack = data.onTrack
  const projected = data.projectedSavings
  const pct = data.savingsTarget > 0 ? Math.max(Math.min(projected / data.savingsTarget, 1), 0) : 0

  return (
    <div className={`card p-5 mb-4 ${onTrack ? '!border-good/25' : ''}`}>
      {/* Calm, not alarming: a lighter month is information, not a warning. */}
      <div className="flex items-center gap-2.5 mb-2">
        <span className={`chip-icon h-8 w-8 ${onTrack ? 'bg-good/15 text-good' : 'bg-brand-500/15 text-brand-400'}`}>
          {onTrack ? <CheckIcon width={17} height={17} /> : <TargetIcon width={17} height={17} />}
        </span>
        <span className={`text-sm font-semibold ${onTrack ? 'text-good' : 'text-ink-200'}`}>
          {onTrack ? 'On track to save' : 'A lighter month for savings'}
        </span>
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className="text-[30px] leading-tight font-bold text-ink-100 tabular-nums">
          {formatMoneyShort(projected, currency)}
        </div>
        <div className="text-xs text-ink-400 pb-1.5 tabular-nums">
          target {formatMoneyShort(data.savingsTarget, currency)}
        </div>
      </div>
      <div className="text-xs text-ink-500">left after spending &amp; bills</div>
      <div className="mt-3 h-2.5 rounded-full bg-ink-800 overflow-hidden">
        <div
          className={`h-full rounded-full bg-gradient-to-r ${onTrack ? 'from-emerald-500 to-good' : 'from-brand-600 to-brand-400'}`}
          style={{ width: `${pct * 100}%` }}
        />
      </div>

      {/* Breakdown so the figure reconciles line by line: income minus what
          you've spent and the bills still due. No run-rate guesswork. */}
      <div className="mt-4 rounded-2xl bg-ink-950/40 border border-white/[0.04] px-3.5 py-3 space-y-1.5 text-xs">
        <Line
          label="Income this month"
          value={data.income}
          currency={currency}
          action={
            <button onClick={onEditIncome} className="ml-2 text-brand-400 font-medium">
              Adjust →
            </button>
          }
        />
        <Line label="Spent so far" value={-data.totalSpent} currency={currency} />
        <Line label="Bills still due" value={-data.remainingRecurring} currency={currency} />
        <div className="h-px bg-ink-700/60 my-1.5" />
        <Line label="Projected savings" value={projected} currency={currency} strong />
      </div>
    </div>
  )
}

function Line({
  label,
  value,
  currency,
  strong,
  muted,
  action,
}: {
  label: string
  value: number
  currency: string
  strong?: boolean
  muted?: boolean
  action?: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between">
      <span className={`flex items-center ${muted ? 'text-ink-500' : strong ? 'text-ink-200' : 'text-ink-400'}`}>
        {label}
        {action}
      </span>
      <span
        className={`tabular-nums ${
          strong ? 'text-ink-100 font-semibold' : muted ? 'text-ink-500' : 'text-ink-300'
        }`}
      >
        {formatMoney(value, currency)}
      </span>
    </div>
  )
}

function BudgetBar({
  spent,
  budget,
  name,
  icon,
  color,
  currency,
  fraction,
}: {
  spent: number
  budget: number
  name: string
  icon: string
  color: string
  currency: string
  fraction: number
}) {
  const pct = budget > 0 ? spent / budget : 0
  const over = pct > 1
  // Pace line: where you "should" be if spending evenly through the cycle.
  const paceOk = pct <= fraction + 0.1
  // Calm colours: over budget is shown plainly in amber, never alarm red.
  const bar = over ? 'from-amber-500 to-warn' : paceOk ? 'from-emerald-500 to-good' : 'from-brand-600 to-brand-400'
  return (
    <div className="flex items-center gap-3">
      <span className="chip-icon h-9 w-9 text-base" style={{ backgroundColor: tint(color, 0.16) }}>
        {icon}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between gap-2 mb-1.5 text-sm">
          <span className="text-ink-200 truncate">{name}</span>
          <span className={`tabular-nums ${over ? 'text-warn' : 'text-ink-100'}`}>
            {formatMoney(spent, currency)} <span className="text-ink-500 text-xs">/ {formatMoneyShort(budget, currency)}</span>
          </span>
        </div>
        <div className="relative h-2 rounded-full bg-ink-800 overflow-hidden">
          <div className={`h-full rounded-full bg-gradient-to-r ${bar}`} style={{ width: `${Math.min(pct, 1) * 100}%` }} />
          {/* pace marker */}
          <div className="absolute top-0 h-full w-0.5 bg-ink-300/70" style={{ left: `${Math.min(fraction, 1) * 100}%` }} />
        </div>
      </div>
    </div>
  )
}

// While a fast is running, a status card at the top of Home that opens the Fast tab.
function FastingChip({ onOpen }: { onOpen?: () => void }) {
  const fasts = useFasts()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const running = runningFast(fasts ?? [])
  if (!running) return null
  const ms = elapsedMs(running, now)
  const pct = Math.min(ms / (running.goalHours * 3_600_000), 1)
  const phase = phaseIndexAt(ms / 3_600_000)
  const r = 17
  const c = 2 * Math.PI * r
  return (
    <button
      onClick={onOpen}
      className="w-full mb-4 card !rounded-2xl px-3.5 py-3 flex items-center gap-3 text-left active:scale-[0.99] transition rise"
    >
      <span className="relative h-11 w-11 shrink-0">
        <svg viewBox="0 0 44 44" className="h-11 w-11 -rotate-90">
          <circle cx="22" cy="22" r={r} fill="none" stroke="currentColor" strokeWidth="4" className="text-ink-800" />
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - pct)}
            className={pct >= 1 ? 'text-good' : 'text-brand-400'}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-brand-400">
          <PhaseIcon index={phase} size={16} />
        </span>
      </span>
      <div className="flex-1 min-w-0">
        <div className="text-sm text-ink-100">
          Fasting · <span className="font-semibold tabular-nums">{fmtDurationSec(ms)}</span>
        </div>
        <div className="text-xs text-ink-400 truncate">
          {PHASES[phase].name} · {Math.floor(pct * 100)}% of {running.goalHours} h
        </div>
      </div>
      <ChevronRight width={18} height={18} className="text-ink-500" />
    </button>
  )
}
