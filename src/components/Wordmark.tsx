// "ViGor": the V and G are Victor Goh's initials, so they carry the brand colour.
// Internal ids (database name, storage keys, backup marker) still say "duit" on purpose:
// renaming those would strand data already saved on devices.
export default function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={className} aria-label="ViGor">
      <span className="text-brand-400">V</span>i<span className="text-brand-400">G</span>or
    </span>
  )
}
