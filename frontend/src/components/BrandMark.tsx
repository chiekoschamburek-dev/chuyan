export function BrandMark({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Solid carbon-ink chamfered badge so the signal chevron pops cleanly on both dark & yellow-white themes */}
      <polygon points="0,0 50,0 64,14 64,64 14,64 0,50" fill="var(--isx-line)" />
      <polygon
        points="1.5,1.5 49.4,1.5 62.5,14.6 62.5,62.5 14.6,62.5 1.5,49.4"
        fill="#111315"
      />
      {/* Faceted mineral crystal frame */}
      <polygon
        points="32,10 49,24 44,50 20,50 15,24"
        fill="none"
        stroke="#F2F4F3"
        strokeWidth="2.2"
        strokeLinejoin="miter"
      />
      {/* Chuyan industrial chevron mark in active preset signal color */}
      <polyline
        points="21,37 32,24 43,37"
        fill="none"
        stroke="var(--isx-signal)"
        strokeWidth="3.2"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      <rect x="29" y="42" width="6" height="6" fill="var(--isx-signal)" />
    </svg>
  )
}
