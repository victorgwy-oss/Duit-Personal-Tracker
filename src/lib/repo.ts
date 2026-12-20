import { db, uid } from '../db'
import type {
  HealthProfile,
  Account,
  Category,
  RecurringRule,
  Settings,
  Transaction,
  IncomeSource,
  IncomeOverride,
  IncomePayment,
  Asset,
  AssetKind,
  Wellbeing,
  Fast,
  FastProfile,
  WeightEntry,
} from './types'
import { overrideId } from './income'
import { currentTimeZone } from './fasting'
import { getCycle, shiftCycle } from './cycle'
import { fromISO, todayISO } from './format'
import { addDaysISO, assetValue, summarizeWorth } from './wins'
import { monthKeyOf } from './netWorthHistory'
import { queuePush } from './sync'

// All writes funnel through here so we can (a) stamp updatedAt, (b) soft-delete
// for sync, and (c) enqueue the change for Supabase once online mode is on.

const now = () => Date.now()

// ---- Transactions ----
export interface NewTransaction {
  id?: string // caller-supplied id for idempotent writes (e.g. recurring posts)
  date: string
  amount: number
  accountId: string
  categoryId: string
  note?: string
  source?: Transaction['source']
  recurringId?: string
  reconciled?: boolean
}

export async function addTransaction(input: NewTransaction): Promise<Transaction> {
  const t = now()
  const txn: Transaction = {
    id: input.id ?? uid(),
    date: input.date,
    amount: input.amount,
    accountId: input.accountId,
    categoryId: input.categoryId,
    note: input.note ?? '',
    source: input.source ?? 'manual',
    recurringId: input.recurringId,
    reconciled: input.reconciled ?? false,
    createdAt: t,
    updatedAt: t,
  }
  await db.transactions.put(txn)
  queuePush('transactions', txn)
  return txn
}

export async function updateTransaction(
  id: string,
  patch: Partial<Transaction>,
): Promise<void> {
  const existing = await db.transactions.get(id)
  if (!existing) return
  const updated = { ...existing, ...patch, id, updatedAt: now() }
  await db.transactions.put(updated)
  queuePush('transactions', updated)
}

export async function deleteTransaction(id: string): Promise<void> {
  const existing = await db.transactions.get(id)
  if (!existing) return
  const updated = { ...existing, deleted: true, updatedAt: now() }
  await db.transactions.put(updated)
  queuePush('transactions', updated)
}

// ---- Accounts ----
export async function upsertAccount(input: Partial<Account> & { name: string; type: Account['type']; color: string }): Promise<Account> {
  const acc: Account = {
    id: input.id ?? uid(),
    name: input.name,
    type: input.type,
    color: input.color,
    archived: input.archived,
    updatedAt: now(),
  }
  await db.accounts.put(acc)
  queuePush('accounts', acc)
  return acc
}

// ---- Categories ----
export async function upsertCategory(
  input: Partial<Category> & { name: string; group: Category['group']; color: string; icon: string },
): Promise<Category> {
  const cat: Category = {
    id: input.id ?? uid(),
    name: input.name,
    group: input.group,
    monthlyBudget: input.monthlyBudget ?? 0,
    color: input.color,
    icon: input.icon,
    archived: input.archived,
    updatedAt: now(),
  }
  await db.categories.put(cat)
  queuePush('categories', cat)
  return cat
}

// ---- Recurring ----
export async function upsertRecurring(rule: Omit<RecurringRule, 'updatedAt'>): Promise<RecurringRule> {
  const r: RecurringRule = { ...rule, updatedAt: now() }
  await db.recurring.put(r)
  queuePush('recurring', r)
  return r
}

export async function deleteRecurring(id: string): Promise<void> {
  const existing = await db.recurring.get(id)
  if (!existing) return
  const updated = { ...existing, deleted: true, active: false, updatedAt: now() }
  await db.recurring.put(updated)
  queuePush('recurring', updated)
}

