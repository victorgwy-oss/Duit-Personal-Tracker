import Dexie, { type Table } from 'dexie'
import type {
  Account,
  Category,
  Transaction,
  RecurringRule,
  Settings,
  IncomeSource,
  IncomeOverride,
  IncomePayment,
  Asset,
  Wellbeing,
  Fast,
  FastProfile,
  WeightEntry,
  NetWorthSnapshot,
  StepEntry,
  HealthProfile,
} from './lib/types'

// Local-first store. This is the single source the UI reads/writes.
// A sync layer (added in Phase F) reconciles this with Supabase in the
// background, so switching from local-only to online changes nothing here.
export class FinanceDB extends Dexie {
  accounts!: Table<Account, string>
  categories!: Table<Category, string>
  transactions!: Table<Transaction, string>
  recurring!: Table<RecurringRule, string>
  settings!: Table<Settings, string>
  incomeSources!: Table<IncomeSource, string>
  incomeOverrides!: Table<IncomeOverride, string>
  incomePayments!: Table<IncomePayment, string>
  assets!: Table<Asset, string>
  wellbeing!: Table<Wellbeing, string>
  fasts!: Table<Fast, string>
  fastProfile!: Table<FastProfile, string>
  weights!: Table<WeightEntry, string>
  netWorthSnapshots!: Table<NetWorthSnapshot, string>
  steps!: Table<StepEntry, string>
  healthProfile!: Table<HealthProfile, string>

  constructor() {
    super('duit-finance')
    this.version(1).stores({
      accounts: 'id, name, type, archived',
      categories: 'id, name, group, archived',
      transactions: 'id, date, accountId, categoryId, source, reconciled, deleted',
      recurring: 'id, active, deleted',
      settings: 'id',
    })
    // v2: granular income — multiple streams, each overridable per month.
    this.version(2).stores({
      incomeSources: 'id, active, deleted',
      incomeOverrides: 'id, sourceId, monthKey, deleted',
    })
    // v3: individual payments on payment-tracked streams (e.g. client invoices).
    this.version(3).stores({
      incomePayments: 'id, sourceId, date, deleted',
    })
    // v4: the wins side — savings, investments and net worth — plus gentler-money
    // preferences ("Just for me" fund, a past emergency to compare against).
    this.version(4).stores({
      assets: 'id, kind, deleted',
      wellbeing: 'id',
    })
    // v5: fasting tracker (fasts + profile with carried-over records) and weight log.
    this.version(5).stores({
      fasts: 'id, startAt, deleted',
      fastProfile: 'id',
      weights: 'id, date, deleted',
    })
    // v6: monthly net worth snapshots for the history chart.
    this.version(6).stores({
      netWorthSnapshots: 'id, deleted',
    })
    // v7: daily step counts + personal details for calorie estimates.
    this.version(7).stores({
      steps: 'id, deleted',
      healthProfile: 'id',
    })
  }
}

export const db = new FinanceDB()

export const uid = () => crypto.randomUUID()
const now = () => Date.now()

export const DEFAULT_SETTINGS: Settings = {
  id: 'singleton',
  monthlyIncome: 0,
  savingsTarget: 3000,
  currency: 'RM',
  cycleStartDay: 1,
  onboarded: false,
  updatedAt: 0,
}

