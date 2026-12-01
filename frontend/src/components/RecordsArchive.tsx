import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileImage,
  LayoutGrid,
  List,
  Maximize2,
  RefreshCw,
  RotateCcw,
  Search,
  UploadCloud,
} from 'lucide-react'
import type { ArchiveStats, OreRecord, RecordPage, RecordStatus } from '../types/api'
import { ApiError, listRecords, resolveImageUrl } from '../lib/api'
import { buildRecordsExportCsv, triggerCsvDownload } from '../lib/csv'
import {
  ERROR_CODE_META,
  datetimeLocalToIsoWithOffset,
  formatLocalDateTime,
  shortUuid,
  toDatetimeLocalValue,
} from '../lib/format'
import { ErrorCodeTag, MineralPredictionChip, PlateBadge, StatusBadge } from './StatusBadge'
import { RollingNum } from './RollingNum'
import { LinearLoader } from './LinearLoader'

interface RecordsArchiveProps {
  stats: ArchiveStats | null
  refreshNonce: number
  initialPlateFilter: string
  onClearInitialPlate: () => void
  onOpenRecord: (record: OreRecord, list: OreRecord[]) => void
  onInspectBatch: (importId: string) => void
  onGoToImport: () => void
  onStatsRefresh: () => void
  onNotify: (tone: 'success' | 'error' | 'info', title: string, description?: string) => void
}

type ViewMode = 'gallery' | 'table'

