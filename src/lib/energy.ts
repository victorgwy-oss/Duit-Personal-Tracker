// Calorie estimates from steps and personal details. Estimates only (±20% is
// normal): real burn depends on pace, terrain and body composition.
//  - Stride ≈ 41.5% of height (41.3% for women).
//  - Walking costs ≈ 0.5 kcal per kg of body weight per km, on top of resting
//    burn (ACSM walking equation: 0.1 ml O2/kg/m ≈ 0.5 kcal/kg/km).
//  - Resting burn (BMR): Mifflin-St Jeor.

import type { HealthProfile, WeightEntry } from './types'

export function strideMetres(heightCm: number, sex: HealthProfile['sex']): number {
  return (heightCm / 100) * (sex === 'female' ? 0.413 : 0.415)
}

export function walkingKm(steps: number, heightCm: number, sex: HealthProfile['sex']): number {
  return (steps * strideMetres(heightCm, sex)) / 1000
}

export function walkingKcal(steps: number, weightKg: number, heightCm: number, sex: HealthProfile['sex']): number {
  return 0.5 * weightKg * walkingKm(steps, heightCm, sex)
}

export function restingKcal(weightKg: number, heightCm: number, age: number, sex: 'male' | 'female'): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161)
}

// Latest weigh-in on or before `date`, else the earliest one after it.
export function weightOn(weights: WeightEntry[], date: string): number | null {
  const live = weights.filter((w) => !w.deleted).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
  let best: WeightEntry | undefined
  for (const w of live) if (w.date <= date) best = w
  return (best ?? live[0])?.kg ?? null
}

export interface DayEnergy {
  km: number | null
  walking: number | null // kcal from steps
  resting: number | null // kcal for the whole day at rest
  total: number | null // resting + walking
  missing: string[] // what's needed to show the rest
}

export function dayEnergy(
  steps: number,
  date: string,
  profile: HealthProfile | undefined,
  weights: WeightEntry[],
): DayEnergy {
  const missing: string[] = []
  const height = profile?.heightCm ?? null
  const weight = weightOn(weights, date)
  const year = Number(date.slice(0, 4))
  const age = profile?.birthYear ? year - profile.birthYear : null
  if (!height) missing.push('height')
  if (weight == null) missing.push('weight')
  if (age == null) missing.push('year of birth')
  if (!profile?.sex) missing.push('male/female')
  const km = height ? walkingKm(steps, height, profile?.sex ?? null) : null
  const walking = height && weight != null ? walkingKcal(steps, weight, height, profile?.sex ?? null) : null
  const resting = height && weight != null && age != null && profile?.sex ? restingKcal(weight, height, age, profile.sex) : null
  return {
    km,
    walking: walking == null ? null : Math.round(walking),
    resting: resting == null ? null : Math.round(resting),
    total: walking != null && resting != null ? Math.round(walking + resting) : null,
    missing,
  }
}
