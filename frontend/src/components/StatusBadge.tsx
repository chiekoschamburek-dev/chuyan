import type { CSSProperties } from 'react'
import type { Prediction, RecordError, RecordStatus } from '../types/api'
import { ERROR_CODE_META, formatConfidence } from '../lib/format'

export type SemanticTone = 'nominal' | 'caution' | 'interrupt'

export function recordStatusToIsxState(status: RecordStatus): SemanticTone {
  if (status === 'recognized') return 'nominal'
  if (status === 'pending_model') return 'caution'
  return 'interrupt'
}

/**
 * Industrial 3-state indicator with dual encoding (color + geometric shape + code):
 * - recognized  -> NOMINAL (6px square dot, silent neutral)
 * - pending_model -> CAUTION (6px dot + 3px left bar + amber text)
 * - failed      -> INTERRUPT (6px breathing dot + 4px left bar + red text)
 */
export function StatusBadge({
  status,
  compact = false,
}: {
  status: RecordStatus
  compact?: boolean
}) {
  const tone = recordStatusToIsxState(status)
  const label =
    status === 'recognized'
      ? compact
        ? '已识别'
        : '已识别 · NOMINAL'
      : status === 'pending_model'
        ? compact
          ? '待识别'
          : '待模型 · CAUTION'
        : compact
          ? '异常'
          : '异常 · INTERRUPT'

  const borderClass =
    tone === 'interrupt'
      ? 'border-l-4 border-l-isx-interrupt text-isx-interrupt'
      : tone === 'caution'
        ? 'border-l-[3px] border-l-isx-caution text-isx-caution'
        : 'border-l-2 border-l-isx-nominal text-isx-text2'

  return (
    <span
      className={`inline-flex items-center gap-2 border border-isx-line-weak bg-isx-page px-2 py-0.5 font-mono text-[10px] font-bold tracking-[0.12em] uppercase whitespace-nowrap ${borderClass}`}
    >
      <span className="isx-dot" data-state={tone} aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}

export function ErrorCodeTag({ errorCode }: { errorCode: RecordError }) {
  const meta = ERROR_CODE_META[errorCode]
  return (
    <span
      className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 border border-isx-line-weak border-l-4 border-l-isx-interrupt bg-isx-page px-2 py-1 text-[11px] text-isx-interrupt"
      title={meta.detail}
    >
      <span className="font-bold">{meta.label}</span>
      <code className="font-mono text-[10px] tracking-[0.08em] uppercase text-isx-text2">
        {errorCode}
      </code>
    </span>
  )
}

/**
 * Monochrome industrial chamfered vehicle-plate tag (4px diagonal cut chip).
 * Never introduces a competing accent hue.
 */
export function PlateBadge({
  plate,
  onClick,
  size = 'sm',
}: {
  plate: string | null
  onClick?: () => void
  size?: 'xs' | 'sm' | 'md'
}) {
  if (!plate) {
    return <span className="isx-micro shrink-0 whitespace-nowrap text-isx-text3">NO PLATE</span>
  }

  const sizeClass = {
    xs: 'px-2 py-0.5 text-[11px]',
    sm: 'px-2.5 py-1 text-xs',
    md: 'px-3 py-1 text-sm',
  }[size]

  const province = plate.slice(0, 1)
  const rest = plate.slice(1)

  const inner = (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap font-mono font-bold text-isx-text ${sizeClass}`}
    >
      <span>{province}</span>
      <span className="inline-block h-1 w-1 bg-isx-line" aria-hidden="true" />
      <span className="tracking-[0.08em]">{rest}</span>
    </span>
  )

  if (onClick) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onClick()
        }}
        title={`按车牌 ${plate} 检索档案`}
        className="isx-cut isx-cut--chip isx-card--interactive inline-flex shrink-0"
      >
        {inner}
      </button>
    )
  }

  return <span className="isx-cut isx-cut--chip inline-flex shrink-0">{inner}</span>
}

/**
 * Mineral prediction readout block following LABEL -> DATA+UNIT -> REAL DATA GAUGE -> META.
 */
export function MineralPredictionChip({
  prediction,
  compact = false,
}: {
  prediction: Prediction
  compact?: boolean
}) {
  const score = prediction.score
  const clamped = score !== null ? Math.max(0, Math.min(1, score)) : 0
  const gaugeState: SemanticTone = score !== null && score < 0.6 ? 'caution' : 'nominal'

  return (
    <div className="min-w-0 space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <div className="min-w-0">
          {!compact && <span className="isx-label">MINERAL ASSAY</span>}
          <p
            className={`truncate font-bold text-isx-text ${compact ? 'text-xs' : 'mt-1 text-sm'}`}
            title={prediction.mineral}
          >
            {prediction.mineral}
          </p>
        </div>
        {score !== null && (
          <div className="isx-readout-value shrink-0">
            <span className="isx-num" style={{ fontSize: compact ? '13px' : '18px' }}>
              {formatConfidence(score).replace('%', '')}
            </span>
            <span className="isx-unit">%</span>
          </div>
        )}
      </div>

      {score !== null && (
        <div
          className="isx-gauge"
          data-state={gaugeState}
          style={{ '--v': clamped } as CSSProperties}
        >
          <div className="isx-gauge-track">
            <div className="isx-gauge-fill" />
          </div>
        </div>
      )}

      {!compact && (
        <div className="flex items-start justify-between gap-3 pt-1">
          <span className="isx-micro shrink-0 whitespace-nowrap pt-0.5">MODEL VER</span>
          <code
            className="min-w-0 break-all text-right font-mono text-[11px] text-isx-text2 [font-variant-numeric:tabular-nums]"
            title={prediction.model_version}
          >
            {prediction.model_version}
          </code>
        </div>
      )}
    </div>
  )
}
