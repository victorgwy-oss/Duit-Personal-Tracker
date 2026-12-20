import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import {
  useAllTransactions,
  useAssets,
  useCategories,
  useFasts,
  useIncomeOverrides,
  useIncomePayments,
  useIncomeSources,
  useNetWorthSnapshots,
  useSettings,
  useSteps,
} from './useData'
import { computeGame, type GameState } from '../lib/game'
import { todayISO } from '../lib/format'
import { useSeen, useStretch } from '../lib/gameStore'

// Everything the game needs, computed from data the app already has.
export function useGame(): GameState | null {
  const fasts = useFasts()
  // Single rows: null = doesn't exist, undefined = still loading. Waiting for all
  // of them avoids scoring half-loaded data (and a wrong "level up" pop-up).
  const fastProfile = useLiveQuery(() => db.fastProfile.get('profile').then((x) => x ?? null))
  const steps = useSteps()
  const health = useLiveQuery(() => db.healthProfile.get('health').then((x) => x ?? null))
  const wellbeing = useLiveQuery(() => db.wellbeing.get('singleton').then((x) => x ?? null))
  const txns = useAllTransactions()
  const categories = useCategories()
  const settings = useSettings()
  const sources = useIncomeSources()
  const overrides = useIncomeOverrides()
  const payments = useIncomePayments()
  const assets = useAssets()
  const snapshots = useNetWorthSnapshots()
  const stretch = useStretch()
  const seen = useSeen()
  const today = todayISO()

  return useMemo(() => {
    if (fastProfile === undefined || health === undefined || wellbeing === undefined) return null
    if (!fasts || !steps || !txns || !categories || !settings || !sources || !overrides || !payments || !assets || !snapshots) return null
    return computeGame({
      today,
      now: Date.now(),
      fasts,
      fastProfile: fastProfile ?? null,
      steps,
      health: health ?? null,
      txns,
      categories,
      settings,
      sources,
      overrides,
      payments,
      assets,
      snapshots,
      wellbeing: wellbeing ?? null,
      stretch,
      seen: seen.badges,
    })
  }, [fasts, fastProfile, steps, health, txns, categories, settings, sources, overrides, payments, assets, snapshots, wellbeing, stretch, seen, today])
}
