import { useCallback, useEffect, useRef, useState } from 'react'
import type { ArchiveStats, ImportResult, OreRecord } from './types/api'
import { checkHealth, getApiBaseUrl, getArchiveStats } from './lib/api'
import {
  ISX_PRESETS,
  IsxStateMachine,
  restorePreset,
  setPreset,
  type IsxPreset,
  type StateSnapshot,
} from './lib/isx'
import {
  loadRecentBatches,
  removeRecentBatch,
  saveRecentBatch,
  type RecentBatchSummary,
} from './lib/recentBatches'
import { Header, type ActiveTab } from './components/Header'
import { ImportWorkbench } from './components/ImportWorkbench'
import { RecordsArchive } from './components/RecordsArchive'
import { BatchInspector } from './components/BatchInspector'
import { SpecimenModal } from './components/SpecimenModal'
import { ToastStack, type ToastItem } from './components/Toast'

export function App() {
  const [preset, setActivePreset] = useState<IsxPreset>(() => restorePreset())
  const [activeTab, setActiveTab] = useState<ActiveTab>('import')
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null)
  const [checkingHealth, setCheckingHealth] = useState(false)
  const [stats, setStats] = useState<ArchiveStats | null>(null)
  const [refreshNonce, setRefreshNonce] = useState(0)

  const stateMachineRef = useRef<IsxStateMachine>(new IsxStateMachine('NOMINAL'))
  const [hudState, setHudState] = useState<StateSnapshot>(() => stateMachineRef.current.snapshot())

  const [recentBatches, setRecentBatches] = useState<RecentBatchSummary[]>(() =>
    loadRecentBatches(),
  )
  const [pendingBatchId, setPendingBatchId] = useState<string | null>(null)
  const [pendingPlateFilter, setPendingPlateFilter] = useState('')

  const [modalState, setModalState] = useState<{
    record: OreRecord | null
    list: OreRecord[]
  }>({ record: null, list: [] })

  const [toasts, setToasts] = useState<ToastItem[]>([])

  const notify = useCallback(
    (tone: ToastItem['tone'], title: string, description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setToasts((prev) => [...prev.slice(-2), { id, tone, title, description }])
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id))
      }, 4200)
    },
    [],
  )

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const raiseHudState = useCallback(
    (next: 'NOMINAL' | 'CAUTION' | 'INTERRUPT', code: string, message: string) => {
      setHudState(stateMachineRef.current.raise(next, code, message))
    },
    [],
  )

  const acknowledgeHudState = useCallback(() => {
    setHudState(stateMachineRef.current.acknowledge('NOMINAL'))
  }, [])

  const refreshHealthAndStats = useCallback(async () => {
    setCheckingHealth(true)
    try {
      const res = await checkHealth()
      const ok = res.status === 'ok'
      setBackendOnline(ok)
      if (ok) {
        raiseHudState('NOMINAL', 'LINK_OK', '后端心跳正常')
        const archiveStats = await getArchiveStats()
        setStats(archiveStats)
      } else {
        raiseHudState('INTERRUPT', 'LINK_FAULT', '后端健康检查返回异常状态')
      }
    } catch {
      setBackendOnline(false)
      raiseHudState(
        'INTERRUPT',
        'LINK_OFFLINE',
        `未检测到后端服务 (${getApiBaseUrl() || '/'})`,
      )
    } finally {
      setCheckingHealth(false)
    }
  }, [raiseHudState])

  useEffect(() => {
    refreshHealthAndStats()
  }, [refreshHealthAndStats])

  const handleSelectPreset = useCallback((nextPreset: IsxPreset) => {
    setPreset(nextPreset)
    setActivePreset(nextPreset)
  }, [])

  const handleImportSuccess = useCallback(
    (batch: ImportResult) => {
      setRecentBatches(saveRecentBatch(batch))
      setRefreshNonce((n) => n + 1)

      const failedCount = batch.items.filter((i) => i.status === 'failed').length
      const pendingCount = batch.items.filter((i) => i.status === 'pending_model').length
      if (failedCount > 0) {
        raiseHudState(
          'INTERRUPT',
          'BATCH_FAULT',
          `批次 #${batch.id.slice(0, 8).toUpperCase()} 含 ${failedCount} 条异常记录，请核验后复位`,
        )
      } else if (pendingCount > 0) {
        raiseHudState(
          'CAUTION',
          'PENDING_MODEL',
          `批次 #${batch.id.slice(0, 8).toUpperCase()} 有 ${pendingCount} 条影像已归档待模型推理`,
        )
      }
      refreshHealthAndStats()
    },
    [raiseHudState, refreshHealthAndStats],
  )

  const handleImportError = useCallback(
    (code: string, message: string) => {
      raiseHudState('INTERRUPT', code, message)
    },
    [raiseHudState],
  )

  const handleBatchLoaded = useCallback((batch: ImportResult) => {
    setRecentBatches(saveRecentBatch(batch))
  }, [])

  const handleRemoveRecent = useCallback((id: string) => {
    setRecentBatches(removeRecentBatch(id))
  }, [])

  const handleInspectBatch = useCallback((importId: string) => {
    setPendingBatchId(importId)
    setActiveTab('batch')
  }, [])

  const handleFilterByPlate = useCallback((plate: string) => {
    setPendingPlateFilter(plate.trim().toUpperCase())
    setActiveTab('archive')
  }, [])

  const handleOpenRecord = useCallback((record: OreRecord, list: OreRecord[]) => {
    setModalState({ record, list })
  }, [])

  const handleApiBaseChanged = useCallback(() => {
    setRefreshNonce((n) => n + 1)
    refreshHealthAndStats()
    notify('info', '已切换后端接口地址', `ENDPOINT: ${getApiBaseUrl() || '/'}`)
  }, [notify, refreshHealthAndStats])

  const docsUrl = (() => {
    const base = getApiBaseUrl()
    if (!base) return '/docs'
    return `${base}/docs`
  })()

  const peakLower = hudState.peak.toLowerCase() as 'nominal' | 'caution' | 'interrupt'

  return (
    <div className="flex min-h-screen flex-col bg-isx-page text-isx-text">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        backendOnline={backendOnline}
        checkingHealth={checkingHealth}
        onRefreshHealth={() => {
          refreshHealthAndStats()
          notify('info', '正在探测后端心跳 (GET /health)')
        }}
        totalRecords={stats?.total ?? null}
        recentBatchCount={recentBatches.length}
        onApiBaseChanged={handleApiBaseChanged}
      />

      {/* Latched State Channel (只升不降：NOMINAL 时静默，CAUTION/INTERRUPT 需显式 ACK 复位) */}
      {hudState.peak !== 'NOMINAL' && hudState.lastEvent && (
        <div className="border-b border-isx-line-weak bg-isx-panel">
          <div className="mx-auto max-w-[1440px] px-4 py-2 sm:px-6">
            <div
              className="isx-alert"
              data-state={peakLower}
              role={hudState.peak === 'INTERRUPT' ? 'alert' : 'status'}
            >
              <span className="isx-dot" data-state={peakLower} aria-hidden="true" />
              <span
                className={`font-mono text-[11px] font-bold tracking-[0.14em] uppercase ${
                  hudState.peak === 'INTERRUPT' ? 'text-isx-interrupt' : 'text-isx-caution'
                }`}
              >
                {hudState.peak} · {hudState.lastEvent.code}
              </span>
              <span className="text-xs text-isx-text">{hudState.lastEvent.message}</span>
              <span className="isx-readout-meta ml-auto hidden sm:inline">
                LATCHED {hudState.lastEvent.at}
              </span>
              {backendOnline === false && (
                <button
                  type="button"
                  onClick={refreshHealthAndStats}
                  className="isx-btn isx-btn--sm"
                >
                  重连 PING
                </button>
              )}
              <button
                type="button"
                onClick={acknowledgeHudState}
                className="isx-btn isx-btn--primary isx-btn--sm"
                title="人工确认并复位锁定状态至 NOMINAL"
              >
                确认复位 ACK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
        {activeTab === 'import' && (
          <ImportWorkbench
            onImportSuccess={handleImportSuccess}
            onImportError={handleImportError}
            onOpenRecord={handleOpenRecord}
            onFilterByPlate={handleFilterByPlate}
            onGoToArchive={() => setActiveTab('archive')}
            onNotify={notify}
          />
        )}

        {activeTab === 'archive' && (
          <RecordsArchive
            stats={stats}
            refreshNonce={refreshNonce}
            initialPlateFilter={pendingPlateFilter}
            onClearInitialPlate={() => setPendingPlateFilter('')}
            onOpenRecord={handleOpenRecord}
            onInspectBatch={handleInspectBatch}
            onGoToImport={() => setActiveTab('import')}
            onStatsRefresh={refreshHealthAndStats}
            onNotify={notify}
          />
        )}

        {activeTab === 'batch' && (
          <BatchInspector
            initialBatchId={pendingBatchId}
            onConsumedInitialBatch={() => setPendingBatchId(null)}
            recentBatches={recentBatches}
            onBatchLoaded={handleBatchLoaded}
            onRemoveRecent={handleRemoveRecent}
            onOpenRecord={handleOpenRecord}
            onFilterByPlate={handleFilterByPlate}
            onGoToArchive={() => setActiveTab('archive')}
            onNotify={notify}
          />
        )}
      </main>

      {/* Industrial Footer: 4-Preset Switcher + Live StateMachine Telemetry */}
      <footer className="isx-foot">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="isx-micro mr-1">PRESET</span>
            {ISX_PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={preset === item.id}
                onClick={() => handleSelectPreset(item.id)}
                className="isx-btn isx-btn--sm"
                title={item.zh}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <span className="isx-micro">
              STATE <b className="isx-num text-isx-text">{hudState.current}</b> · PEAK{' '}
              <b className="isx-num text-isx-text">{hudState.peak}</b>
            </span>
            <a
              href={docsUrl}
              target="_blank"
              rel="noreferrer"
              className="isx-micro text-isx-text underline decoration-isx-line underline-offset-4 hover:text-isx-signal"
            >
              OPENAPI
            </a>
            <span className="isx-micro">CHY-01 // v0.1.0</span>
          </div>
        </div>
      </footer>

      {/* Optical Assay Modal */}
      <SpecimenModal
        record={modalState.record}
        records={modalState.list}
        onSelectRecord={(next) => setModalState((prev) => ({ ...prev, record: next }))}
        onClose={() => setModalState({ record: null, list: [] })}
        onInspectBatch={handleInspectBatch}
        onFilterByPlate={handleFilterByPlate}
        onCopySuccess={(label) => notify('success', `已复制${label}`)}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}

export default App
