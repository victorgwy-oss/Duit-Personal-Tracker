import type { ReactNode } from 'react'

// Shared building blocks so every tab has the same polished-dark look.

export function ScreenHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-3 mb-5 rise">
      <div className="min-w-0">
        {subtitle && <div className="text-[13px] text-ink-400">{subtitle}</div>}
        <h1 className="screen-title text-[26px] leading-tight font-bold text-ink-100 truncate">{title}</h1>
      </div>
      {right}
    </header>
  )
}

// A pill-shaped toggle: one track, the chosen option raised.
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  className = '',
}: {
  options: { value: T; label: ReactNode }[]
  value: T
  onChange: (v: T) => void
  className?: string
}) {
  return (
    <div className={`flex p-1 rounded-2xl bg-ink-800/60 border border-white/[0.06] ${className}`}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={String(o.value)}
            onClick={() => onChange(o.value)}
            className={`flex-1 py-2 rounded-xl text-sm transition ${
              on ? 'bg-gradient-to-b from-brand-400 to-brand-500 text-ink-950 font-semibold shadow' : 'text-ink-400'
            }`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function SectionHeader({ icon, title, action }: { icon?: ReactNode; title: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-2.5 px-1">
      <h3 className="section-title flex items-center gap-2 text-sm font-semibold text-ink-200">
        {icon && <span className="text-brand-400">{icon}</span>}
        {title}
      </h3>
      {action}
    </div>
  )
}

// Empty state: an icon bubble and a friendly line or two.
export function EmptyState({ icon, title, hint }: { icon: ReactNode; title: string; hint?: string }) {
  return (
    <div className="text-center py-14">
      <div className="mx-auto mb-3 h-16 w-16 rounded-3xl bg-ink-800/70 border border-white/[0.06] flex items-center justify-center text-3xl">
        {icon}
      </div>
      <p className="text-ink-200 font-medium">{title}</p>
      {hint && <p className="text-sm text-ink-500 mt-1">{hint}</p>}
    </div>
  )
}
