// The game's screens: a level chip for Home, the yearly quest bar for the
// Treasury card, the Hall of Deeds sheet, and a one-time celebration.

import { useEffect, useMemo, useState } from 'react'
import Sheet from './Sheet'
import { ChevronRight } from './icons'
import { useGame } from '../hooks/useGame'
import { CATALOGUE, GROUPS, XP, xpForLevel, type Badge, type BadgeDef, type BadgeGroup, type GameState, type Realm, type YearQuest } from '../lib/game'
import { getSeen, saveSeen, setShowLocked, setStretch, useGameOn, useShowLocked, useStretch } from '../lib/gameStore'
import { useThemeText } from '../lib/theme'
import { formatDayLabel, formatMoneyShort } from '../lib/format'

// ---- Home: level chip ----

export function LevelChip({ onOpen }: { onOpen: () => void }) {
  const on = useGameOn()
  const game = useGame()
  const t = useThemeText()
  if (!on || !game) return null
  const pct = ((game.xp - game.levelStart) / (game.levelEnd - game.levelStart)) * 100
  return (
    <button
      onClick={onOpen}
      aria-label={`Level ${game.level}. Open ${t('achievements', 'Hall of Deeds')}`}
      className="card shrink-0 flex items-center gap-2 rounded-full pl-1.5 pr-3 py-1.5 active:scale-95 transition"
    >
      <span className="date-seal relative h-8 w-8 rounded-full bg-brand-500/20 text-brand-400 flex items-center justify-center text-sm font-bold">
        <span>{game.level}</span>
      </span>
      <span className="text-left">
        <span className="block text-[10px] uppercase tracking-wider text-ink-500 leading-none">{t('Level', 'Rank')}</span>
        <span className="block mt-1 h-1 w-12 rounded-full bg-ink-700 overflow-hidden">
          <span className="block h-full rounded-full bg-brand-400" style={{ width: `${pct}%` }} />
        </span>
      </span>
    </button>
  )
}

// ---- Treasury card: yearly quest ----

export function QuestLine({ currency }: { currency: string }) {
  const on = useGameOn()
  const game = useGame()
  const t = useThemeText()
  if (!on || !game) return null
  if (!game.quest) {
    return game.firstQuestYear ? (
      <div className="relative mt-3 text-xs text-ink-300">
        {t(`🎯 Your ${game.firstQuestYear} goal starts 1 January`, `📜 Your ${game.firstQuestYear} quest begins on the first day of the year`)}
      </div>
    ) : null
  }
  return (
    <div className="relative mt-4">
      <QuestBar quest={game.quest} currency={currency} compact />
    </div>
  )
}

const STATUS: Record<YearQuest['status'], [string, string]> = {
  stretch: ['Stretch reached 👑', 'Crown claimed 👑'],
  steady: ['Steady reached 🏆', 'Steady quest complete 🏆'],
  ahead: ['Ahead of pace', 'Ahead of pace'],
  'on-pace': ['On pace', 'On pace'],
  building: ['Building', 'Gathering strength'],
}