export function RecordsArchive({
  stats,
  refreshNonce,
  initialPlateFilter,
  onClearInitialPlate,
  onOpenRecord,
  onInspectBatch,
  onGoToImport,
  onStatsRefresh,
  onNotify,
}: RecordsArchiveProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('gallery')
  const [plateInput, setPlateInput] = useState(initialPlateFilter)
  const [appliedPlate, setAppliedPlate] = useState(initialPlateFilter)
  const [statusFilter, setStatusFilter] = useState<RecordStatus | ''>('')
  const [fromLocal, setFromLocal] = useState('')
  const [toLocal, setToLocal] = useState('')
  const [limit, setLimit] = useState(12)
  const [offset, setOffset] = useState(0)

  const [page, setPage] = useState<RecordPage | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)

  useEffect(() => {
    if (initialPlateFilter) {
      setPlateInput(initialPlateFilter)
      setAppliedPlate(initialPlateFilter)
      setOffset(0)
      onClearInitialPlate()
    }
  }, [initialPlateFilter, onClearInitialPlate])

  const fetchRecords = useCallback(
    async (signal?: AbortSignal) => {
      const capturedFrom = fromLocal ? datetimeLocalToIsoWithOffset(fromLocal) : undefined
      const capturedTo = toLocal ? datetimeLocalToIsoWithOffset(toLocal) : undefined

      if (capturedFrom && capturedTo && Date.parse(capturedFrom) > Date.parse(capturedTo)) {
        setValidationError('起始采集时间不能晚于截止采集时间')
        return
      }
      setValidationError(null)
      setLoading(true)
      setError(null)

      try {
        const result = await listRecords(
          {
            plate_number: appliedPlate.trim().toUpperCase() || undefined,
            captured_from: capturedFrom || undefined,
            captured_to: capturedTo || undefined,
            status: statusFilter || undefined,
            limit,
            offset,
          },
          signal,
        )
        setPage(result)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        const message =
          err instanceof ApiError
            ? err.detail
            : err instanceof Error
              ? err.message
              : '查询历史记录失败'
        setError(message)
      } finally {
        setLoading(false)
      }
    },
    [appliedPlate, fromLocal, toLocal, statusFilter, limit, offset],
  )

  useEffect(() => {
    const controller = new AbortController()
    fetchRecords(controller.signal)
    return () => controller.abort()
  }, [fetchRecords, refreshNonce])

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    setAppliedPlate(plateInput.trim().toUpperCase())
    setOffset(0)
  }

  const applyTimePreset = (daysBack: number) => {
    const now = new Date()
    const start = new Date(now)
    if (daysBack === 0) {
      start.setHours(0, 0, 0, 0)
    } else {
      start.setDate(start.getDate() - daysBack)
    }
    setFromLocal(toDatetimeLocalValue(start))
    setToLocal(toDatetimeLocalValue(now))
    setOffset(0)
  }

  const resetFilters = () => {
    setPlateInput('')
    setAppliedPlate('')
    setStatusFilter('')
    setFromLocal('')
    setToLocal('')
    setValidationError(null)
    setOffset(0)
  }

  const selectStatusCard = (status: RecordStatus | '') => {
    setStatusFilter(status)
    setOffset(0)
  }

  const handleFilterByPlate = (plate: string) => {
    setPlateInput(plate)
    setAppliedPlate(plate)
    setOffset(0)
  }

  const handleExportCurrentPage = () => {
    if (!page || page.items.length === 0) return
    const csv = buildRecordsExportCsv(page.items)
    triggerCsvDownload(`chuyan-records-page-${Math.floor(offset / limit) + 1}.csv`, csv)
    onNotify('success', '已导出当前页档案 CSV', `包含 ${page.items.length} 条记录`)
  }

  const hasActiveFilters = Boolean(appliedPlate || statusFilter || fromLocal || toLocal)
  const total = page?.total ?? 0
  const currentPage = Math.floor(offset / limit) + 1
  const totalPages = Math.max(1, Math.ceil(total / limit))
  const startItem = total === 0 ? 0 : offset + 1
  const endItem = Math.min(total, offset + (page?.items.length ?? 0))
  const totalAll = Math.max(1, stats?.total ?? 0)

  const kpiCards: Array<{
    key: RecordStatus | ''
    code: string
    label: string
    zh: string
    count: number | null
    ratio: number
    gaugeState: 'nominal' | 'caution' | 'interrupt'
    meta: string
  }> = [
    {
      key: '',
      code: 'TOTAL',
      label: 'TOTAL ARCHIVE',
      zh: '档案总样本',
      count: stats?.total ?? null,
      ratio: stats && stats.total > 0 ? 1 : 0,
      gaugeState: 'nominal',
      meta: 'SQLITE WAL PERSISTED',
    },
    {
      key: 'recognized',
      code: 'NOMINAL',
      label: 'RECOGNIZED',
      zh: '已识别矿种',
      count: stats?.recognized ?? null,
      ratio: stats ? stats.recognized / totalAll : 0,
      gaugeState: 'nominal',
      meta: stats && stats.total > 0 ? `${((stats.recognized / stats.total) * 100).toFixed(1)}% OF TOTAL` : '0.0% OF TOTAL',
    },
    {
      key: 'pending_model',
      code: 'CAUTION',
      label: 'PENDING MODEL',
      zh: '待模型识别',
      count: stats?.pending_model ?? null,
      ratio: stats ? stats.pending_model / totalAll : 0,
      gaugeState: (stats?.pending_model ?? 0) > 0 ? 'caution' : 'nominal',
      meta: stats && stats.total > 0 ? `${((stats.pending_model / stats.total) * 100).toFixed(1)}% QUEUED` : '0.0% QUEUED',
    },
    {
      key: 'failed',
      code: 'INTERRUPT',
      label: 'FAILED ITEMS',
      zh: '导入异常记录',
      count: stats?.failed ?? null,
      ratio: stats ? stats.failed / totalAll : 0,
      gaugeState: (stats?.failed ?? 0) > 0 ? 'interrupt' : 'nominal',
      meta: stats && stats.total > 0 ? `${((stats.failed / stats.total) * 100).toFixed(1)}% FAULT RATE` : '0.0% FAULT RATE',
    },
  ]

  return (
    <div className="isx-enter space-y-6">
      {/* CHY-02 · SEC.A: Archive Telemetry Readouts */}
      <section>
        <div className="isx-datum-line mb-4" />
        <div className="isx-zone-head">
          <span className="isx-zone-id">CHY-02 · SEC.A</span>
          <h1 className="isx-zone-title">
            识别档案库概览 <span>ARCHIVE TELEMETRY</span>
          </h1>
          <span className="isx-zone-count">
            {stats ? `${String(stats.total).padStart(4, '0')} RECORDS` : 'SYNCING'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {kpiCards.map((kpi) => {
            const selected = statusFilter === kpi.key
            return (
              <button
                key={kpi.code}
                type="button"
                onClick={() => selectStatusCard(kpi.key)}
                className={`isx-card isx-card--interactive text-left ${
                  selected ? 'isx-card--active' : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="isx-label min-w-0">{kpi.label}</span>
                  {selected && (
                    <span className="shrink-0 bg-isx-signal px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-[0.12em] text-isx-on-signal uppercase">
                      ACTIVE
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs font-bold text-isx-text2">{kpi.zh}</p>
                <div className="isx-readout-value mt-2">
                  {kpi.count !== null ? (
                    <RollingNum value={kpi.count} padStart={2} />
                  ) : (
                    <span className="isx-num">--</span>
                  )}
                  <span className="isx-unit">SAMPLES</span>
                </div>
                <div
                  className="isx-gauge mt-3"
                  data-state={kpi.gaugeState}
                  style={{ '--v': kpi.ratio } as CSSProperties}
                >
                  <div className="isx-gauge-track">
                    <div className="isx-gauge-fill" />
                  </div>
                </div>
                <span className="isx-readout-meta mt-2 block">{kpi.meta}</span>
              </button>
            )
          })}
        </div>
      </section>

      {/* CHY-02 · SEC.B: Query Console */}
      <section className="isx-card">
        <div className="isx-zone-head">
          <span className="isx-zone-id">CHY-02 · SEC.B</span>
          <h2 className="isx-zone-title">
            条件检索控制台 <span>QUERY CONSOLE</span>
          </h2>
          <span className="isx-zone-count">
            {hasActiveFilters ? 'FILTER ACTIVE' : 'ALL RECORDS'}
          </span>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-12"
        >
          <div className="min-w-0 xl:col-span-3">
            <label className="isx-label">PLATE EXACT / 车牌精确检索</label>
            <input
              type="text"
              value={plateInput}
              onChange={(e) => setPlateInput(e.target.value.toUpperCase())}
              placeholder="输入完整车牌如 京A12345"
              className="isx-input isx-input--mono mt-1.5"
            />
          </div>

          <div className="min-w-0 xl:col-span-3">
            <label className="isx-label">CAPTURED FROM / 起始时间</label>
            <input
              type="datetime-local"
              step="1"
              value={fromLocal}
              onChange={(e) => {
                setFromLocal(e.target.value)
                setOffset(0)
              }}
              className="isx-input isx-input--mono mt-1.5"
            />
          </div>

          <div className="min-w-0 xl:col-span-3">
            <label className="isx-label">CAPTURED TO / 截止时间</label>
            <input
              type="datetime-local"
              step="1"
              value={toLocal}
              onChange={(e) => {
                setToLocal(e.target.value)
                setOffset(0)
              }}
              className="isx-input isx-input--mono mt-1.5"
            />
          </div>

          <div className="flex min-w-0 items-end gap-2 sm:col-span-2 xl:col-span-3">
            <button type="submit" className="isx-btn isx-btn--primary min-w-0 flex-1">
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">检索 QUERY</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onStatsRefresh()
                fetchRecords()
              }}
              className="isx-btn shrink-0"
              title="刷新档案数据"
              aria-label="刷新档案数据"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="isx-btn shrink-0"
                title="重置全部筛选条件"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重置</span>
              </button>
            )}
          </div>
        </form>

        {/* Secondary Toolbar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-isx-line-weak pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="isx-micro mr-1">WINDOW</span>
            {[
              { label: '今天 TODAY', days: 0 },
              { label: '近7天 7D', days: 7 },
              { label: '近30天 30D', days: 30 },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyTimePreset(preset.days)}
                className="isx-btn isx-btn--sm"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="每页显示数量"
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value))
                setOffset(0)
              }}
              className="isx-input isx-input--mono isx-input--auto"
            >
              <option value={12}>12 / PAGE</option>
              <option value={24}>24 / PAGE</option>
              <option value={50}>50 / PAGE</option>
              <option value={100}>100 / PAGE</option>
            </select>

            <button
              type="button"
              disabled={!page || page.items.length === 0}
              onClick={handleExportCurrentPage}
              className="isx-btn isx-btn--sm"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出本页 CSV</span>
            </button>

            <div className="inline-flex gap-1">
              <button
                type="button"
                aria-pressed={viewMode === 'gallery'}
                onClick={() => setViewMode('gallery')}
                className="isx-btn isx-btn--sm"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>画廊</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'table'}
                onClick={() => setViewMode('table')}
                className="isx-btn isx-btn--sm"
              >
                <List className="h-3.5 w-3.5" />
                <span>表格</span>
              </button>
            </div>
          </div>
        </div>

        {validationError && (
          <div className="isx-alert mt-3" data-state="interrupt" role="alert">
            <span className="isx-dot" data-state="interrupt" />
            <span className="text-xs font-bold text-isx-interrupt">{validationError}</span>
          </div>
        )}
      </section>

      {/* Error Alert */}
      {error && (
        <div className="isx-alert" data-state="interrupt" role="alert">
          <span className="isx-dot" data-state="interrupt" />
          <div className="min-w-0 flex-1">
            <strong className="font-mono text-xs text-isx-interrupt uppercase">
              INTERRUPT · ARCHIVE QUERY FAILED
            </strong>
            <p className="mt-0.5 text-xs text-isx-text">{error}</p>
          </div>
        </div>
      )}

      {/* CHY-02 · SEC.C: Specimen Matrix */}
      <section>
        <div className="isx-zone-head">
          <span className="isx-zone-id">CHY-02 · SEC.C</span>
          <h2 className="isx-zone-title">
            矿样检索阵列 <span>SPECIMEN MATRIX</span>
          </h2>
          <span className="isx-zone-count">
            {total > 0
              ? `SHOWING ${String(startItem).padStart(2, '0')}–${String(endItem).padStart(2, '0')} / ${String(total).padStart(2, '0')}`
              : '00 MATCHES'}
          </span>
        </div>

        <LinearLoader active={loading} label="QUERYING ARCHIVE // 检索中" />

        {/* Empty State */}
        {!loading && !error && page && page.items.length === 0 && (
          <div className="isx-panel flex flex-col items-center justify-center py-14 text-center">
            <span className="isx-micro">EMPTY ARCHIVE // 0 RECORDS</span>
            <h3 className="mt-2 text-base font-bold text-isx-text">
              {hasActiveFilters ? '当前筛选条件下无匹配矿样记录' : '识别档案库尚无入库矿样'}
            </h3>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-isx-text2">
              {hasActiveFilters
                ? '车牌号为精确匹配（自动转大写），请检查车牌拼写或放宽时间与状态条件。'
                : '前往批量导入台投递矿石影像或上传 manifest.csv，即可自动标准化归档。'}
            </p>
            <div className="mt-5">
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="isx-btn isx-btn--primary"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>重置筛选 RESET</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onGoToImport}
                  className="isx-btn isx-btn--primary"
                >
                  <UploadCloud className="h-4 w-4" />
                  <span>前往批量导入台</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Gallery Grid View */}
        {page && page.items.length > 0 && viewMode === 'gallery' && (
          <div
            className={`grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 ${
              loading ? 'opacity-60' : 'opacity-100'
            }`}
          >
            {page.items.map((record) => {
              const imgSrc = resolveImageUrl(record.image_url)
              return (
                <article
                  key={record.id}
                  onClick={() => onOpenRecord(record, page.items)}
                  className="isx-card isx-card--flush isx-card--interactive group flex cursor-pointer flex-col"
                >
                  <div className="isx-flush-clip flex flex-1 flex-col">
                    <div className="relative aspect-[4/3] w-full overflow-hidden border-b border-isx-line-weak bg-[#07090A]">
                      {imgSrc ? (
                        <>
                          <img
                            src={imgSrc}
                            alt={record.filename}
                            loading="lazy"
                            className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.03]"
                          />
                          <span className="pointer-events-none absolute right-2 bottom-2 inline-flex items-center gap-1 border border-[#66737B] bg-[#0A0C0E] px-2 py-0.5 font-mono text-[10px] tracking-[0.12em] text-[#F2F4F3] uppercase opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                            <Maximize2 className="h-3 w-3" />
                            ASSAY
                          </span>
                        </>
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center px-4 text-center">
                          <FileImage className="h-6 w-6 text-isx-text3" />
                          <span className="mt-2 font-mono text-[11px] font-bold text-isx-text2">
                            {record.error_code
                              ? ERROR_CODE_META[record.error_code].label
                              : 'NO IMAGE'}
                          </span>
                        </div>
                      )}

                      <div className="absolute top-2 left-2">
                        <StatusBadge status={record.status} compact />
                      </div>
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-3 p-3.5">
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <h3
                            className="min-w-0 truncate font-mono text-xs font-bold text-isx-text"
                            title={record.filename}
                          >
                            {record.filename}
                          </h3>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onInspectBatch(record.import_id)
                            }}
                            className="isx-num shrink-0 border border-isx-line-weak bg-isx-page px-1.5 py-0.5 text-[10px] text-isx-text2 hover:border-isx-signal hover:bg-isx-signal hover:text-isx-on-signal"
                            title={`核验所属批次 ${record.import_id}`}
                          >
                            #{shortUuid(record.import_id)}
                          </button>
                        </div>

                        <div className="mt-2.5">
                          {record.prediction ? (
                            <MineralPredictionChip prediction={record.prediction} compact />
                          ) : record.status === 'pending_model' ? (
                            <div className="border-l-[3px] border-isx-caution bg-isx-page px-2.5 py-1.5 text-[11px] text-isx-text2">
                              已标准化归档 · 等待模型推理
                            </div>
                          ) : record.error_code ? (
                            <ErrorCodeTag errorCode={record.error_code} />
                          ) : null}
                        </div>
                      </div>

                      <div className="space-y-2 border-t border-isx-line-weak pt-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <PlateBadge
                            plate={record.plate_number}
                            size="xs"
                            onClick={
                              record.plate_number
                                ? () => handleFilterByPlate(record.plate_number!)
                                : undefined
                            }
                          />
                          <span
                            className="min-w-0 truncate text-xs text-isx-text2"
                            title={record.declarant ?? undefined}
                          >
                            {record.declarant ?? '—'}
                          </span>
                        </div>
                        <div className="isx-readout-meta">
                          {formatLocalDateTime(record.captured_at)}
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}

        {/* Precision Two-Tier Grouped Table View (50-data.md §2) */}
        {page && page.items.length > 0 && viewMode === 'table' && (
          <div className={`isx-card isx-card--flush ${loading ? 'opacity-60' : 'opacity-100'}`}>
            <div className="isx-flush-clip overflow-x-auto">
              <table className="isx-table min-w-[920px]">
                <thead>
                  <tr className="isx-group-row">
                    <th colSpan={3}>01 // SPECIMEN IDENTITY</th>
                    <th colSpan={3} className="isx-group-sep">
                      02 // ASSAY TELEMETRY
                    </th>
                    <th colSpan={2} className="isx-group-sep">
                      03 // AUDIT TRAIL
                    </th>
                  </tr>
                  <tr>
                    <th>矿样影像 SPECIMEN</th>
                    <th>车牌号 PLATE</th>
                    <th>申报人 DECLARANT</th>
                    <th className="num isx-group-sep">采集时间 CAPTURED_AT</th>
                    <th>状态 STATE</th>
                    <th>识别结论 ASSAY / ERROR</th>
                    <th className="isx-group-sep">所属批次 BATCH</th>
                    <th className="num">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {page.items.map((record) => {
                    const imgSrc = resolveImageUrl(record.image_url)
                    return (
                      <tr
                        key={record.id}
                        onClick={() => onOpenRecord(record, page.items)}
                        className="cursor-pointer"
                      >
                        <td>
                          <div className="flex items-center gap-3">
                            <div className="h-9 w-12 shrink-0 overflow-hidden border border-isx-line-weak bg-[#07090A]">
                              {imgSrc ? (
                                <img
                                  src={imgSrc}
                                  alt={record.filename}
                                  loading="lazy"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-isx-text3">
                                  <FileImage className="h-3.5 w-3.5" />
                                </div>
                              )}
                            </div>
                            <span
                              className="max-w-[180px] truncate font-mono text-xs font-bold text-isx-text"
                              title={record.filename}
                            >
                              {record.filename}
                            </span>
                          </div>
                        </td>
                        <td>
                          <PlateBadge
                            plate={record.plate_number}
                            size="xs"
                            onClick={
                              record.plate_number
                                ? () => handleFilterByPlate(record.plate_number!)
                                : undefined
                            }
                          />
                        </td>
                        <td className="text-isx-text2">
                          <span
                            className="block max-w-[160px] truncate"
                            title={record.declarant ?? undefined}
                          >
                            {record.declarant ?? '—'}
                          </span>
                        </td>
                        <td className="num isx-group-sep text-xs text-isx-text2">
                          {formatLocalDateTime(record.captured_at)}
                        </td>
                        <td>
                          <StatusBadge status={record.status} compact />
                        </td>
                        <td className="min-w-[180px]">
                          {record.prediction ? (
                            <MineralPredictionChip prediction={record.prediction} compact />
                          ) : record.error_code ? (
                            <ErrorCodeTag errorCode={record.error_code} />
                          ) : (
                            <span className="isx-micro text-isx-caution">PENDING_MODEL</span>
                          )}
                        </td>
                        <td className="isx-group-sep">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onInspectBatch(record.import_id)
                            }}
                            className="isx-btn isx-btn--sm"
                          >
                            #{shortUuid(record.import_id)}
                          </button>
                        </td>
                        <td className="num">
                          <span className="isx-micro text-isx-text">检视 &gt;</span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Pagination Bar */}
        {page && total > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border border-isx-line bg-isx-panel px-4 py-2.5">
            <span className="isx-readout-meta">
              RANGE <strong className="text-isx-text">{startItem}–{endItem}</strong> / TOTAL{' '}
              <strong className="text-isx-text">{total}</strong> RECORDS
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={offset === 0 || loading}
                onClick={() => setOffset(Math.max(0, offset - limit))}
                className="isx-btn isx-btn--sm"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>上一页 PREV</span>
              </button>
              <span className="isx-num px-2 text-xs text-isx-text2">
                {String(currentPage).padStart(2, '0')} / {String(totalPages).padStart(2, '0')}
              </span>
              <button
                type="button"
                disabled={offset + limit >= total || loading}
                onClick={() => setOffset(offset + limit)}
                className="isx-btn isx-btn--sm"
              >
                <span>下一页 NEXT</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
