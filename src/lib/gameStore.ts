// Per-phone game preferences: on/off, the Stretch amount, and which badges and
// level this phone has already shown (so celebrations happen once, and badges
// stay earned even if the numbers later dip).

import { useSyncExternalStore } from 'react'

const ON = 'vigor_game'
const STRETCH = 'vigor_game_stretch'
const SEEN = 'vigor_game_seen'
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export const isGameOn = () => read(ON) !== 'off'
export function setGameOn(on: boolean) {
  localStorage.setItem(ON, on ? 'on' : 'off')
  emit()
}
export const useGameOn = () => useSyncExternalStore(subscribe, isGameOn, () => true)

export const DEFAULT_STRETCH = 10_000
export function getStretch(): number {
  const n = Number(read(STRETCH))
  return read(STRETCH) != null && Number.isFinite(n) && n >= 0 ? n : DEFAULT_STRETCH
}
export function setStretch(n: number) {
  localStorage.setItem(STRETCH, String(Math.max(0, Math.round(n))))
  emit()
}
export const useStretch = () => useSyncExternalStore(subscribe, getStretch, () => DEFAULT_STRETCH)

export interface Seen {
  badges: Record<string, string> // id → date earned
  level: number // 0 = never opened
}
let seenCache: { raw: string | null; value: Seen } | null = null
export function getSeen(): Seen {
  const raw = read(SEEN)
  if (seenCache && seenCache.raw === raw) return seenCache.value
  let value: Seen = { badges: {}, level: 0 }
  try {
    const p = raw ? JSON.parse(raw) : null
    if (p && typeof p === 'object') value = { badges: p.badges ?? {}, level: Number(p.level) || 0 }
  } catch {
    /* start fresh */
  }
  seenCache = { raw, value }
  return value
}
export function saveSeen(s: Seen) {
  localStorage.setItem(SEEN, JSON.stringify(s))
  emit()
}
export const useSeen = () => useSyncExternalStore(subscribe, getSeen, getSeen)