// ---- Income sources ----
export async function upsertIncomeSource(
  input: Partial<IncomeSource> & { name: string; defaultAmount: number; color: string },
): Promise<IncomeSource> {
  const existing = input.id ? await db.incomeSources.get(input.id) : undefined
  const src: IncomeSource = {
    id: input.id ?? uid(),
    name: input.name,
    defaultAmount: input.defaultAmount,
    color: input.color,
    active: input.active ?? true,
    // Keep the payment-tracking flag unless explicitly changed.
    trackPayments: input.trackPayments ?? existing?.trackPayments,
    updatedAt: now(),
  }
  await db.incomeSources.put(src)
  queuePush('incomeSources', src)
  return src
}

// Switch a stream between a fixed monthly figure and logged payments. Tracked
// streams ignore the default, so when turning tracking on we first write the
// default into every month up to and including this one that was relying on
// it — history stays exactly as it displayed, and this month's running figure
// becomes the opening amount that new payments add to. Future months start
// from zero and build up from payments.
export async function setTrackPayments(sourceId: string, on: boolean): Promise<void> {
  const src = await db.incomeSources.get(sourceId)
  // Strict compare: a never-decided stream (undefined) still gets an explicit
  // true/false stored, so the + screen knows whether to add or set.
  if (!src || src.trackPayments === on) return

  if (on && src.defaultAmount > 0) {
    const settings = await db.settings.get('singleton')
    const startDay = settings?.cycleStartDay ?? 1
    const current = getCycle(startDay)
    const first = await db.transactions.orderBy('date').first()
    let c = first ? getCycle(startDay, fromISO(first.date)) : current
    if (c.key > current.key) c = current
    for (let guard = 0; c.key <= current.key && guard < 240; guard++) {
      const existing = await db.incomeOverrides.get(overrideId(sourceId, c.key))
      if (!existing || existing.deleted) await setIncomeOverride(sourceId, c.key, src.defaultAmount)
      c = shiftCycle(c, startDay, 1)
    }
  }

  const updated: IncomeSource = { ...src, trackPayments: on, updatedAt: now() }
  await db.incomeSources.put(updated)
  queuePush('incomeSources', updated)
}

// ---- Income payments ----
export async function addIncomePayment(input: {
  sourceId: string
  date: string
  amount: number
  note?: string
}): Promise<IncomePayment> {
  // Logging a payment implies the stream is payment-tracked.
  await setTrackPayments(input.sourceId, true)
  const t = now()
  const row: IncomePayment = {
    id: uid(),
    sourceId: input.sourceId,
    date: input.date,
    amount: input.amount,
    note: input.note?.trim() ?? '',
    createdAt: t,
    updatedAt: t,
  }
  await db.incomePayments.put(row)
  queuePush('incomePayments', row)
  return row
}

export async function updateIncomePayment(
  id: string,
  patch: Partial<Pick<IncomePayment, 'date' | 'amount' | 'note'>>,
): Promise<void> {
  const existing = await db.incomePayments.get(id)
  if (!existing) return
  const updated: IncomePayment = { ...existing, ...patch, id, updatedAt: now() }
  await db.incomePayments.put(updated)
  queuePush('incomePayments', updated)
}

export async function deleteIncomePayment(id: string): Promise<void> {
  const existing = await db.incomePayments.get(id)
  if (!existing) return
  const updated: IncomePayment = { ...existing, deleted: true, updatedAt: now() }
  await db.incomePayments.put(updated)
  queuePush('incomePayments', updated)
}

export async function deleteIncomeSource(id: string): Promise<void> {
  const existing = await db.incomeSources.get(id)
  if (!existing) return
  const updated = { ...existing, deleted: true, active: false, updatedAt: now() }
  await db.incomeSources.put(updated)
  queuePush('incomeSources', updated)
}

