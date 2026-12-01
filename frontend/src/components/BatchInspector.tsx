import { useCallback, useEffect, useRef, useState } from 'react'
import { FileSearch, Search, Trash2 } from 'lucide-react'
import type { ImportResult, OreRecord } from '../types/api'
import { ApiError, getImportBatch } from '../lib/api'
import { formatLocalDateTime, isValidUuid, shortUuid } from '../lib/format'
import type { RecentBatchSummary } from '../lib/recentBatches'
import { BatchResultCard } from './BatchResultCard'
import { LinearLoader } from './LinearLoader'

interface BatchInspectorProps {
  initialBatchId: string | null
  onConsumedInitialBatch: () => void
  recentBatches: RecentBatchSummary[]
  onBatchLoaded: (batch: ImportResult) => void
  onRemoveRecent: (id: string) => void
  onOpenRecord: (record: OreRecord, list: OreRecord[]) => void
  onFilterByPlate: (plate: string) => void
  onGoToArchive: () => void
  onNotify: (tone: 'success' | 'error' | 'info', title: string, description?: string) => void
}

export function BatchInspector({
  initialBatchId,
  onConsumedInitialBatch,
  recentBatches,
  onBatchLoaded,
  onRemoveRecent,
  onOpenRecord,
  onFilterByPlate,
  onGoToArchive,
  onNotify,
}: BatchInspectorProps) {
  const [queryId, setQueryId] = useState(initialBatchId ?? recentBatches[0]?.id ?? '')
  const [activeBatch, setActiveBatch] = useState<ImportResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lookupGenRef = useRef(0)

  const lookupBatch = useCallback(
    async (rawId: string) => {
      const id = rawId.trim()
      if (!id) {
        setError('请输入批次 UUID')
        return
      }
      if (!isValidUuid(id)) {
        setError('批次 ID 需为标准 UUID 格式（如 550e8400-e29b-41d4-a716-446655440000）')
        return
      }
      const gen = ++lookupGenRef.current
      setLoading(true)
      setError(null)
      try {
        const result = await getImportBatch(id)
        if (gen !== lookupGenRef.current) return
        setActiveBatch(result)
        onBatchLoaded(result)
      } catch (err) {
        if (gen !== lookupGenRef.current) return
        const msg =
          err instanceof ApiError
            ? err.status === 404
              ? `未找到批次 ${id}（HTTP 404）`
              : err.detail
            : '查询批次失败'
        setError(msg)
        setActiveBatch(null)
      } finally {
        if (gen === lookupGenRef.current) {
          setLoading(false)
        }
      }
    },
    [onBatchLoaded],
  )

  useEffect(() => {
    if (initialBatchId) {
      setQueryId(initialBatchId)
      lookupBatch(initialBatchId)
      onConsumedInitialBatch()
    } else if (!activeBatch && recentBatches.length > 0 && !loading) {
      setQueryId(recentBatches[0].id)
      lookupBatch(recentBatches[0].id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBatchId])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    lookupBatch(queryId)
  }

  return (
    <div className="isx-enter space-y-6">
      {/* CHY-03 · SEC.A: Batch Lookup Terminal */}
      <section className="isx-panel isx-panel--flush">
        <div className="isx-flush-clip bg-isx-panel">
          <div className="isx-hazard-bar flex flex-wrap items-center justify-between gap-2 border-b border-isx-line py-1.5 pr-5 pl-4 sm:pr-7 sm:pl-6">
            <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-isx-text uppercase">
              ENDFIELD-CHY // BATCH TRACEABILITY VAULT
            </span>
            <span className="isx-readout-meta">
              {String(recentBatches.length).padStart(2, '0')} LOCAL CACHED
            </span>
          </div>
          <div className="isx-datum-line" />

          <div className="p-4 sm:p-6">
            <div className="isx-zone-head">
              <span className="isx-zone-id">CHY-03 · SEC.A</span>
              <h1 className="isx-zone-title">
                批次溯源核验 <span>BATCH AUDIT LOOKUP</span>
              </h1>
              <span className="isx-zone-count">UUID EXACT QUERY</span>
            </div>

            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
              <p className="max-w-lg text-[13px] leading-[1.45] text-isx-text2">
                输入完整批次 UUID 调取同批全部矿样的识别结论与异常代码，或从下方近期批次记录快速切换。
              </p>

              <form onSubmit={handleSubmit} className="flex w-full max-w-xl items-center gap-2">
                <input
                  type="text"
                  value={queryId}
                  onChange={(e) => setQueryId(e.target.value)}
                  placeholder="粘贴或输入完整批次 UUID..."
                  className="isx-input isx-input--mono min-w-0 flex-1"
                />
                <button type="submit" disabled={loading} className="isx-btn isx-btn--primary shrink-0">
                  <Search className="h-3.5 w-3.5" />
                  <span>{loading ? '调档中...' : '调档 AUDIT'}</span>
                </button>
              </form>
            </div>

          <div className="mt-3">
            <LinearLoader active={loading} label="FETCHING BATCH DOSSIER" />
          </div>

        {/* Recent Batches Strip */}
        {recentBatches.length > 0 && (
          <div className="mt-5 border-t border-isx-line-weak pt-4">
            <span className="isx-label">RECENT BATCHES / 本机近期批次</span>
            <div className="mt-2.5 flex gap-3 overflow-x-auto pb-1">
              {recentBatches.map((item) => {
                const isSelected = activeBatch?.id === item.id
                const total = Math.max(1, item.total)
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      setQueryId(item.id)
                      lookupBatch(item.id)
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setQueryId(item.id)
                        lookupBatch(item.id)
                      }
                    }}
                    className={`isx-card isx-card--interactive group flex w-60 shrink-0 cursor-pointer flex-col justify-between ${
                      isSelected ? 'isx-card--active' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        {isSelected && (
                          <span className="bg-isx-signal px-1 py-0.5 font-mono text-[9px] font-bold text-isx-on-signal">
                            ACT
                          </span>
                        )}
                        <code className="isx-num text-xs font-bold text-isx-text">
                          #{shortUuid(item.id)}
                        </code>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="isx-num text-[11px] text-isx-text2">
                          {String(item.total).padStart(2, '0')} ITEMS
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onRemoveRecent(item.id)
                          }}
                          className="p-0.5 text-isx-text3 hover:text-isx-interrupt focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                          title="从快捷列表移除"
                          aria-label={`移除快捷批次 ${shortUuid(item.id)}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-2.5 flex h-1 w-full gap-0.5 bg-isx-line-weak">
                      {item.recognized > 0 && (
                        <div
                          className="h-full bg-isx-nominal"
                          style={{ width: `${(item.recognized / total) * 100}%` }}
                        />
                      )}
                      {item.pending_model > 0 && (
                        <div
                          className="h-full bg-isx-caution"
                          style={{ width: `${(item.pending_model / total) * 100}%` }}
                        />
                      )}
                      {item.failed > 0 && (
                        <div
                          className="h-full bg-isx-interrupt"
                          style={{ width: `${(item.failed / total) * 100}%` }}
                        />
                      )}
                    </div>

                    <span className="isx-readout-meta mt-2">
                      {formatLocalDateTime(item.created_at)}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
          </div>
        </div>
      </section>

      {/* Interrupt Alert */}
      {error && (
        <div className="isx-alert" data-state="interrupt" role="alert">
          <span className="isx-dot" data-state="interrupt" />
          <div className="min-w-0 flex-1">
            <strong className="font-mono text-xs text-isx-interrupt uppercase">
              INTERRUPT · BATCH LOOKUP FAILED
            </strong>
            <p className="mt-0.5 text-xs text-isx-text">{error}</p>
          </div>
        </div>
      )}

      {/* Batch Detail */}
      {activeBatch ? (
        <BatchResultCard
          batch={activeBatch}
          zoneId="CHY-03 · SEC.B"
          title={`批次 #${shortUuid(activeBatch.id)} 核验详情`}
          subtitleEn="BATCH DOSSIER"
          onOpenRecord={onOpenRecord}
          onFilterByPlate={onFilterByPlate}
          onGoToArchive={onGoToArchive}
          onCopySuccess={(label) => onNotify('success', `已复制${label}`)}
        />
      ) : (
        !loading &&
        !error && (
          <div className="isx-panel flex flex-col items-center justify-center py-14 text-center">
            <FileSearch className="h-6 w-6 text-isx-text3" />
            <p className="mt-3 text-sm font-bold text-isx-text">暂无选中的批次档案</p>
            <p className="mt-1 max-w-sm text-xs text-isx-text2">
              完成一次批量导入，或在识别档案库点击任意样本的批次编号，即可在此调取整批明细。
            </p>
          </div>
        )
      )}
    </div>
  )
}
