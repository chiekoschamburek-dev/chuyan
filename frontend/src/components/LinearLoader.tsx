/**
 * Industrial linear sweep loader (50-data.md §6):
 * Strictly linear horizontal motion with hard stop — zero circular spinners.
 */
export function LinearLoader({
  active,
  label,
}: {
  active: boolean
  label?: string
}) {
  if (!active) return null
  return (
    <div className="space-y-1" role="status" aria-live="polite">
      {label && <span className="isx-micro block">{label}</span>}
      <div className="isx-linear-track">
        <div className="isx-linear-bar" />
      </div>
    </div>
  )
}
