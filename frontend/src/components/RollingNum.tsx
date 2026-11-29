import { useEffect, useRef, useState } from 'react'

interface RollingNumProps {
  value: number
  decimals?: number
  padStart?: number
  durationMs?: number
  className?: string
}

/**
 * Rhine-Lab mechanical number ticker (40-motion.md §7):
 * - 90ms linear-ease mechanical stepping with >2% delta threshold.
 * - Immediately snaps under prefers-reduced-motion: reduce.
 */
export function RollingNum({
  value,
  decimals = 0,
  padStart = 0,
  durationMs = 90,
  className = 'isx-num',
}: RollingNumProps) {
  const [display, setDisplay] = useState(value)
  const prevRef = useRef(value)

  useEffect(() => {
    const from = prevRef.current
    prevRef.current = value

    if (from === value) {
      setDisplay(value)
      return
    }

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    const delta = Math.abs(value - from)
    const threshold = Math.abs(from) * 0.02

    if (reduced || durationMs <= 0 || (from !== 0 && delta <= threshold)) {
      setDisplay(value)
      return
    }

    let rafId = 0
    const start = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / durationMs)
      // Mechanical fast-out curve approximation matching cubic-bezier(0.2, 0, 0, 1)
      const eased = 1 - Math.pow(1 - k, 2.4)
      setDisplay(from + (value - from) * eased)
      if (k < 1) {
        rafId = requestAnimationFrame(step)
      } else {
        setDisplay(value)
      }
    }
    rafId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(rafId)
  }, [value, durationMs])

  const formatted = (() => {
    const raw = decimals > 0 ? display.toFixed(decimals) : String(Math.round(display))
    if (padStart > 0 && decimals === 0) {
      return raw.padStart(padStart, '0')
    }
    return raw
  })()

  return <span className={className}>{formatted}</span>
}
