import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../hooks/useData'
import { saveSettings } from '../lib/repo'
import { exportBackup, importBackup } from '../lib/backup'
import { downloadSpreadsheet } from '../lib/exportData'
import { isOnlineMode, syncNow } from '../lib/sync'
import { signOut } from '../lib/supabase'
import { UploadIcon, DownloadIcon, ChevronRight } from '../components/icons'
import { ScreenHeader, Segmented } from '../components/ui'
import { setFantasyName, setTheme, useFantasyName, useTheme } from '../lib/theme'
import { setGameOn, useGameOn } from '../lib/gameStore'
import { tint } from '../lib/ui'
import AmountField from '../components/AmountField'
import ManageLists from './ManageLists'
import ImportStatement from './ImportStatement'
import IncomeSheet from '../components/IncomeSheet'
import BudgetSheet from '../components/BudgetSheet'
import AssetsSheet from '../components/AssetsSheet'
import WellbeingSheet from '../components/WellbeingSheet'
import GroundingSheet from '../components/GroundingSheet'
import { disableAllAlerts, getAlertPrefs, pushSupported, setAlert, type AlertKind, type AlertPrefs } from '../lib/push'

export default function SettingsScreen() {
  const settings = useSettings()
  const [target, setTarget] = useState('')
  const [cycleStartDay, setCycleStartDay] = useState('1')
  const [savedFlash, setSavedFlash] = useState(false)
  const [manage, setManage] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [incomeOpen, setIncomeOpen] = useState(false)
  const [budgetOpen, setBudgetOpen] = useState(false)
  const [assetsOpen, setAssetsOpen] = useState(false)
  const [wellbeingOpen, setWellbeingOpen] = useState(false)
  const [groundingOpen, setGroundingOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [importMsg, setImportMsg] = useState('')

  useEffect(() => {
    if (!settings) return
    setTarget(String(settings.savingsTarget))
    setCycleStartDay(String(settings.cycleStartDay))
  }, [settings])

  if (!settings) return null

  async function persist(patch: Parameters<typeof saveSettings>[0]) {
    await saveSettings(patch)
    setSavedFlash(true)
    setTimeout(() => setSavedFlash(false), 1200)
  }

  async function onExportData() {
    try {
      await downloadSpreadsheet()
      setImportMsg('Spreadsheet saved to your downloads.')
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : 'Export failed.')
    }
    setTimeout(() => setImportMsg(''), 4000)
  }

  async function onImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const res = await importBackup(file)
      setImportMsg(`Restored ${res.transactions} transactions.`)
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : 'Import failed.')
    }
    if (fileRef.current) fileRef.current.value = ''
    setTimeout(() => setImportMsg(''), 4000)
  }

  return (
    <div className="px-5 pt-6 safe-top pb-8">
      <ScreenHeader title="Settings" right={savedFlash ? <span className="text-xs text-good pb-1.5">Saved ✓</span> : undefined} />

      <Section title="Look">
        <LookRow />
        <GameRow />
      </Section>

      <Section title="Wins & wellbeing">
        <NavRow icon="📈" color="#34d399" label="Net worth & savings" onClick={() => setAssetsOpen(true)} />
        <NavRow icon="💛" color="#f472b6" label="Just for me & reassurance" onClick={() => setWellbeingOpen(true)} />
        <NavRow icon="🌿" color="#34d399" label="Feeling broke?" hint="See what's true" onClick={() => setGroundingOpen(true)} />
      </Section>

      <Section title="Money">
        <NavRow icon="💼" color="#22d3ee" label="Income streams" onClick={() => setIncomeOpen(true)} />
        <NavRow icon="🎯" color="#fbbf24" label="Category budgets" onClick={() => setBudgetOpen(true)} />
        <Row icon="🐷" color="#f472b6" label="Savings target">
          <AmountField
            value={parseFloat(target || '0')}
            onChange={(n) => {
              setTarget(String(n))
              persist({ savingsTarget: n })
            }}
            compact
            className="w-28"
            title="Savings target"
          />
        </Row>
        <Row icon="📅" color="#818cf8" label="Cycle starts on">
          <select
            value={cycleStartDay}
            onChange={(e) => {
              setCycleStartDay(e.target.value)
              persist({ cycleStartDay: parseInt(e.target.value, 10) })
            }}
            className="bg-ink-800 border border-white/[0.08] rounded-xl px-3 py-2 text-ink-100 text-sm"
          >
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                Day {d}{d === 1 ? ' · calendar' : ''}
              </option>
            ))}
          </select>
        </Row>
      </Section>

      {isOnlineMode && pushSupported() && (
        <Section title="Alerts">
          <AlertsRows />
        </Section>
      )}

      <Section title="Categories & wallets">
        <NavRow icon="🗂️" color="#a855f7" label="Categories, budgets & wallets" onClick={() => setManage(true)} />
      </Section>

      <Section title="Import">
        <NavRow icon="📄" color="#0ea5e9" label="Import a card / TouchNGo statement" onClick={() => setImportOpen(true)} />
      </Section>

      <Section title="Data & backup">
        <NavRow icon="📊" color="#22c55e" label="Export for analysis" hint="Excel file" onClick={onExportData} />
        <div className="p-3">
          <div className="flex gap-2">
            <button
              onClick={exportBackup}
              className="flex-1 py-3 rounded-xl bg-brand-500/15 border border-brand-500/25 text-brand-400 text-sm font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition"
            >
              <DownloadIcon width={18} height={18} /> Back up
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              className="flex-1 py-3 rounded-xl bg-ink-800 border border-white/[0.08] text-ink-200 text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition"
            >
              <UploadIcon width={18} height={18} /> Restore
            </button>
            <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={onImportFile} />
          </div>
          {importMsg && <p className="text-xs text-brand-400 mt-2">{importMsg}</p>}
          <p className="text-xs text-ink-500 mt-2.5 px-0.5">
            {isOnlineMode
              ? 'Everything also syncs to your account. A backup file is a second copy you keep yourself.'
              : 'Your data lives on this device. Back up regularly, or restore it on another device.'}
          </p>
        </div>
      </Section>

      <Section title="Sync">
        <div className="flex items-center gap-3 px-3.5 py-3">
          <span
            className={`chip-icon h-9 w-9 ${isOnlineMode ? 'bg-good/15 text-good' : 'bg-ink-800 text-ink-400'}`}
          >
            <span className={`h-2.5 w-2.5 rounded-full ${isOnlineMode ? 'bg-good animate-pulse' : 'bg-ink-500'}`} />
          </span>
          <span className="flex-1">
            <span className={`block text-sm ${isOnlineMode ? 'text-ink-100' : 'text-ink-300'}`}>
              {isOnlineMode ? 'Online sync active' : 'Local-only mode'}
            </span>
            <span className="block text-xs text-ink-500">
              {isOnlineMode
                ? 'Changes sync to your account across devices.'
                : 'Add your Supabase keys to sync across devices and access online.'}
            </span>
          </span>
        </div>
        {isOnlineMode && (
          <div className="flex gap-2 p-3">
            <button
              onClick={() => syncNow()}
              className="flex-1 py-2.5 rounded-xl bg-ink-800 border border-white/[0.08] text-ink-200 text-sm active:scale-[0.98] transition"
            >
              Sync now
            </button>
            <button
              onClick={async () => {
                await disableAllAlerts().catch(() => {}) // stop this phone getting alerts for this account
                signOut()
              }}
              className="flex-1 py-2.5 rounded-xl bg-ink-800 border border-white/[0.08] text-ink-400 text-sm active:scale-[0.98] transition"
            >
              Sign out
            </button>
          </div>
        )}
      </Section>

      <ManageLists open={manage} onClose={() => setManage(false)} />
      <ImportStatement open={importOpen} onClose={() => setImportOpen(false)} />
      <IncomeSheet open={incomeOpen} onClose={() => setIncomeOpen(false)} />
      <BudgetSheet open={budgetOpen} onClose={() => setBudgetOpen(false)} />
      <AssetsSheet open={assetsOpen} onClose={() => setAssetsOpen(false)} />
      <WellbeingSheet open={wellbeingOpen} onClose={() => setWellbeingOpen(false)} />
      <GroundingSheet open={groundingOpen} onClose={() => setGroundingOpen(false)} />
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6 rise">
      <h3 className="text-[11px] font-semibold text-ink-500 uppercase tracking-wider mb-2 px-1">{title}</h3>
      <div className="card !rounded-2xl divide-y divide-white/[0.05] overflow-hidden">{children}</div>
    </section>
  )
}