// Set (or update) the amount for one source in one month. Passing `null` clears
// the override so the source falls back to its default amount.
export async function setIncomeOverride(
  sourceId: string,
  monthKey: string,
  amount: number | null,
): Promise<void> {
  const id = overrideId(sourceId, monthKey)
  if (amount == null) {
    const existing = await db.incomeOverrides.get(id)
    if (!existing) return
    const updated = { ...existing, deleted: true, updatedAt: now() }
    await db.incomeOverrides.put(updated)
    queuePush('incomeOverrides', updated)
    return
  }
  const row: IncomeOverride = { id, sourceId, monthKey, amount, updatedAt: now() }
  await db.incomeOverrides.put(row)
  queuePush('incomeOverrides', row)
}

// ---- Assets (savings, investments, net worth) ----

// Save an asset from what the user sees: its CURRENT value and schedule. If the
// value or the automatic monthly contribution changed, the figure is re-based on
// today, so contributions already counted are never counted twice. Contributions
// start the day after they're switched on (today's value already includes today).
export async function saveAsset(input: {
  id?: string
  name: string
  kind: AssetKind
  value: number
  monthlyAdd?: number
  addDay?: number
  inSafetyNet?: boolean // investments and shares: opt in
  outOfSafetyNet?: boolean // savings: opt out
  group?: string
  color: string
}): Promise<Asset> {
  const today = todayISO()
  const existing = input.id ? await db.assets.get(input.id) : undefined
  const monthlyAdd = input.kind === 'debt' ? 0 : Math.max(input.monthlyAdd ?? 0, 0)
  const addDay = monthlyAdd > 0 ? Math.min(Math.max(Math.round(input.addDay ?? 1), 1), 31) : undefined

  let amount = input.value
  let asOf = today
  if (existing) {
    const unchanged =
      Math.abs(assetValue(existing, today) - input.value) < 0.005 &&
      (existing.monthlyAdd ?? 0) === monthlyAdd &&
      (existing.addDay ?? undefined) === addDay
    if (unchanged) {
      amount = existing.amount
      asOf = existing.asOf
    }
  }
  const addSince =
    monthlyAdd > 0 ? (existing?.monthlyAdd && existing.addSince ? existing.addSince : addDaysISO(today, 1)) : undefined

  const row: Asset = {
    id: existing?.id ?? uid(),
    name: input.name,
    kind: input.kind,
    amount,
    asOf,
    monthlyAdd: monthlyAdd > 0 ? monthlyAdd : undefined,
    addDay,
    addSince,
    inSafetyNet: input.kind === 'investment' || input.kind === 'shares' ? !!input.inSafetyNet : undefined,
    // Kept undefined until first switched off, so sync keeps working before the
    // 0013 migration adds the column; once set it stays a real true/false.
    outOfSafetyNet:
      input.kind === 'savings' && (input.outOfSafetyNet || existing?.outOfSafetyNet !== undefined)
        ? !!input.outOfSafetyNet
        : undefined,
    group: input.group?.trim() || undefined,
    color: input.color,
    updatedAt: now(),
  }
  await db.assets.put(row)
  queuePush('assets', row)
  void recordNetWorthSnapshot()
  return row
}

// Quick update of just the value (e.g. after checking a statement or withdrawing).
export async function setAssetValue(id: string, value: number): Promise<void> {
  const existing = await db.assets.get(id)
  if (!existing) return
  const row: Asset = { ...existing, amount: value, asOf: todayISO(), updatedAt: now() }
  await db.assets.put(row)
  queuePush('assets', row)
  void recordNetWorthSnapshot()
}

export async function deleteAsset(id: string): Promise<void> {
  const existing = await db.assets.get(id)
  if (!existing) return
  const row: Asset = { ...existing, deleted: true, updatedAt: now() }
  await db.assets.put(row)
  queuePush('assets', row)
  void recordNetWorthSnapshot()
}

