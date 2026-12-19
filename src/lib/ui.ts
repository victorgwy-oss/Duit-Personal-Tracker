// Small styling helpers shared by screens.

// A colour at reduced opacity, for tinted icon chips and soft fills.
// Accepts #rgb / #rrggbb; anything else is returned unchanged.
export function tint(color: string, alpha: number): string {
  let hex = color.trim()
  if (/^#[0-9a-f]{3}$/i.test(hex)) hex = '#' + [...hex.slice(1)].map((c) => c + c).join('')
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return color
  const a = Math.round(Math.min(Math.max(alpha, 0), 1) * 255)
    .toString(16)
    .padStart(2, '0')
  return hex + a
}

// Staggered entrance: pass the card's position on the screen.
export const rise = (i: number) => ({ animationDelay: `${Math.min(i, 10) * 45}ms` })

export function greeting(d = new Date()): string {
  const h = d.getHours()
  if (h < 5) return 'Good night'
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}
