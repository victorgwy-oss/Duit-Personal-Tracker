import { useMemo, useState } from 'react'
import { useAccounts, useAllTransactions, useCategories, useSettings } from '../hooks/useData'
import { computeAnalytics, type MonthPoint } from '../lib/analytics'
import { cycleEndISO, cycleStartISO } from '../lib/cycle'
import { formatDayLabel, formatMoney, formatMoneyShort } from '../lib/format'
import { CloseIcon, PieIcon, WalletIcon, ListIcon, ChartIcon } from '../components/icons'
import { EmptyState, ScreenHeader, SectionHeader, Segmented } from '../components/ui'
import { tint } from '../lib/ui'
import { TxnRow } from './Transactions'
import WeeklyReviewSheet from '../components/WeeklyReview'
import { useThemeText } from '../lib/theme'
import type { Account, Category, Transaction } from '../lib/types'

const RANGES = [3, 6, 12] as const
type Range = (typeof RANGES)[number]

export default function Analytics() {
  const t = useThemeText()
  const settings = useSettings()
  const txns = useAllTransactions()
  const categories = useCategories()
  const accounts = useAccounts()
  const [range, setRange] = useState<Range>(6)
  const [catId, setCatId] = useState<string | null>(null)
  // Tapping a month's bar opens that month: its categories, then every transaction.
  const [monthKey, setMonthKey] = useState<string | null>(null)
  const [monthCat, setMonthCat] = useState<string | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false)

  const data = useMemo(() => {
    if (!settings || !txns || !categories || !accounts) return null
    return computeAnalytics(txns, categories, accounts, settings.cycleStartDay, range, catId)
  }, [settings, txns, categories, accounts, range, catId])

  const currency = settings?.currency ?? 'RM'
  const selectedCat = catId ? (categories ?? []).find((c) => c.id === catId) ?? null : null
  const month = data && monthKey ? data.months.find((m) => m.cycle.key === monthKey) ?? null : null

  if (!data) return <div className="p-6 text-ink-500">Loading…</div>

  const empty = data.txnCount === 0

  function openMonth(key: string | null) {
    setMonthKey(key)
    setMonthCat(key ? catId : null)
  }

  return (
    <div className="px-5 pt-6 pb-16 safe-top">
      <ScreenHeader
        title={t('Analytics', 'Scrying pool')}
        right={
          <button
            onClick={() => setReviewOpen(true)}
            className="px-3.5 py-2 rounded-full bg-violet-500/15 border border-violet-400/25 text-sm text-violet-200 font-medium mb-0.5 active:scale-95 transition"
          >
            🗓️ Weekly review
          </button>
        }
      />
      <WeeklyReviewSheet open={reviewOpen} initialStart={null} onClose={() => setReviewOpen(false)} />

      {/* Range filter */}
      <Segmented
        className="mb-5"
        value={range}
        onChange={(r) => {
          setRange(r)
          openMonth(null)
        }}
        options={RANGES.map((r) => ({ value: r, label: `${r} months` }))}
      />

      {/* Active category filter chip */}
      {selectedCat && (
        <button
          onClick={() => {
            setCatId(null)
            setMonthCat(null)
          }}
          className="inline-flex items-center gap-2 mb-4 px-3 py-1.5 rounded-full bg-brand-500/15 border border-brand-500/40 text-brand-400 text-sm"
        >
          <span>{selectedCat.icon}</span>
          <span>{selectedCat.name}</span>
          <CloseIcon width={14} height={14} />
        </button>
      )}

      {/* Headline tiles */}
      <div className="grid grid-cols-3 gap-2 mb-6 rise">
        <StatTile label={selectedCat ? 'On this' : 'Total spent'} value={formatMoneyShort(data.rangeTotal, currency)} accent />
        <StatTile label="Avg / month" value={formatMoneyShort(data.avgPerMonth, currency)} />
        <StatTile label="Transactions" value={String(data.txnCount)} />
      </div>

      {empty ? (
        <EmptyState icon="📊" title="No spending in this range yet" />
      ) : (
        <>
          {/* Monthly trend */}
          <section className="mb-7 rise">
            <SectionHeader
              icon={<ChartIcon width={15} height={15} />}
              title={selectedCat ? `${selectedCat.name} over time` : 'Spending by month'}
            />
            <div className="card p-4">
              <TrendChart
                months={data.months}
                currency={currency}
                selected={monthKey}
                onSelect={(k) => openMonth(k === monthKey ? null : k)}
              />
            </div>
          </section>

          {month ? (
            <MonthDetail
              month={month}
              txns={txns ?? []}
              categories={categories ?? []}
              accounts={accounts ?? []}
              currency={currency}
              catFilter={monthCat}
              onCatFilter={setMonthCat}
              onClose={() => openMonth(null)}
            />
          ) : (
            <>
              {/* By category — hidden when already drilled into one */}
              {!selectedCat && data.byCategory.length > 0 && (
                <section className="mb-7 rise">
                  <SectionHeader icon={<PieIcon width={15} height={15} />} title="Where it goes" />
                  <p className="text-xs text-ink-500 -mt-1.5 mb-2.5 px-1">Tap a category to zoom in</p>
                  <div className="card p-4 space-y-3.5">
                    {data.byCategory.map((c) => (
                      <BreakdownBar
                        key={c.category.id}
                        icon={c.category.icon}
                        label={c.category.name}
                        color={c.category.color}
                        amount={c.spent}
                        share={c.share}
                        max={data.byCategory[0].spent}
                        currency={currency}
                        onClick={() => setCatId(c.category.id)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* By spending mode */}
              {data.byWalletType.length > 0 && (
                <section className="mb-7 rise">
                  <SectionHeader icon={<WalletIcon width={15} height={15} />} title="By spending mode" />
                  <p className="text-xs text-ink-500 -mt-1.5 mb-2.5 px-1">Which wallet the money left from</p>
                  <div className="card p-4 space-y-3.5">
                    {data.byWalletType.map((w) => (
                      <BreakdownBar
                        key={w.type}
                        label={w.label}
                        color={w.color}
                        amount={w.spent}
                        share={w.share}
                        max={data.byWalletType[0].spent}
                        currency={currency}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}

// One month: what it went on, then every transaction grouped by day.
function MonthDetail({
  month,
  txns,
  categories,
  accounts,
  currency,
  catFilter,
  onCatFilter,
  onClose,
}: {
  month: MonthPoint
  txns: Transaction[]
  categories: Category[]
  accounts: Account[]
  currency: string
  catFilter: string | null
  onCatFilter: (id: string | null) => void
  onClose: () => void
}) {
  const start = cycleStartISO(month.cycle)
  const end = cycleEndISO(month.cycle)
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts])

  const inMonth = useMemo(
    () => txns.filter((t) => !t.deleted && t.date >= start && t.date <= end),
    [txns, start, end],
  )
  const total = inMonth.reduce((s, t) => s + t.amount, 0)

  const byCat = useMemo(() => {
    const m = new Map<string, number>()
    for (const t of inMonth) m.set(t.categoryId, (m.get(t.categoryId) ?? 0) + t.amount)
    return [...m.entries()]
      .map(([id, spent]) => ({ category: categoryMap.get(id), spent }))
      .filter((x): x is { category: Category; spent: number } => !!x.category && x.spent > 0)
      .sort((a, b) => b.spent - a.spent)
  }, [inMonth, categoryMap])

  const shown = catFilter ? inMonth.filter((t) => t.categoryId === catFilter) : inMonth
  const days = useMemo(() => {
    const m = new Map<string, Transaction[]>()
    for (const t of shown) m.set(t.date, [...(m.get(t.date) ?? []), t])
    return [...m.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([date, items]) => ({
        date,
        items: items.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)),
        total: items.reduce((s, t) => s + t.amount, 0),
      }))
  }, [shown])
  const filterCat = catFilter ? categoryMap.get(catFilter) : null
  const shownTotal = shown.reduce((s, t) => s + t.amount, 0)

  return (
    <div className="rise">
      {/* Month header */}
      <div className="hero relative overflow-hidden rounded-3xl border border-brand-500/25 bg-gradient-to-br from-brand-500/20 via-ink-800/60 to-ink-900 p-5 mb-6">
        <span className="pointer-events-none absolute -top-14 -right-10 h-40 w-40 rounded-full bg-brand-500/20 blur-3xl" />
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <div className="text-sm text-ink-300">{month.cycle.label}</div>
            <div className="text-[30px] leading-tight font-bold text-white tabular-nums mt-1">
              {formatMoney(total, currency)}
            </div>
            <div className="text-xs text-ink-400 mt-0.5">
              {inMonth.length} transaction{inMonth.length === 1 ? '' : 's'}
            </div>
          </div>
          <button
            onClick={onClose}
            className="h-9 w-9 rounded-full bg-white/10 text-ink-200 flex items-center justify-center shrink-0"
            aria-label="Back to all months"
          >
            <CloseIcon width={16} height={16} />
          </button>
        </div>
      </div>

      {/* By category, this month */}
      {byCat.length > 0 && (
        <section className="mb-7">
          <SectionHeader icon={<PieIcon width={15} height={15} />} title="By category" />
          <p className="text-xs text-ink-500 -mt-1.5 mb-2.5 px-1">Tap a category to list only its spending</p>
          <div className="card p-4 space-y-3.5">
            {byCat.map((c) => (
              <BreakdownBar
                key={c.category.id}
                icon={c.category.icon}
                label={c.category.name}
                color={c.category.color}
                amount={c.spent}
                share={total > 0 ? c.spent / total : 0}
                max={byCat[0].spent}
                currency={currency}
                active={catFilter === c.category.id}
                dim={!!catFilter && catFilter !== c.category.id}
                onClick={() => onCatFilter(catFilter === c.category.id ? null : c.category.id)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Every transaction */}
      <section className="mb-7">
        <SectionHeader
          icon={<ListIcon width={15} height={15} />}
          title={filterCat ? `${filterCat.icon} ${filterCat.name}` : 'All transactions'}
          action={
            filterCat ? (
              <button
                onClick={() => onCatFilter(null)}
                className="text-xs text-brand-400 font-medium flex items-center gap-1"
              >
                {formatMoney(shownTotal, currency)} · Show all
              </button>
            ) : undefined
          }
        />
        {days.length === 0 ? (
          <p className="text-sm text-ink-500 py-6 text-center">Nothing recorded this month.</p>
        ) : (
          <div className="space-y-5">
            {days.map((d) => (
              <div key={d.date}>
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-xs font-semibold text-ink-300">{formatDayLabel(d.date)}</span>
                  <span className="text-xs text-ink-500 tabular-nums">{formatMoney(d.total, currency)}</span>
                </div>
                <div className="card !rounded-2xl px-1.5 py-1 divide-y divide-white/[0.04]">
                  {d.items.map((t) => (
                    <TxnRow
                      key={t.id}
                      t={t}
                      categoryMap={categoryMap}
                      accountMap={accountMap}
                      currency={currency}
                      onClick={() => {}}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function StatTile({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div
      className={`rounded-2xl border px-3 py-3 ${
        accent
          ? 'border-brand-500/25 bg-gradient-to-br from-brand-500/20 to-ink-900'
          : 'border-white/[0.06] bg-gradient-to-b from-ink-800/70 to-ink-900/80'
      }`}
    >
      <div className="text-[11px] text-ink-400 leading-tight">{label}</div>
      <div className="text-base font-bold text-ink-100 tabular-nums mt-1 truncate">{value}</div>
    </div>
  )
}

// Vertical bars, one series (brand). Tap a bar to open that month.
function TrendChart({
  months,
  currency,
  selected,
  onSelect,
}: {
  months: MonthPoint[]
  currency: string
  selected: string | null
  onSelect: (key: string) => void
}) {
  const max = Math.max(...months.map((m) => m.total), 1)
  const focused = selected ? months.find((m) => m.cycle.key === selected) ?? null : null

  return (
    <div>
      <div className="h-7 mb-1 text-center">
        {focused ? (
          <div className="text-sm">
            <span className="text-ink-100 font-semibold tabular-nums">{formatMoney(focused.total, currency)}</span>
            <span className="text-ink-500"> · {focused.cycle.label}</span>
          </div>
        ) : (
          <div className="text-xs text-ink-500 pt-1">Tap a month to see everything in it</div>
        )}
      </div>
      <div className="flex items-end gap-1.5 h-40">
        {months.map((m) => {
          const h = Math.max((m.total / max) * 100, m.total > 0 ? 3 : 0)
          const active = selected === m.cycle.key
          const dim = selected != null && !active
          return (
            <button
              key={m.cycle.key}
              onClick={() => onSelect(m.cycle.key)}
              className="flex-1 h-full flex flex-col justify-end items-center"
              aria-label={`${m.cycle.label}: ${formatMoney(m.total, currency)}`}
            >
              <div
                className={`w-full rounded-t-lg transition-all ${
                  active
                    ? 'bg-gradient-to-t from-brand-600 to-brand-400 shadow-[0_0_16px_rgba(34,211,238,0.45)]'
                    : dim
                      ? 'bg-brand-500/25'
                      : 'bg-gradient-to-t from-brand-600/70 to-brand-400/80'
                }`}
                style={{ height: `${h}%`, minHeight: m.total > 0 ? 3 : 0 }}
              />
            </button>
          )
        })}
      </div>
      <div className="flex gap-1.5 mt-1.5">
        {months.map((m) => (
          <div
            key={m.cycle.key}
            className={`flex-1 text-center text-[10px] ${selected === m.cycle.key ? 'text-brand-400 font-semibold' : 'text-ink-500'}`}
          >
            {m.cycle.label.slice(0, 3)}
          </div>
        ))}
      </div>
    </div>
  )
}

// Horizontal ranked bar. `share` is % of total; `max` scales the bar width so
// the largest fills the track.
function BreakdownBar({
  icon,
  label,
  color,
  amount,
  share,
  max,
  currency,
  onClick,
  active,
  dim,
}: {
  icon?: string
  label: string
  color: string
  amount: number
  share: number
  max: number
  currency: string
  onClick?: () => void
  active?: boolean
  dim?: boolean
}) {
  const width = max > 0 ? Math.max((amount / max) * 100, 2) : 0
  const Wrapper = onClick ? 'button' : 'div'
  return (
    <Wrapper
      onClick={onClick}
      className={`w-full flex items-center gap-3 text-left transition ${onClick ? 'active:opacity-80' : ''} ${dim ? 'opacity-40' : ''}`}
    >
      {icon ? (
        <span
          className={`chip-icon h-9 w-9 text-base ${active ? 'ring-2 ring-brand-400' : ''}`}
          style={{ backgroundColor: tint(color, 0.16) }}
        >
          {icon}
        </span>
      ) : (
        <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: color }} />
      )}
      <span className="flex-1 min-w-0">
        <span className="flex items-center justify-between mb-1.5 text-sm">
          <span className="text-ink-200 truncate pr-2">{label}</span>
          <span className="text-ink-100 font-semibold tabular-nums shrink-0">
            {formatMoney(amount, currency)}
            <span className="text-ink-500 text-xs font-normal ml-1.5">{Math.round(share * 100)}%</span>
          </span>
        </span>
        <span className="block h-2 rounded-full bg-ink-800 overflow-hidden">
          <span className="block h-full rounded-full" style={{ width: `${width}%`, backgroundColor: color }} />
        </span>
      </span>
    </Wrapper>
  )
}