// Seed the two wallets the user actually pays with, plus a starter category set
// built around the RM2,500 discretionary food budget they already track.
async function seed() {
  const count = await db.accounts.count()
  if (count > 0) return

  const t = now()
  const accounts: Account[] = [
    { id: uid(), name: 'TouchNGo', type: 'ewallet', color: '#3b82f6', updatedAt: t },
    { id: uid(), name: 'Credit Card', type: 'card', color: '#f472b6', updatedAt: t },
    { id: uid(), name: 'Cash', type: 'cash', color: '#84cc16', updatedAt: t },
    { id: uid(), name: 'Bank Transfer', type: 'bank', color: '#0ea5e9', updatedAt: t },
  ]

  const categories: Category[] = [
    { id: uid(), name: 'Food & Dining', group: 'discretionary', monthlyBudget: 2500, color: '#f59e0b', icon: '🍜', updatedAt: t },
    { id: uid(), name: 'Groceries', group: 'discretionary', monthlyBudget: 0, color: '#84cc16', icon: '🛒', updatedAt: t },
    { id: uid(), name: 'Transport', group: 'discretionary', monthlyBudget: 0, color: '#06b6d4', icon: '🚗', updatedAt: t },
    { id: uid(), name: 'Shopping', group: 'discretionary', monthlyBudget: 0, color: '#a855f7', icon: '🛍️', updatedAt: t },
    { id: uid(), name: 'Family', group: 'discretionary', monthlyBudget: 0, color: '#ec4899', icon: '👨‍👩‍👧', updatedAt: t },
    { id: uid(), name: 'Travel', group: 'discretionary', monthlyBudget: 0, color: '#14b8a6', icon: '✈️', updatedAt: t },
    { id: uid(), name: 'Insurance', group: 'fixed', monthlyBudget: 0, color: '#6366f1', icon: '🛡️', updatedAt: t },
    { id: uid(), name: 'Subscriptions', group: 'fixed', monthlyBudget: 0, color: '#8b5cf6', icon: '🔁', updatedAt: t },
    { id: uid(), name: 'Bills & Utilities', group: 'fixed', monthlyBudget: 0, color: '#0ea5e9', icon: '💡', updatedAt: t },
    { id: uid(), name: 'Rent / Loan', group: 'fixed', monthlyBudget: 0, color: '#64748b', icon: '🏠', updatedAt: t },
    { id: uid(), name: 'Other', group: 'other', monthlyBudget: 0, color: '#94a3b8', icon: '❓', updatedAt: t },
  ]

  await db.accounts.bulkAdd(accounts)
  await db.categories.bulkAdd(categories)
  await db.settings.put(DEFAULT_SETTINGS)
}

let seedPromise: Promise<void> | null = null
export function ensureSeeded() {
  if (!seedPromise) seedPromise = seed()
  return seedPromise
}

// Income sources arrived after the single `settings.monthlyIncome` figure, so
// migrate that number into a first "Salary" stream the very first time. Runs
// once; after that the user manages their own streams.
async function seedIncome() {
  const count = await db.incomeSources.count()
  if (count > 0) return
  const s = await db.settings.get('singleton')
  const base = s?.monthlyIncome ?? 0
  await db.incomeSources.add({
    id: uid(),
    name: 'Salary',
    defaultAmount: base,
    color: '#22c55e',
    active: true,
    updatedAt: now(),
  })
}

let incomeSeedPromise: Promise<void> | null = null
export function ensureIncomeSeeded() {
  if (!incomeSeedPromise) incomeSeedPromise = seedIncome()
  return incomeSeedPromise
}

// Erase every local table so a different account can adopt this device without
// inheriting the previous person's cached data. The seed guards are reset too,
// so a fresh (dataless) account re-seeds its defaults. Remote data is untouched
// — each account's rows live safely behind row-level security in Supabase.
export async function wipeLocalData() {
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
      await Promise.all([
        db.accounts.clear(),
        db.categories.clear(),
        db.transactions.clear(),
        db.recurring.clear(),
        db.settings.clear(),
        db.incomeSources.clear(),
        db.incomeOverrides.clear(),
        db.incomePayments.clear(),
        db.assets.clear(),
        db.wellbeing.clear(),
        db.fasts.clear(),
        db.fastProfile.clear(),
        db.weights.clear(),
        db.netWorthSnapshots.clear(),
        db.steps.clear(),
        db.healthProfile.clear(),
      ])
    },
  )
  seedPromise = null
  incomeSeedPromise = null
}
