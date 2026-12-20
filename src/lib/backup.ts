import type { Table } from 'dexie'
import { db } from '../db'

// Full local export/import. This is the user's safety net and the manual way to
// move data between devices before (or instead of) online sync.

interface BackupFile {
  app: 'duit-finance'
  version: 1
  exportedAt: string
  data: {
    accounts: unknown[]
    categories: unknown[]
    transactions: unknown[]
    recurring: unknown[]
    settings: unknown[]
    incomeSources?: unknown[]
    incomeOverrides?: unknown[]
    incomePayments?: unknown[]
    assets?: unknown[]
    wellbeing?: unknown[]
    fasts?: unknown[]
    fastProfile?: unknown[]
    weights?: unknown[]
    netWorthSnapshots?: unknown[]
    steps?: unknown[]
    healthProfile?: unknown[]
  }
}

export async function exportBackup(): Promise<void> {
  const [
    accounts,
    categories,
    transactions,
    recurring,
    settings,
    incomeSources,
    incomeOverrides,
    incomePayments,
    assets,
    wellbeing,
    fasts,
    fastProfile,
    weights,
    netWorthSnapshots,
    steps,
    healthProfile,
  ] = await Promise.all([
    db.accounts.toArray(),
    db.categories.toArray(),
    db.transactions.toArray(),
    db.recurring.toArray(),
    db.settings.toArray(),
    db.incomeSources.toArray(),
    db.incomeOverrides.toArray(),
    db.incomePayments.toArray(),
    db.assets.toArray(),
    db.wellbeing.toArray(),
    db.fasts.toArray(),
    db.fastProfile.toArray(),
    db.weights.toArray(),
    db.netWorthSnapshots.toArray(),
    db.steps.toArray(),
    db.healthProfile.toArray(),
  ])
  const payload: BackupFile = {
    app: 'duit-finance',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      accounts,
      categories,
      transactions,
      recurring,
      settings,
      incomeSources,
      incomeOverrides,
      incomePayments,
      assets,
      wellbeing,
      fasts,
      fastProfile,
      weights,
      netWorthSnapshots,
      steps,
      healthProfile,
    },
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `vigor-backup-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
}

export async function importBackup(file: File): Promise<{ transactions: number }> {
  const text = await file.text()
  const parsed = JSON.parse(text) as BackupFile
  if (parsed.app !== 'duit-finance') {
    throw new Error('Not a ViGor (Duit) backup file.')
  }
  const { accounts, categories, transactions, recurring, settings, incomeSources, incomeOverrides, incomePayments } =
    parsed.data
  // Tables added after the original backup format. Each is replaced only when
  // the backup actually contains it, so restoring an older backup never wipes
  // net worth, fasting or weight data it didn't know about.
  const optional: [Table<any, string>, unknown[] | undefined][] = [
    [db.assets, parsed.data.assets],
    [db.wellbeing, parsed.data.wellbeing],
    [db.fasts, parsed.data.fasts],
    [db.fastProfile, parsed.data.fastProfile],
    [db.weights, parsed.data.weights],
    [db.netWorthSnapshots, parsed.data.netWorthSnapshots],
    [db.steps, parsed.data.steps],
    [db.healthProfile, parsed.data.healthProfile],
  ]
  await db.transaction(
    'rw',
    [
      db.accounts,
      db.categories,
      db.transactions,
      db.recurring,
      db.settings,
      db.incomeSources,
      db.incomeOverrides,
      db.incomePayments,
      db.assets,
      db.wellbeing,
      db.fasts,
      db.fastProfile,
      db.weights,
      db.netWorthSnapshots,
      db.steps,
      db.healthProfile,
    ],
    async () => {
      await db.accounts.clear()
      await db.categories.clear()
      await db.transactions.clear()
      await db.recurring.clear()
      await db.settings.clear()
      await db.incomeSources.clear()
      await db.incomeOverrides.clear()
      await db.incomePayments.clear()
      await db.accounts.bulkAdd(accounts as never)
      await db.categories.bulkAdd(categories as never)
      await db.transactions.bulkAdd(transactions as never)
      await db.recurring.bulkAdd(recurring as never)
      await db.settings.bulkAdd(settings as never)
      if (incomeSources) await db.incomeSources.bulkAdd(incomeSources as never)
      if (incomeOverrides) await db.incomeOverrides.bulkAdd(incomeOverrides as never)
      if (incomePayments) await db.incomePayments.bulkAdd(incomePayments as never)
      for (const [table, rows] of optional) {
        if (!rows) continue
        await table.clear()
        await table.bulkAdd(rows as never)
      }
    },
  )
  return { transactions: (transactions as unknown[]).length }
}