// ---- Wellbeing preferences ----
export const DEFAULT_WELLBEING: Wellbeing = {
  id: 'singleton',
  forMeMonthly: 0,
  emergencyLabel: '',
  emergencyAmount: 0,
  updatedAt: 0,
}

export async function saveWellbeing(patch: Partial<Wellbeing>): Promise<void> {
  const existing = (await db.wellbeing.get('singleton')) ?? DEFAULT_WELLBEING
  const row: Wellbeing = { ...existing, ...patch, id: 'singleton', updatedAt: now() }
  await db.wellbeing.put(row)
  queuePush('wellbeing', row)
}

// The category whose spending draws from the "Just for me" fund. Reuses one
// named "Just for me" if it exists (e.g. created on another device), otherwise
// creates it — so there's never more than one.
export async function ensureForMeCategory(): Promise<string> {
  const all = await db.categories.toArray()
  const found = all.find((c) => !c.archived && c.name.trim().toLowerCase() === 'just for me')
  if (found) return found.id
  const cat = await upsertCategory({ name: 'Just for me', group: 'discretionary', color: '#ec4899', icon: '💛', monthlyBudget: 0 })
  return cat.id
}

// ---- Settings ----
export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const existing = await db.settings.get('singleton')
  const base: Settings = existing ?? {
    id: 'singleton',
    monthlyIncome: 0,
    savingsTarget: 3000,
    currency: 'RM',
    cycleStartDay: 1,
    onboarded: false,
    updatedAt: 0,
  }
  const updated: Settings = { ...base, ...patch, id: 'singleton', updatedAt: now() }
  // Remember when the savings target changed, so earlier months keep theirs.
  if (base.onboarded && patch.savingsTarget !== undefined && patch.savingsTarget !== base.savingsTarget) {
    const key = getCycle(updated.cycleStartDay).key
    updated.savingsTargets = { ...(base.savingsTargets ?? { '0000-00': base.savingsTarget }), [key]: patch.savingsTarget }
  }
  await db.settings.put(updated)
  queuePush('settings', updated)
}

// ---- Fasting ----
export const DEFAULT_FAST_PROFILE: FastProfile = {
  id: 'profile',
  regimen: '16:8',
  customHours: 16,
  baselineAt: null,
  baselineDate: null,
  baselineHours: 0,
  baselineStreak: 0,
  baselineLongestHours: 0,
  updatedAt: 0,
}

export async function saveFastProfile(patch: Partial<Omit<FastProfile, 'id'>>): Promise<void> {
  const existing = (await db.fastProfile.get('profile')) ?? DEFAULT_FAST_PROFILE
  const updated: FastProfile = { ...existing, ...patch, id: 'profile', updatedAt: now() }
  await db.fastProfile.put(updated)
  queuePush('fastProfile', updated)
}

// Only one fast runs at a time: starting while one is running returns it.
export async function startFast(input: { goalHours: number; regimen: string; startAt?: number }): Promise<Fast> {
  const running = await db.fasts.filter((f) => !f.deleted && f.endAt == null).first()
  if (running) return running
  const t = now()
  const row: Fast = {
    id: uid(),
    startAt: input.startAt ?? t,
    tz: currentTimeZone(),
    goalHours: input.goalHours,
    regimen: input.regimen,
    note: '',
    createdAt: t,
    updatedAt: t,
  }
  await db.fasts.put(row)
  queuePush('fasts', row)
  return row
}

export async function updateFast(
  id: string,
  patch: Partial<Pick<Fast, 'startAt' | 'endAt' | 'goalHours' | 'regimen' | 'note'>>,
): Promise<void> {
  const existing = await db.fasts.get(id)
  if (!existing) return
  const updated: Fast = { ...existing, ...patch, id, updatedAt: now() }
  await db.fasts.put(updated)
  queuePush('fasts', updated)
}

export async function endFast(id: string, endAt: number = now()): Promise<void> {
  await updateFast(id, { endAt })
}

