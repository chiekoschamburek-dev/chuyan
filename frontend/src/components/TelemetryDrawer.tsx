import { useEffect } from 'react'
import { X } from 'lucide-react'
import type { IsxState } from '../lib/isx'

export interface TelemetryLogEntry {
  id: string
  time: string
  module: string
  state: IsxState
  code: string
  message: string
  acknowledged: boolean
}

interface TelemetryDrawerProps {
  open: boolean
  entries: TelemetryLogEntry[]
  onAcknowledgeOne: (id: string) => void
  onAcknowledgeAll: () => void
  onClose: () => void
}

const SEVERITY_RANK: Record<IsxState, number> = {
  INTERRUPT: 0,
  CAUTION: 1,
  NOMINAL: 2,
}

/**
 * Industrial Alarm & Telemetry Feed (50-data.md §5):
 * - Sorted by Unacked first -> Severity (INTERRUPT > CAUTION > NOMINAL) -> Time desc.
 * - Acknowledged alerts NEVER vanish; they desaturate and sink into the verified log.
 */
export function TelemetryDrawer({
  open,
  entries,
  onAcknowledgeOne,
  onAcknowledgeAll,
  onClose,
}: TelemetryDrawerProps) {
  useEffect(() => {
    if (!open) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  if (!open) return null

  const unacked = entries
    .filter((e) => !e.acknowledged)
    .sort((a, b) => SEVERITY_RANK[a.state] - SEVERITY_RANK[b.state])
  const acked = entries.filter((e) => e.acknowledged)

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#07090A]/75"
      role="dialog"
      aria-modal="true"
      aria-label="系统遥测与告警流"
      onClick={onClose}
    >
      <aside
        className="isx-enter flex h-full w-full max-w-lg flex-col border-l border-isx-line bg-isx-page"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="isx-hazard-bar flex items-center justify-between border-b border-isx-line px-4 py-2">
          <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-isx-text uppercase">
            SYS-LOG // ALARM &amp; TELEMETRY FEED
          </span>
          <button
            type="button"
            onClick={onClose}
            className="isx-btn isx-btn--sm"
            aria-label="关闭遥测日志"
          >
            <X className="h-3.5 w-3.5" />
            <span>CLOSE</span>
          </button>
        </div>

        <div className="flex items-center justify-between border-b border-isx-line-weak bg-isx-panel px-4 py-3">
          <div>
            <span className="isx-label">SORT: SEVERITY &gt; TIME</span>
            <p className="mt-0.5 text-xs text-isx-text2">
              未确认告警 <strong className="isx-num text-isx-text">{unacked.length}</strong> ·
              已归档记录 <strong className="isx-num text-isx-text">{acked.length}</strong>
            </p>
          </div>
          {unacked.length > 0 && (
            <button
              type="button"
              onClick={onAcknowledgeAll}
              className="isx-btn isx-btn--primary isx-btn--sm"
            >
              全部确认 ACK ALL
            </button>
          )}
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-4">
          {/* Active Unacknowledged Section */}
          <section>
            <div className="isx-zone-head">
              <span className="isx-zone-id">FEED.A</span>
              <h3 className="isx-zone-title">
                活动告警队列 <span>UNACKNOWLEDGED</span>
              </h3>
              <span className="isx-zone-count">{String(unacked.length).padStart(2, '0')} ACTIVE</span>
            </div>

            {unacked.length === 0 ? (
              <div className="border border-isx-line-weak bg-isx-panel px-3 py-4 font-mono text-[11px] text-isx-text3">
                NO ACTIVE ALERTS // 当前无未确认告警
              </div>
            ) : (
              <ul className="space-y-2">
                {unacked.map((entry) => {
                  const stateLower = entry.state.toLowerCase()
                  return (
                    <li
                      key={entry.id}
                      className="isx-alert justify-between"
                      data-state={stateLower}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="isx-dot" data-state={stateLower} aria-hidden="true" />
                          <span className="isx-num text-[10px] text-isx-text2">{entry.time}</span>
                          <span className="border border-isx-line-weak bg-isx-page px-1.5 py-0.5 font-mono text-[10px] text-isx-text">
                            {entry.module}
                          </span>
                          <span
                            className={`font-mono text-[10px] font-bold uppercase ${
                              entry.state === 'INTERRUPT'
                                ? 'text-isx-interrupt'
                                : entry.state === 'CAUTION'
                                  ? 'text-isx-caution'
                                  : 'text-isx-text2'
                            }`}
                          >
                            {entry.code}
                          </span>
                        </div>
                        <p className="mt-1.5 break-words text-xs text-isx-text">{entry.message}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAcknowledgeOne(entry.id)}
                        className="isx-btn isx-btn--sm shrink-0"
                      >
                        ACK
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          {/* Acknowledged / Historical Log (Never Deleted, Desaturated) */}
          <section>
            <div className="isx-zone-head">
              <span className="isx-zone-id">FEED.B</span>
              <h3 className="isx-zone-title">
                已确认遥测历史 <span>VERIFIED LOG</span>
              </h3>
              <span className="isx-zone-count">{String(acked.length).padStart(2, '0')} ARCHIVED</span>
            </div>

            {acked.length === 0 ? (
              <div className="border border-isx-line-weak bg-isx-panel px-3 py-4 font-mono text-[11px] text-isx-text3">
                NO VERIFIED EVENTS YET // 尚无历史确认记录
              </div>
            ) : (
              <ul className="space-y-1.5">
                {acked.map((entry) => (
                  <li
                    key={entry.id}
                    className="border border-isx-line-weak border-l-[3px] border-l-isx-text3 bg-isx-panel px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-isx-text2">
                      <span className="isx-num">{entry.time}</span>
                      <span>{entry.module}</span>
                      <span>{entry.code}</span>
                      <span className="ml-auto text-isx-text3">[ACK]</span>
                    </div>
                    <p className="mt-1 break-words text-xs text-isx-text2">{entry.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </aside>
    </div>
  )
}