function QuestBar({ quest, currency, compact }: { quest: YearQuest; currency: string; compact?: boolean }) {
  const t = useThemeText()
  const max = Math.max(quest.stretchGain, quest.gained, 1)
  const at = (v: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`
  const label = STATUS[quest.status]
  return (
    <div>
      <div className="flex items-center justify-between text-xs mb-1.5">
        <span className="text-ink-200">{t(`${quest.year} goal`, `${quest.year} treasury quest`)}</span>
        <span className={quest.status === 'building' ? 'text-ink-400' : 'text-good font-medium'}>{t(label[0], label[1])}</span>
      </div>
      <div className="relative h-2 rounded-full bg-black/30 overflow-visible">
        <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-good/70 to-good" style={{ width: at(quest.gained) }} />
        {/* where Steady would be by today */}
        <div className="absolute -top-1 -bottom-1 w-0.5 rounded bg-white/70" style={{ left: at(quest.pace) }} title="On-pace marker" />
        <div className="absolute -top-0.5 -bottom-0.5 w-px bg-white/30" style={{ left: at(quest.steadyGain) }} />
      </div>
      <div className="flex justify-between text-[11px] text-ink-400 mt-1.5 tabular-nums">
        <span>
          {quest.gained >= 0 ? '+' : ''}
          {formatMoneyShort(quest.gained, currency)} this year
        </span>
        {!compact && (
          <span>
            Steady {formatMoneyShort(quest.steadyGain, currency)} · Stretch {formatMoneyShort(quest.stretchGain, currency)}
          </span>
        )}
      </div>
    </div>
  )
}

// ---- Hall of Deeds ----

export default function HallOfDeeds({ open, onClose, currency }: { open: boolean; onClose: () => void; currency: string }) {
  const game = useGame()
  const t = useThemeText()
  if (!open || !game) return null
  return (
    <Sheet open onClose={onClose} title={t('Achievements', 'Hall of Deeds')} full>
      <HallBody game={game} currency={currency} />
    </Sheet>
  )
}

function HallBody({ game, currency }: { game: GameState; currency: string }) {
  const t = useThemeText()
  const [tab, setTab] = useState<'badges' | 'log'>('badges')
  const [ranksOpen, setRanksOpen] = useState(false)
  const pct = ((game.xp - game.levelStart) / (game.levelEnd - game.levelStart)) * 100
  const realms: { id: Realm; label: [string, string]; icon: string }[] = [
    { id: 'health', label: ['Health', 'Vigour'], icon: '💪' },
    { id: 'wealth', label: ['Wealth', 'Fortune'], icon: '💰' },
  ]
  return (
    <div className="flex flex-col gap-4 pb-6">
      <div className="hero rounded-3xl border border-brand-500/25 bg-gradient-to-br from-brand-500/20 to-ink-900 p-5">
        <div className="flex items-center gap-4">
          <span className="date-seal relative h-16 w-16 rounded-full bg-brand-500/20 text-brand-400 flex items-center justify-center text-2xl font-bold shrink-0">
            <span>{game.level}</span>
          </span>
          <div className="flex-1 min-w-0">
            <div className="text-xs text-ink-400">{t('Level', 'Rank')}</div>
            <button onClick={() => setRanksOpen(!ranksOpen)} className="text-lg font-semibold text-ink-100 flex items-center gap-1.5">
              {rankName(game.level, t)}
              <ChevronRight width={16} height={16} className={`text-ink-400 transition ${ranksOpen ? '-rotate-90' : 'rotate-90'}`} />
            </button>
            <div className="mt-2 h-2 rounded-full bg-black/30 overflow-hidden">
              <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-400" style={{ width: `${pct}%` }} />
            </div>
            <div className="text-[11px] text-ink-400 mt-1 tabular-nums">
              {(game.xp - game.levelStart).toLocaleString('en-MY')} / {(game.levelEnd - game.levelStart).toLocaleString('en-MY')} XP to level{' '}
              {game.level + 1}
            </div>
          </div>
        </div>
        {ranksOpen && <RankLadder game={game} />}
        <div className="grid grid-cols-2 gap-2 mt-4">
          {realms.map((r) => (
            <div key={r.id} className="rounded-2xl bg-black/20 border border-white/10 px-3 py-2">
              <div className="text-[11px] text-ink-400">
                {r.icon} {t(r.label[0], r.label[1])}
              </div>
              <div className="text-sm font-semibold text-ink-100 tabular-nums">{game.byRealm[r.id].toLocaleString('en-MY')} XP</div>
            </div>
          ))}
        </div>
      </div>

      <QuestCard game={game} currency={currency} />

      <div className="flex gap-2">
        {(
          [
            ['badges', t('Badges', 'Trophies')],
            ['log', t('How you earned XP', 'Deeds recorded')],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex-1 py-2 rounded-xl text-sm border transition ${
              tab === id ? 'bg-brand-500/15 border-brand-500/50 text-brand-400 font-medium' : 'bg-ink-800 border-ink-700 text-ink-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'badges' ? <BadgeWall game={game} currency={currency} /> : <DeedLog game={game} />}

      <HowItWorks />
    </div>
  )
}

const RANKS: [number, string, string][] = [
  [1, 'Getting started', 'Novice'],
  [5, 'Finding a rhythm', 'Private'],
  [10, 'Consistent', 'Sergeant'],
  [15, 'Seasoned', 'Knight'],
  [20, 'Dependable', 'Captain'],
  [25, 'Committed', 'Champion'],
  [30, 'Steadfast', 'Marshal'],
  [40, 'Unshakeable', 'Field Marshal'],
  [50, 'Legendary', 'Grand Marshal'],
]
// Every rank, the ones behind and the ones ahead. "Perfect days" = hitting all
// three daily goals (80 XP); monthly wins would make it a little sooner.
function RankLadder({ game }: { game: GameState }) {
  const t = useThemeText()
  const perfectDay = XP.fastGoal + XP.stepGoal + XP.kcalGoal
  const current = [...RANKS].reverse().find(([l]) => game.level >= l)![0]
  return (
    <div className="mt-4 rounded-2xl bg-black/20 border border-white/10 divide-y divide-white/5">
      {RANKS.map(([lvl, classic, fantasy]) => {
        const need = xpForLevel(lvl)
        const reached = game.level >= lvl
        const here = lvl === current
        const togo = need - game.xp
        const days = Math.ceil(togo / perfectDay)
        return (
          <div key={lvl} className={`flex items-center gap-3 px-3 py-2 ${here ? 'bg-brand-500/10' : ''}`}>
            <span className={`w-8 text-xs tabular-nums ${reached ? 'text-brand-400' : 'text-ink-500'}`}>Lv {lvl}</span>
            <div className="flex-1 min-w-0">
              <div className={`text-sm ${here ? 'text-ink-100 font-semibold' : reached ? 'text-ink-200' : 'text-ink-400'}`}>{t(classic, fantasy)}</div>
              <div className="text-[11px] text-ink-500 tabular-nums">{need.toLocaleString('en-MY')} XP</div>
            </div>
            <span className="text-[11px] text-right tabular-nums">
              {here ? (
                <span className="text-brand-400 font-medium">You are here</span>
              ) : reached ? (
                <span className="text-ink-400">✓</span>
              ) : (
                <span className="text-ink-400">
                  {togo.toLocaleString('en-MY')} XP to go
                  <br />
                  <span className="text-ink-500">≈ {days.toLocaleString('en-MY')} perfect days</span>
                </span>
              )}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function rankName(level: number, t: (a: string, b: string) => string) {
  const r = [...RANKS].reverse().find(([l]) => level >= l)!
  return t(r[1], r[2])
}

function QuestCard({ game, currency }: { game: GameState; currency: string }) {
  const t = useThemeText()
  const stretch = useStretch()
  const [text, setText] = useState(String(stretch))
  useEffect(() => setText(String(stretch)), [stretch])
  return (
    <div className="card !rounded-2xl p-4">
      {game.quest ? (
        <QuestBar quest={game.quest} currency={currency} />
      ) : (
        <div>
          <div className="text-sm text-ink-100">{t('Yearly net worth goal', 'Yearly treasury quest')}</div>
          <div className="text-xs text-ink-400 mt-1">
            {game.firstQuestYear
              ? `Starts 1 January ${game.firstQuestYear}, measured from your net worth at the end of December.`
              : 'Starts on 1 January once ViGor has a year-end net worth record and an automatic monthly investment.'}
          </div>
        </div>
      )}
      <div className="text-xs text-ink-400 mt-3 leading-relaxed">
        <b className="text-ink-300">Steady</b>: grow by 12 months of your automatic investments. Just letting them run gets you there.{' '}
        <b className="text-ink-300">Stretch</b>: Steady plus an extra amount.
      </div>
      <label className="flex items-center justify-between gap-3 mt-3 text-sm">
        <span className="text-ink-300">Stretch extra (RM)</span>
        <input
          inputMode="numeric"
          value={text}
          onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 7))}
          onBlur={() => (text === '' ? setText(String(stretch)) : setStretch(Number(text)))}
          className="w-28 bg-ink-800 border border-ink-700 rounded-xl px-3 py-2 text-right text-sm text-ink-100 tabular-nums focus:outline-none focus:border-brand-500"
        />
      </label>
    </div>
  )
}

function BadgeWall({ game, currency }: { game: GameState; currency: string }) {
  const t = useThemeText()
  const [open, setOpen] = useState<string | null>(null)
  const st = game.stats
  const statLine: Partial<Record<BadgeGroup, string>> = {
    fasting: st.goalDays ? `${st.goalDays.toLocaleString('en-MY')} goal days so far` : '',
    moving: st.steps ? `${st.steps.toLocaleString('en-MY')} steps logged` : '',
    distance: st.km ? `About ${Math.round(st.km).toLocaleString('en-MY')} km walked so far` : '',
    worth: st.netWorth ? `Now ${formatMoneyShort(st.netWorth, currency)}` : '',
    safety: st.coverMonths ? `Safety net covers ${st.coverMonths.toFixed(1)} months` : '',
  }
  const showLocked = useShowLocked()
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2 text-xs text-ink-400">
        <span>
          {game.badges.length} earned{showLocked ? ` · ${game.locked.length} still to earn` : ''}
        </span>
        <button onClick={() => setShowLocked(!showLocked)} className="text-brand-400 font-medium py-1">
          {showLocked ? 'Hide ones to earn' : 'Show ones to earn'}
        </button>
      </div>
      {GROUPS.map((grp) => {
        const got = game.badges.filter((x) => x.group === grp.id).sort((x, y) => order(x.id) - order(y.id))
        const todo = showLocked ? game.locked.filter((x) => x.group === grp.id) : []
        if (!got.length && !todo.length) return null
        const sel = [...got, ...todo].find((x) => x.id === open)
        return (
          <section key={grp.id}>
            <div className="flex items-baseline justify-between mb-2">
              <h3 className="section-title text-sm font-semibold text-ink-200">{t(grp.name, grp.fantasy)}</h3>
              <span className="text-[11px] text-ink-500">
                {showLocked ? `${got.length}/${got.length + todo.length}` : got.length}
              </span>
            </div>
            {statLine[grp.id] && <div className="text-[11px] text-ink-500 -mt-1 mb-2">{statLine[grp.id]}</div>}
            <div className="grid grid-cols-3 gap-2">
              {got.map((x) => (
                <BadgeTile key={x.id} def={x} earned count={x.count} on={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)} />
              ))}
              {todo.map((x) => (
                <BadgeTile key={x.id} def={x} on={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)} />
              ))}
            </div>
            {sel && <BadgeDetail def={sel} earned={'earnedOn' in sel ? (sel as Badge) : null} />}
          </section>
        )
      })}
    </div>
  )
}

// Catalogue position, so tiers read in order (10 km before 150 km).
const POS = new Map(CATALOGUE.map((d, i) => [d.id, i]))
const order = (id: string) => POS.get(id) ?? 9999

function BadgeTile({ def, earned, count, on, onClick }: { def: BadgeDef; earned?: boolean; count?: number; on: boolean; onClick: () => void }) {
  const t = useThemeText()
  return (
    <button
      onClick={onClick}
      className={`card !rounded-2xl p-3 flex flex-col items-center text-center transition ${on ? 'ring-1 ring-brand-400' : ''} ${earned ? '' : 'opacity-45'}`}
    >
      <span className={`text-2xl leading-none ${earned ? '' : 'grayscale'}`}>{def.icon}</span>
      <span className={`text-[11px] mt-2 leading-tight ${earned ? 'text-ink-100' : 'text-ink-400'}`}>{t(def.name, def.fantasy)}</span>
      {earned ? (
        count && count > 1 ? <span className="text-[10px] text-brand-400 mt-0.5">×{count}</span> : null
      ) : (
        <span className="text-[10px] text-ink-500 mt-0.5">🔒</span>
      )}
    </button>
  )
}

function BadgeDetail({ def, earned }: { def: BadgeDef; earned: Badge | null }) {
  const t = useThemeText()
  return (
    <div className="card !rounded-2xl p-3 mt-2 text-sm">
      <div className="text-ink-100 font-medium">
        {def.icon} {t(def.name, def.fantasy)}
      </div>
      <div className="text-xs text-ink-400 mt-1">
        {def.desc}
        {earned
          ? `${earned.count && earned.count > 1 ? ` · ${earned.count} times` : ''} · earned ${formatDayLabel(earned.earnedOn)}`
          : ' · not yet'}
      </div>
    </div>
  )
}

function DeedLog({ game }: { game: GameState }) {
  const [shown, setShown] = useState(40)
  const deeds = game.deeds.slice(0, shown)
  return (
    <div>
      <div className="space-y-1">
        {deeds.map((d, i) => (
          <div key={i} className="flex items-center gap-3 py-1.5 text-sm">
            <span className="text-base">{d.realm === 'health' ? '💪' : '💰'}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-ink-200 truncate">{d.label}</span>
              <span className="block text-[11px] text-ink-500">{formatDayLabel(d.date)}</span>
            </span>
            <span className="text-brand-400 tabular-nums text-xs">+{d.xp.toLocaleString('en-MY')}</span>
          </div>
        ))}
      </div>
      {game.deeds.length > shown && (
        <button onClick={() => setShown(shown + 60)} className="w-full text-xs text-ink-400 py-2">
          Show more
        </button>
      )}
    </div>
  )
}

function HowItWorks() {
  return (
    <details className="card !rounded-2xl p-4 text-xs text-ink-400">
      <summary className="text-sm text-ink-200 cursor-pointer">How XP works</summary>
      <ul className="mt-3 space-y-1.5 leading-relaxed">
        <li>Fasting goal met: {XP.fastGoal} XP (once a day; going longer earns nothing extra)</li>
        <li>Step target: {XP.stepGoal} XP · Active kcal target: {XP.kcalGoal} XP</li>
        <li>Month on your savings target: {XP.savingsMonth} XP (checked against the target you had that month)</li>
        <li>Each budget kept for the month: {XP.budgetMonth} XP (family spending is never scored)</li>
        <li>Used your “Just for me” money: {XP.treatMonth} XP</li>
        <li>Yearly goal: Steady {XP.yearSteady} XP, Stretch another {XP.yearStretch} XP</li>
        <li>Carried-over fasting streak: {XP.veteranPerDay} XP a day, as a head start</li>
      </ul>
      <p className="mt-3">
        XP and badges never go down. A missed day or month simply earns nothing. Weight is never scored.
      </p>
    </details>
  )
}

// ---- Celebration (once per new level or badge) ----

export function GameCelebration({ onOpen }: { onOpen: () => void }) {
  const on = useGameOn()
  const game = useGame()
  const t = useThemeText()
  const [shown, setShown] = useState<null | { first: boolean; level: number | null; badges: Badge[] }>(null)

  useEffect(() => {
    if (!on || !game) return
    const seen = getSeen()
    const fresh = game.badges.filter((b) => !(b.id in seen.badges))
    const undated = game.badges.some((b) => seen.badges[b.id] === '')
    const levelUp = game.level > seen.level
    if (!fresh.length && !levelUp && !undated) return
    const badges = { ...seen.badges }
    for (const b of game.badges) if (!badges[b.id]) badges[b.id] = b.earnedOn
    saveSeen({ badges, level: Math.max(seen.level, game.level) })
    if (!fresh.length && !levelUp) return
    setShown({ first: seen.level === 0, level: levelUp ? game.level : null, badges: fresh })
  }, [on, game])

  const total = useMemo(() => CATALOGUE.length, [])
  if (!shown) return null
  const close = () => setShown(null)
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-6 bg-black/60" onClick={close}>
      <div
        className="hero sheet-up w-full max-w-sm rounded-3xl border border-brand-500/30 bg-gradient-to-b from-ink-800 to-ink-900 p-6 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-4xl">{shown.first ? t('🏆', '🏰') : shown.level ? '⭐' : shown.badges[0]?.icon}</div>
        <div className="screen-title text-xl font-bold text-ink-100 mt-3">
          {shown.first
            ? t('Your achievements', 'Welcome to your Hall of Deeds')
            : shown.level
              ? t(`Level ${shown.level}`, `Rank ${shown.level} attained`)
              : shown.badges.length > 1
                ? t(`${shown.badges.length} badges earned`, `${shown.badges.length} new deeds are sung`)
                : t('Badge earned', 'A new deed is sung')}
        </div>
        <div className="text-sm text-ink-300 mt-2">
          {shown.first
            ? `Everything you've already done counts. You start at level ${shown.level ?? 1} with ${shown.badges.length} of ${total} badges.`
            : shown.badges.length
              ? shown.badges.slice(0, 4).map((b) => t(b.name, b.fantasy)).join(' · ') +
                (shown.badges.length > 4 ? ` · and ${shown.badges.length - 4} more` : '')
              : 'Consistency pays off.'}
        </div>
        <div className="flex gap-2 mt-5">
          <button onClick={close} className="flex-1 py-2.5 rounded-xl bg-ink-800 border border-ink-700 text-sm text-ink-300">
            Nice
          </button>
          <button
            onClick={() => {
              close()
              onOpen()
            }}
            className="flex-1 py-2.5 rounded-xl bg-brand-500 text-ink-950 text-sm font-semibold"
          >
            {t('See all', 'Enter the Hall')}
          </button>
        </div>
      </div>
    </div>
  )
}
