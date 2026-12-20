import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useSettings } from './hooks/useData'
import { ensureIncomeSeeded } from './db'
import { runAutoPost } from './lib/autopost'
import { recordNetWorthSnapshot } from './lib/repo'
import { isOnlineMode } from './lib/config'
import { getSession, onAuthChange } from './lib/supabase'
import { setUser, bootstrap, startAutoSync, whenInitialSyncDone } from './lib/sync'
import Auth from './screens/Auth'
import { HomeIcon, ListIcon, RepeatIcon, GearIcon, PlusIcon, CameraIcon, ChartIcon, TimerIcon } from './components/icons'
import Dashboard from './screens/Dashboard'
import TransactionsScreen from './screens/Transactions'
import RecurringScreen from './screens/Recurring'
import SettingsScreen from './screens/Settings'
import Analytics from './screens/Analytics'
import FastingScreen from './screens/Fasting'
import QuickAdd from './screens/QuickAdd'
import ReceiptScanner from './screens/ReceiptScanner'
import Onboarding from './screens/Onboarding'
import Wordmark from './components/Wordmark'
import { useThemeText } from './lib/theme'

type Tab = 'home' | 'txns' | 'analytics' | 'recurring' | 'fast' | 'settings'

export default function App() {
  const settings = useSettings()
  // A tapped alert opens the app at /?tab=fast or /?tab=recurring.
  const [tab, setTab] = useState<Tab>(() => {
    const t = new URLSearchParams(window.location.search).get('tab')
    return t === 'fast' || t === 'recurring' ? t : 'home'
  })
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('tab')) history.replaceState(null, '', '/')
    if (!('serviceWorker' in navigator)) return
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'open-tab' && (e.data.tab === 'fast' || e.data.tab === 'recurring')) setTab(e.data.tab)
    }
    navigator.serviceWorker.addEventListener('message', onMsg)
    return () => navigator.serviceWorker.removeEventListener('message', onMsg)
  }, [])
  const [quickAdd, setQuickAdd] = useState(false)
  const [scanner, setScanner] = useState(false)

  // Auth state (online mode only).
  const [authReady, setAuthReady] = useState(!isOnlineMode)
  const [session, setSession] = useState<Session | null>(null)

  useEffect(() => {
    if (!isOnlineMode) return
    function apply(s: Session | null) {
      setSession(s)
      setUser(s?.user?.id ?? null)
      if (s) {
        bootstrap()
        startAutoSync()
      }
    }
    getSession().then((s) => {
      apply(s)
      setAuthReady(true)
    })
    return onAuthChange(apply)
  }, [])

  // Post any due recurring charges when the app opens (mirrors the server-side
  // cron), and migrate the legacy single income figure into a stream the first
  // time. Both WRITE data, so they wait for this session's first sync: run from
  // a stale local copy, they re-recorded charges another device had already
  // posted. If that sync fails (e.g. offline) they're skipped — the server cron
  // still posts charges, and the next open catches up.
  useEffect(() => {
    if (!settings?.onboarded) return
    let cancelled = false
    whenInitialSyncDone().then((ok) => {
      if (cancelled || !ok) return
      runAutoPost()
      ensureIncomeSeeded()
      recordNetWorthSnapshot() // keeps this month's history point current (auto contributions too)
    })
    return () => {
      cancelled = true
    }
  }, [settings?.onboarded])

  if (isOnlineMode && !authReady) return <SplashScreen />
  if (isOnlineMode && !session) return <Auth />
  if (!settings) return <SplashScreen />
  if (!settings.onboarded) return <Onboarding />

  return (
    <div className="min-h-full flex flex-col max-w-md mx-auto relative">
      <main className="flex-1 pb-28">
        {tab === 'home' && <Dashboard onScan={() => setScanner(true)} onOpenFast={() => setTab('fast')} />}
        {tab === 'txns' && <TransactionsScreen />}
        {tab === 'analytics' && <Analytics />}
        {tab === 'recurring' && <RecurringScreen />}
        {tab === 'fast' && <FastingScreen />}
        {tab === 'settings' && <SettingsScreen />}
      </main>

      {/* Floating actions: scan receipt + quick add (money tabs only) */}
      {tab !== 'fast' && (
      <div className="fixed bottom-24 left-1/2 -translate-x-1/2 w-full max-w-md flex justify-end pr-5 gap-3 z-30 pointer-events-none">
        <button
          onClick={() => setScanner(true)}
          className="pointer-events-auto h-12 w-12 rounded-full bg-ink-800/90 backdrop-blur border border-white/10 text-brand-400 shadow-lg shadow-black/40 flex items-center justify-center active:scale-95 transition"
          aria-label="Scan receipt"
        >
          <CameraIcon width={22} height={22} />
        </button>
        <button
          onClick={() => setQuickAdd(true)}
          className="fab-main pointer-events-auto h-14 w-14 rounded-full bg-gradient-to-br from-brand-400 to-brand-600 text-ink-950 shadow-xl shadow-brand-500/30 ring-1 ring-white/20 flex items-center justify-center active:scale-95 transition"
          aria-label="Add expense"
        >
          <PlusIcon width={26} height={26} />
        </button>
      </div>
      )}

      <BottomNav tab={tab} setTab={setTab} />

      <QuickAdd open={quickAdd} onClose={() => setQuickAdd(false)} />
      <ReceiptScanner open={scanner} onClose={() => setScanner(false)} />
    </div>
  )
}

export function BottomNav({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const t = useThemeText()
  const items: { id: Tab; label: string; Icon: typeof HomeIcon }[] = [
    { id: 'home', label: t('Home', 'Keep'), Icon: HomeIcon },
    { id: 'txns', label: t('Activity', 'Ledger'), Icon: ListIcon },
    { id: 'analytics', label: t('Analytics', 'Scrying'), Icon: ChartIcon },
    { id: 'recurring', label: t('Recurring', 'Tithes'), Icon: RepeatIcon },
    { id: 'fast', label: t('Fast', 'Trial'), Icon: TimerIcon },
    { id: 'settings', label: t('Settings', 'Settings'), Icon: GearIcon },
  ]
  return (
    <nav className="bottom-nav fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md bg-ink-950/85 backdrop-blur-xl border-t border-white/[0.06] safe-bottom z-40">
      <div className="grid grid-cols-6 px-1 pt-1.5 pb-1">
        {items.map(({ id, label, Icon }) => {
          const active = tab === id
          return (
            <button
              key={id}
              onClick={() => setTab(id)}
              data-active={active || undefined}
              className={`nav-item flex flex-col items-center gap-0.5 py-1.5 text-[11px] transition ${
                active ? 'text-brand-400 font-medium' : 'text-ink-500'
              }`}
            >
              <span
                className={`nav-slot h-8 w-12 rounded-full flex items-center justify-center transition ${
                  active ? 'bg-brand-500/15' : ''
                }`}
              >
                <Icon width={21} height={21} />
              </span>
              {label}
            </button>
          )
        })}
      </div>
    </nav>
  )
}

function SplashScreen() {
  return (
    <div className="min-h-full flex items-center justify-center text-ink-500">
      <Wordmark className="animate-pulse text-2xl font-semibold" />
    </div>
  )
}