// Undo an accidental "End fast": the fast keeps running from its original start.
export async function resumeFast(id: string): Promise<void> {
  const existing = await db.fasts.get(id)
  if (!existing) return
  const { endAt: _ended, ...rest } = existing
  const updated: Fast = { ...rest, updatedAt: now() }
  await db.fasts.put(updated)
  queuePush('fasts', updated)
}

export async function deleteFast(id: string): Promise<void> {
  const existing = await db.fasts.get(id)
  if (!existing) return
  const updated: Fast = { ...existing, deleted: true, updatedAt: now() }
  await db.fasts.put(updated)
  queuePush('fasts', updated)
}

// ---- Weight ----
export async function addWeight(input: { date: string; kg: number; note?: string }): Promise<WeightEntry> {
  const t = now()
  const row: WeightEntry = { id: uid(), date: input.date, kg: input.kg, note: input.note?.trim() ?? '', createdAt: t, updatedAt: t }
  await db.weights.put(row)
  queuePush('weights', row)
  return row
}

export async function updateWeight(id: string, patch: Partial<Pick<WeightEntry, 'date' | 'kg' | 'note'>>): Promise<void> {
  const existing = await db.weights.get(id)
  if (!existing) return
  const updated: WeightEntry = { ...existing, ...patch, id, updatedAt: now() }
  await db.weights.put(updated)
  queuePush('weights', updated)
}

export async function deleteWeight(id: string): Promise<void> {
  const existing = await db.weights.get(id)
  if (!existing) return
  const updated: WeightEntry = { ...existing, deleted: true, updatedAt: now() }
  await db.weights.put(updated)
  queuePush('weights', updated)
}

// ---- Net worth history ----

// Save this month's net worth (overwriting earlier saves this month) so the
// history chart has real numbers. Past months are never touched.
export async function recordNetWorthSnapshot(): Promise<void> {
  const assets = await db.assets.toArray()
  const worth = summarizeWorth(assets)
  if (!worth.hasAny) return
  const id = monthKeyOf(todayISO())
  const round = (n: number) => Math.round(n * 100) / 100
  const existing = await db.netWorthSnapshots.get(id)
  if (
    existing &&
    !existing.deleted &&
    round(existing.netWorth) === round(worth.netWorth) &&
    round(existing.safetyNet) === round(worth.safetyNet)
  ) {
    return
  }
  const row = { id, netWorth: round(worth.netWorth), safetyNet: round(worth.safetyNet), updatedAt: now() }
  await db.netWorthSnapshots.put(row)
  queuePush('netWorthSnapshots', row)
}

// ---- Steps ----

// Save a day's step count (replaces any earlier count for that day).
export async function setSteps(date: string, steps: number, kcal?: number | null): Promise<void> {
  const row = {
    id: date,
    steps: Math.max(0, Math.round(steps)),
    kcal: kcal != null && kcal > 0 ? Math.round(kcal) : null,
    updatedAt: now(),
  }
  await db.steps.put(row)
  queuePush('steps', row)
}

export async function deleteSteps(date: string): Promise<void> {
  const existing = await db.steps.get(date)
  if (!existing) return
  const row = { ...existing, deleted: true, updatedAt: now() }
  await db.steps.put(row)
  queuePush('steps', row)
}

// Personal details used for calorie estimates.
// Read-modify-write inside one transaction: two quick edits (e.g. leaving the
// height box by tapping Male/Female) must not overwrite each other.
export async function saveHealthProfile(patch: Partial<Omit<HealthProfile, 'id'>>): Promise<void> {
  const row = await db.transaction('rw', db.healthProfile, async () => {
    const existing = await db.healthProfile.get('health')
    const next: HealthProfile = {
      id: 'health',
      birthYear: null,
      heightCm: null,
      sex: null,
      ...existing,
      ...patch,
      updatedAt: now(),
    }
    await db.healthProfile.put(next)
    return next
  })
  queuePush('healthProfile', row)
}
