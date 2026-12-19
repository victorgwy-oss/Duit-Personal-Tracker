import { useMemo, useState } from 'react'
import { useAssets, useNetWorthSnapshots } from '../hooks/useData'
import { buildWorthHistory, type WorthPoint } from '../lib/netWorthHistory'
import { formatMoney, formatMoneyShort } from '../lib/format'
import { Segmented } from './ui'

const monthName = (key: string, long = false) => {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', long ? { month: 'long', year: 'numeric' } : { month: 'short' })
}

// Net worth over the last 6 or 12 months. Solid = recorded, dashed = estimated.
export default function WorthChart({ currency }: { currency: string }) {
  const assets = useAssets()
  const snaps = useNetWorthSnapshots()
  const [months, setMonths] = useState<6 | 12>(12)
  const points = useMemo(
    () => (assets && snaps ? buildWorthHistory(snaps, assets, months) : null),
    [assets, snaps, months],
  )
  const [focus, setFocus] = useState<number | null>(null)
  if (!points || !assets?.some((a) => !a.deleted)) return null

  const W = 320
  const H = 130
  const padX = 8
  const padY = 14
  const vals = points.map((p) => p.value)
  let lo = Math.min(...vals)
  let hi = Math.max(...vals)
  const flat = hi - lo < 1
  if (flat) {
    hi += 1
    lo -= 1
  }
  const x = (i: number) => padX + (i * (W - padX * 2)) / Math.max(points.length - 1, 1)
  const y = (v: number) => padY + (1 - (v - lo) / (hi - lo)) * (H - padY * 2)
  const sel = focus ?? points.length - 1
  const p = points[sel]
  const first = points[0]
  const change = points[points.length - 1].value - first.value
  const anyEstimated = points.some((q) => q.estimated)

  // Each segment is dashed if either end is an estimate.
  const segs = points.slice(1).map((q, i) => ({ a: points[i], b: q, i }))
  const area =
    `M ${x(0)} ${y(points[0].value)} ` +
    points.map((q, i) => `L ${x(i)} ${y(q.value)}`).join(' ') +
    ` L ${x(points.length - 1)} ${H} L ${x(0)} ${H} Z`

  return (
    <div className="card !rounded-2xl p-4 mb-4">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div>
          <div className="text-xs text-ink-400">
            {monthName(p.key, true)}
            {p.estimated && <span className="text-ink-500"> · estimated</span>}
          </div>
          <div className="text-xl font-bold text-ink-100 tabular-nums">{formatMoney(p.value, currency)}</div>
          <div className={`text-xs tabular-nums ${change >= 0 ? 'text-good' : 'text-ink-300'}`}>
            {change >= 0 ? '+' : '−'}
            {formatMoney(Math.abs(change), currency)} over {months} months
          </div>
        </div>
        <Segmented
          className="w-28 !p-0.5"
          value={months}
          onChange={(m) => {
            setMonths(m)
            setFocus(null)
          }}
          options={[
            { value: 6, label: '6m' },
            { value: 12, label: '12m' },
          ]}
        />
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto touch-none" onPointerLeave={() => setFocus(null)}>
        <defs>
          <linearGradient id="worthFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#34d399" stopOpacity="0.28" />
            <stop offset="1" stopColor="#34d399" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#worthFill)" />
        {segs.map(({ a, b, i }) => (
          <line
            key={i}
            x1={x(i)}
            y1={y(a.value)}
            x2={x(i + 1)}
            y2={y(b.value)}
            stroke="#34d399"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeDasharray={a.estimated || b.estimated ? '4 5' : undefined}
            opacity={a.estimated || b.estimated ? 0.6 : 1}
          />
        ))}
        <line x1={x(sel)} y1={padY - 6} x2={x(sel)} y2={H} stroke="rgba(255,255,255,0.12)" />
        {points.map((q: WorthPoint, i) => (
          <g key={q.key}>
            <circle
              cx={x(i)}
              cy={y(q.value)}
              r={i === sel ? 5 : 3}
              fill={q.estimated ? '#0f172a' : '#34d399'}
              stroke="#34d399"
              strokeWidth={q.estimated ? 1.5 : 0}
            />
            {/* wide invisible hit area per month */}
            <rect
              x={x(i) - (W - padX * 2) / Math.max(points.length - 1, 1) / 2}
              y={0}
              width={(W - padX * 2) / Math.max(points.length - 1, 1)}
              height={H}
              fill="transparent"
              onPointerDown={() => setFocus(i)}
              onPointerEnter={(e) => e.buttons && setFocus(i)}
            />
          </g>
        ))}
      </svg>
      <div className="flex justify-between text-[10px] text-ink-500 mt-1 px-0.5">
        <span>{monthName(first.key)}</span>
        {!flat && (
          <span>
            {formatMoneyShort(lo, currency)} – {formatMoneyShort(hi, currency)}
          </span>
        )}
        <span>{monthName(points[points.length - 1].key)}</span>
      </div>
      {anyEstimated && (
        <p className="text-[11px] text-ink-500 mt-2">
          Dashed = estimated: today's balances minus the automatic monthly investments since. Real numbers are saved
          every month from now on.
        </p>
      )}
    </div>
  )
}