function IconChip({ icon, color }: { icon: string; color: string }) {
  return (
    <span className="chip-icon h-9 w-9 text-base" style={{ backgroundColor: tint(color, 0.16) }}>
      {icon}
    </span>
  )
}

function NavRow({
  icon,
  color,
  label,
  hint,
  onClick,
}: {
  icon: string
  color: string
  label: string
  hint?: string
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-white/[0.03] active:bg-white/[0.05] transition"
    >
      <IconChip icon={icon} color={color} />
      <span className="flex-1 text-sm text-ink-100">{label}</span>
      {hint && <span className="text-xs text-ink-500">{hint}</span>}
      <ChevronRight width={18} height={18} className="text-ink-500 shrink-0" />
    </button>
  )
}

function Row({ icon, color, label, children }: { icon: string; color: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      <IconChip icon={icon} color={color} />
      <span className="flex-1 text-sm text-ink-100">{label}</span>
      {children}
    </div>
  )
}

// Alerts on/off for this phone: fasting phases + goal, and bill reminders.
function AlertsRows() {
  const [prefs, setPrefs] = useState<AlertPrefs | null>(null)
  const [busy, setBusy] = useState<AlertKind | null>(null)
  const [error, setError] = useState<{ kind: AlertKind; msg: string } | null>(null)
  useEffect(() => {
    getAlertPrefs()
      .then(setPrefs)
      .catch(() => setPrefs({ fasting: false, bills: false, billsReady: true }))
  }, [])
  async function toggle(kind: AlertKind) {
    if (busy || !prefs) return
    setBusy(kind)
    setError(null)
    try {
      setPrefs(await setAlert(kind, !prefs[kind], prefs))
    } catch (e) {
      setError({ kind, msg: e instanceof Error ? e.message : 'Something went wrong.' })
      setPrefs(await getAlertPrefs().catch(() => prefs))
    } finally {
      setBusy(null)
    }
  }
  const rows: { kind: AlertKind; icon: string; color: string; label: string; hint: string }[] = [
    { kind: 'fasting', icon: '⏱️', color: '#22d3ee', label: 'Fasting alerts', hint: 'Each new phase, and when you reach your goal' },
    { kind: 'bills', icon: '💳', color: '#f59e0b', label: 'Bill reminders', hint: 'Recurring charges: 8 pm the day before and 9 am on the day' },
  ]
  return (
    <>
      {rows.map((r) => {
        const on = !!prefs?.[r.kind]
        return (
          <div key={r.kind} className="px-3.5 py-3">
            <div className="flex items-center gap-3">
              <IconChip icon={r.icon} color={r.color} />
              <span className="flex-1 min-w-0">
                <span className="block text-sm text-ink-100">{r.label}</span>
                <span className="block text-xs text-ink-500">{r.hint}</span>
              </span>
              <button
                role="switch"
                aria-checked={on}
                aria-label={r.label}
                onClick={() => toggle(r.kind)}
                disabled={!!busy || !prefs}
                className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? 'bg-brand-500' : 'bg-ink-700'} ${busy === r.kind ? 'opacity-60' : ''}`}
              >
                <span
                  className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`}
                />
              </button>
            </div>
            {error?.kind === r.kind && <p className="text-xs text-warn mt-2 pl-12">{error.msg}</p>}
          </div>
        )
      })}
    </>
  )
}

