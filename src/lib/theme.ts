// Look & feel. "classic" is the standard dark look; "fantasy" re-skins the app
// as an old-world adventure (warm stone, antique brass, serif type, a few
// renamed labels). Purely cosmetic: no scoring. Saved per device.

import { useSyncExternalStore } from 'react'

export type Theme = 'classic' | 'fantasy'
const KEY = 'vigor_theme'
const listeners = new Set<() => void>()

export function getTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === 'fantasy' ? 'fantasy' : 'classic'
  } catch {
    return 'classic'
  }
}

// Puts the theme on <html data-theme> (CSS does the rest) and tints the phone's
// status bar to match.
export function applyTheme(t: Theme = getTheme()) {
  document.documentElement.dataset.theme = t
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'fantasy' ? '#120f0b' : '#0f172a')
}

export function setTheme(t: Theme) {
  localStorage.setItem(KEY, t)
  applyTheme(t)
  listeners.forEach((l) => l())
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getTheme, () => 'classic')
}

// What the Fantasy look calls you (e.g. "Sir Galahad"); blank = "adventurer". Per
// device, like the look itself, and typed by each person (never hardcoded).
const NAME = 'vigor_fantasy_name'
export function getFantasyName(): string {
  try {
    return localStorage.getItem(NAME) ?? ''
  } catch {
    return ''
  }
}
export function setFantasyName(n: string) {
  localStorage.setItem(NAME, n)
  listeners.forEach((l) => l())
}
export function useFantasyName(): string {
  return useSyncExternalStore(subscribe, getFantasyName, () => '')
}

// Pick a label for the current theme: t('Budgets', 'Provisions').
export function useThemeText(): (classic: string, fantasy: string) => string {
  const theme = useTheme()
  return (classic, fantasy) => (theme === 'fantasy' ? fantasy : classic)
}
