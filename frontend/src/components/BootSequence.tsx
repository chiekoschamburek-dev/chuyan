import { useEffect, useState } from 'react'
import { BrandMark } from './BrandMark'

interface BootSequenceProps {
  visible: boolean
  backendOnline: boolean | null
  onComplete: () => void
}

const CHECK_LINES = [
  { id: '01', module: 'CHY-CORE // OPTICAL ASSAY ENGINE', status: 'LOCKED' },
  { id: '02', module: 'EXIF-NORM & RGB-2048 PIPELINE', status: 'CALIBRATED' },
  { id: '03', module: 'ISX TELEMETRY & LATCHING BUS', status: 'ONLINE' },
] as const

/**
 * Rhine-Lab / Endfield mechanical terminal calibration overlay.
 * Fast (~760ms), strictly linear + hard-stop geometry, zero bounce/blur,
 * automatically skipped under prefers-reduced-motion: reduce.
 */
export function BootSequence({ visible, backendOnline, onComplete }: BootSequenceProps) {
  const [step, setStep] = useState(0)
  const [exiting, setExiting] = useState(false)

  useEffect(() => {
    if (!visible) return

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      onComplete()
      return
    }

    setStep(1)
    setExiting(false)
    const t1 = window.setTimeout(() => setStep(2), 190)
    const t2 = window.setTimeout(() => setStep(3), 380)
    const t3 = window.setTimeout(() => setStep(4), 580)
    const t4 = window.setTimeout(() => setExiting(true), 880)
    const t5 = window.setTimeout(() => onComplete(), 1080)

    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.clearTimeout(t3)
      window.clearTimeout(t4)
      window.clearTimeout(t5)
    }
  }, [visible, onComplete])

  if (!visible) return null

  const progress = Math.min(1, step / 4)

  return (
    <div
      className={`fixed inset-0 z-[80] flex items-center justify-center bg-isx-page px-4 transition-opacity duration-[180ms] ${
        exiting ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      aria-label="终端初始化校准"
    >
      <div className="isx-panel isx-panel--flush w-full max-w-xl">
        <div className="isx-flush-clip bg-isx-panel">
          {/* Industrial Hatch Header */}
          <div className="isx-hazard-bar flex items-center justify-between gap-2 border-b border-isx-line py-1.5 pr-5 pl-4">
            <span className="min-w-0 truncate font-mono text-[10px] font-bold tracking-[0.18em] text-isx-text uppercase">
              RHINE-ENDFIELD JOINT PROTOCOL // CHY-01
            </span>
            <span className="isx-num shrink-0 text-[10px] text-isx-text2">
              {String(Math.round(progress * 100)).padStart(3, '0')}%
            </span>
          </div>

          <div className="p-4">
            <div className="flex items-center gap-4 border-b border-isx-line-weak pb-4">
              <BrandMark className="h-11 w-11 shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="isx-label">ORE ASSAY TERMINAL // INITIALIZING</span>
                <p className="mt-1 text-lg font-bold tracking-normal text-isx-text">
                  雏雁矿种视觉鉴真终端
                </p>
              </div>
              <span className="shrink-0 bg-isx-signal px-2 py-1 font-mono text-[10px] font-bold tracking-[0.16em] text-isx-on-signal">
                BOOT
              </span>
            </div>

            {/* Sequential Module Checks */}
            <div className="mt-4 space-y-2 font-mono text-xs">
              {CHECK_LINES.map((line, index) => {
                const active = step > index
                return (
                  <div
                    key={line.id}
                    className={`flex items-center justify-between gap-2 border border-isx-line-weak bg-isx-page px-3 py-2 transition-opacity duration-[90ms] ${
                      active ? 'opacity-100' : 'opacity-25'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="shrink-0 text-[10px] text-isx-text3">{line.id}</span>
                      <span className="min-w-0 truncate text-[11px] tracking-[0.08em] text-isx-text">
                        {line.module}
                      </span>
                    </div>
                    <span className="shrink-0 text-[10px] font-bold tracking-[0.14em] text-isx-text2">
                      [{active ? line.status : 'WAIT'}]
                    </span>
                  </div>
                )
              })}

              <div
                className={`flex items-center justify-between gap-2 border border-isx-line-weak bg-isx-page px-3 py-2 transition-opacity duration-[90ms] ${
                  step >= 4 ? 'opacity-100' : 'opacity-25'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="shrink-0 text-[10px] text-isx-text3">04</span>
                  <span className="min-w-0 truncate text-[11px] tracking-[0.08em] text-isx-text">
                    SQLITE-WAL BACKEND HEARTBEAT
                  </span>
                </div>
                <span
                  className={`shrink-0 text-[10px] font-bold tracking-[0.14em] ${
                    backendOnline === false
                      ? 'text-isx-interrupt'
                      : backendOnline === true
                        ? 'text-isx-text'
                        : 'text-isx-caution'
                  }`}
                >
                  [
                  {backendOnline === true
                    ? 'NOMINAL'
                    : backendOnline === false
                      ? 'OFFLINE'
                      : 'PROBING'}
                  ]
                </span>
              </div>
            </div>

            {/* Linear Calibration Gauge */}
            <div className="mt-4">
              <div className="isx-gauge-track h-1">
                <div
                  className="h-full bg-isx-signal transition-[width] duration-[140ms]"
                  style={{ width: `${progress * 100}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="isx-micro min-w-0 truncate">DATUM CALIBRATION // LINEAR LOCK</span>
                <button
                  type="button"
                  onClick={onComplete}
                  className="isx-micro shrink-0 px-1 py-0.5 text-isx-text underline decoration-isx-line underline-offset-4 hover:bg-isx-signal hover:text-isx-on-signal hover:no-underline"
                >
                  SKIP &gt;
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