// The game (levels, badges, yearly goal) on or off for this phone. Works in
// either look; nothing is deleted when it's off.
function GameRow() {
  const on = useGameOn()
  return (
    <div className="px-3.5 py-3">
      <div className="flex items-center gap-3">
        <IconChip icon="🏆" color="#f59e0b" />
        <span className="flex-1 min-w-0">
          <span className="block text-sm text-ink-100">Levels & badges</span>
          <span className="block text-xs text-ink-500">XP for consistency, a yearly net worth goal, hidden badges · this phone only</span>
        </span>
        <button
          role="switch"
          aria-checked={on}
          aria-label="Levels & badges"
          onClick={() => setGameOn(!on)}
          className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? 'bg-brand-500' : 'bg-ink-700'}`}
        >
          <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      </div>
    </div>
  )
}

// Classic or fantasy look for this phone.
function LookRow() {
  const theme = useTheme()
  const fantasyName = useFantasyName()
  return (
    <div className="px-3.5 py-3">
      <div className="flex items-center gap-3 mb-3">
        <IconChip icon={theme === 'fantasy' ? '🏰' : '✨'} color="#a855f7" />
        <span className="flex-1 min-w-0">
          <span className="block text-sm text-ink-100">App look</span>
          <span className="block text-xs text-ink-500">
            {theme === 'fantasy' ? 'Old-world adventure: stone, brass and wax seals' : 'Clean and modern'} · this phone only
          </span>
        </span>
      </div>
      <Segmented
        value={theme}
        onChange={setTheme}
        options={[
          { value: 'classic', label: 'Classic' },
          { value: 'fantasy', label: 'Fantasy' },
        ]}
      />
      {theme === 'fantasy' && (
        <label className="block mt-3">
          <span className="block text-xs text-ink-400 mb-1.5">What the realm calls you</span>
          <input
            value={fantasyName}
            onChange={(e) => setFantasyName(e.target.value)}
            maxLength={40}
            placeholder="adventurer"
            className="w-full bg-ink-800 border border-ink-700 rounded-xl px-3 py-2.5 text-sm text-ink-100 placeholder:text-ink-500 focus:outline-none focus:border-brand-500"
          />
          <span className="block text-xs text-ink-500 mt-1.5">For example "Sir Galahad" or "Lady of the Keep". Shown in the Home greeting.</span>
        </label>
      )}
    </div>
  )
}
