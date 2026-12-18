// One small line icon per fasting phase, in the same order as PHASES in lib/fasting.ts.
// Paths are drawn on a 24×24 grid so they can sit inside an <svg> or inside the timer ring.
export const PHASE_ICON_PATHS: string[] = [
  // Digesting — fork and knife
  'M7 3v6a2 2 0 0 0 4 0V3 M9 11v10 M16 21V3c2 1.5 3 4 3 8h-3',
  // Blood sugar settling — level easing down
  'M3 7l6 6 4-4 8 8 M21 11v6h-6',
  // Fat burning ramps up — flame
  'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4.1 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z',
  // Ketosis — energy bolt
  'M13 2 4 14h7l-1 8 9-12h-7l1-8z',
  // Glycogen running out — low battery
  'M3 8h15a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z M22 11v2 M5.5 11v2',
  // Deep ketosis — sparkles
  'M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z M18.5 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z',
  // Prolonged fast — sprout (renewal)
  'M12 21v-8 M12 13c0-4 3-7 8-7 0 5-3 7-8 7z M12 15c0-3-2-5-6-5 0 3 2 5 6 5z',
]

export function PhaseIcon({ index, size = 16, className }: { index: number; size?: number; className?: string }) {
  const d = PHASE_ICON_PATHS[Math.min(Math.max(index, 0), PHASE_ICON_PATHS.length - 1)]
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d={d} />
    </svg>
  )
}
