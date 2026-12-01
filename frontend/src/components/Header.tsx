import { useEffect, useRef, useState } from 'react'
import { Activity, Moon, RefreshCw, Settings2, Sun, Terminal, X } from 'lucide-react'
import { BrandMark } from './BrandMark'
import { getApiBaseUrl, getDefaultApiBaseUrl, setApiBaseUrl } from '../lib/api'
import { getLocalTimezoneOffset } from '../lib/format'
import { stamp, type IsxPreset } from '../lib/isx'

export type ActiveTab = 'import' | 'archive' | 'batch'

interface HeaderProps {
  preset: IsxPreset
  onToggleDaylight: () => void
  activeTab: ActiveTab
  onSelectTab: (tab: ActiveTab) => void
  backendOnline: boolean | null
  checkingHealth: boolean
  onRefreshHealth: () => void
  totalRecords: number | null
  recentBatchCount: number
  unackedAlarmCount: number
  onOpenTelemetryLog: () => void
  onTriggerCalibrate: () => void
  onApiBaseChanged: () => void
}

export function Header({
  preset,
  onToggleDaylight,
  activeTab,
  onSelectTab,
  backendOnline,
  checkingHealth,
  onRefreshHealth,
  totalRecords,
  recentBatchCount,
  unackedAlarmCount,
  onOpenTelemetryLog,
  onTriggerCalibrate,
  onApiBaseChanged,
}: HeaderProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [draftUrl, setDraftUrl] = useState(getApiBaseUrl())
  const [clockText, setClockText] = useState(() => stamp('time'))
  const popoverRef = useRef<HTMLDivElement>(null)
  const tzOffset = getLocalTimezoneOffset()

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockText(stamp('time'))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!settingsOpen) return
    setDraftUrl(getApiBaseUrl())
    const onOutside = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setSettingsOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSettingsOpen(false)
      }
    }
    document.addEventListener('mousedown', onOutside)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [settingsOpen])

  const navItems: Array<{
    id: ActiveTab
    zh: string
    en: string
    badge?: string | null
  }> = [
    { id: 'import', zh: '批量导入', en: 'INGEST' },
    {
      id: 'archive',
      zh: '识别档案',
      en: 'ARCHIVE',
      badge: totalRecords !== null ? String(totalRecords).padStart(2, '0') : null,
    },
    {
      id: 'batch',
      zh: '批次核验',
      en: 'AUDIT',
      badge: recentBatchCount > 0 ? String(recentBatchCount).padStart(2, '0') : null,
    },
  ]

  const applyBaseUrl = (value: string | null) => {
    setApiBaseUrl(value)
    setDraftUrl(getApiBaseUrl())
    setSettingsOpen(false)
    onApiBaseChanged()
  }

  const linkState =
    backendOnline === false ? 'interrupt' : backendOnline === null ? 'caution' : 'nominal'

  return (
    <header className="isx-top">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Left: Brand & Link Telemetry */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onSelectTab('import')}
            className="flex items-center gap-3 text-left"
          >
            <BrandMark className="h-8 w-8 shrink-0" />
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-bold tracking-normal text-isx-text">
                  雏雁矿种识别
                </span>
                <span className="isx-micro hidden sm:inline">CHY-01 // RHINE-ENDFIELD</span>
              </div>
              <div className="hidden items-center gap-2 pt-0.5 sm:flex">
                <span className="isx-dot" data-state={linkState} aria-hidden="true" />
                <span className="isx-micro">
                  {backendOnline === true
                    ? 'LINK NOMINAL'
                    : backendOnline === false
                      ? 'LINK INTERRUPT'
                      : 'LINK PROBING'}
                </span>
              </div>
            </div>
          </button>
        </div>

        {/* Center: Flat 0px Industrial Tabs (Only active tab uses signal fill) */}
        <nav
          role="tablist"
          aria-label="主视图"
          className="order-3 flex w-full items-center gap-1 md:order-2 md:w-auto"
        >
          {navItems.map((item) => {
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectTab(item.id)}
                className="isx-tab flex-1 md:flex-initial"
              >
                <span>{item.zh}</span>
                <span className="hidden text-[10px] opacity-80 sm:inline">/ {item.en}</span>
                {item.badge !== null && item.badge !== undefined && (
                  <span className="isx-num text-[10px] opacity-90">[{item.badge}]</span>
                )}
              </button>
            )
          })}
        </nav>

        {/* Right: Clock + Alarm Feed + Calibrate + Health + Endpoint */}
        <div className="relative order-2 flex items-center gap-1.5 md:order-3" ref={popoverRef}>
          <span className="isx-num hidden border border-isx-line-weak bg-isx-panel px-2.5 py-1.5 text-[11px] text-isx-text2 xl:inline-block">
            {clockText} UTC{tzOffset.replace(':00', '')}
          </span>

          {/* Instant Yellow-White Daylight / Dark Mode Toggle */}
          <button
            type="button"
            onClick={onToggleDaylight}
            aria-pressed={preset === 'daylight'}
            className="isx-btn isx-btn--sm"
            title={preset === 'daylight' ? '切换至暗墨标准主题 (STANDARD)' : '切换至黄白日间主题 (DAYLIGHT)'}
          >
            {preset === 'daylight' ? (
              <>
                <Sun className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">日间</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">暗色</span>
              </>
            )}
          </button>

          {/* Alarm & Telemetry Log Trigger (50-data.md §5: signal-filled square unread count) */}
          <button
            type="button"
            onClick={onOpenTelemetryLog}
            className="isx-btn isx-btn--sm"
            title="打开系统遥测与告警流"
          >
            <Terminal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">LOG</span>
            {unackedAlarmCount > 0 && (
              <span className="isx-num bg-isx-signal px-1.5 py-0.5 text-[10px] font-bold text-isx-on-signal">
                {String(unackedAlarmCount).padStart(2, '0')}
              </span>
            )}
          </button>

          {/* Rhine-Lab Calibration Trigger */}
          <button
            type="button"
            onClick={onTriggerCalibrate}
            className="isx-btn isx-btn--sm hidden sm:inline-flex"
            title="执行终端基准自检校准"
          >
            <Activity className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">CAL</span>
          </button>

          {/* Backend Health Ping (no spinning icon) */}
          <button
            type="button"
            onClick={onRefreshHealth}
            className="isx-btn isx-btn--sm"
            title="检测后端服务状态 (GET /health)"
          >
            <span className="isx-dot" data-state={linkState} aria-hidden="true" />
            <span className="hidden sm:inline">
              {backendOnline === true
                ? '后端在线'
                : backendOnline === false
                  ? '连接中断'
                  : '检测中'}
            </span>
            <RefreshCw className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen((prev) => !prev)}
            aria-pressed={settingsOpen}
            className="isx-btn isx-btn--sm"
            title="配置后端 API 接口地址"
            aria-label="配置后端 API 接口地址"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </button>

          {settingsOpen && (
            <div className="isx-enter isx-card absolute top-full right-0 z-40 mt-2 w-[min(22rem,calc(100vw-2rem))]">
              <div className="flex items-center justify-between border-b border-isx-line pb-2">
                <div>
                  <span className="isx-micro">SYS-CFG // ENDPOINT</span>
                  <h3 className="text-[13px] font-bold text-isx-text">后端接口地址配置</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="p-1 text-isx-text2 hover:bg-isx-raised hover:text-isx-text"
                  aria-label="关闭设置"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <p className="mt-3 text-xs leading-relaxed text-isx-text2">
                开发模式默认经 Vite 代理 <code className="isx-num text-isx-text">/api</code> 转发至{' '}
                <code className="isx-num text-isx-text">127.0.0.1:8000</code>。直连跨域服务时需在后端配置{' '}
                <code className="isx-num text-isx-text">CHUYAN_CORS_ORIGINS</code>。
              </p>

              <div className="mt-3">
                <label className="isx-label">API BASE PATH</label>
                <input
                  type="text"
                  value={draftUrl}
                  onChange={(e) => setDraftUrl(e.target.value)}
                  placeholder="/api 或 http://127.0.0.1:8000"
                  className="isx-input isx-input--mono mt-1"
                />
              </div>

              <div className="mt-2 flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setDraftUrl('/api')}
                  className="isx-btn isx-btn--sm"
                >
                  /API 代理
                </button>
                <button
                  type="button"
                  onClick={() => setDraftUrl('http://127.0.0.1:8000')}
                  className="isx-btn isx-btn--sm"
                >
                  127.0.0.1:8000
                </button>
                <button
                  type="button"
                  onClick={() => setDraftUrl('')}
                  className="isx-btn isx-btn--sm"
                >
                  同源根路径
                </button>
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-isx-line-weak pt-3">
                <button
                  type="button"
                  onClick={() => applyBaseUrl(null)}
                  className="isx-micro hover:text-isx-text"
                >
                  RESET ({getDefaultApiBaseUrl() || '/'})
                </button>
                <button
                  type="button"
                  onClick={() => applyBaseUrl(draftUrl)}
                  className="isx-btn isx-btn--primary isx-btn--sm"
                >
                  应用重连 APPLY
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Linear Sweep Bar when probing backend health (replaces spinner) */}
      {checkingHealth && (
        <div className="isx-linear-track">
          <div className="isx-linear-bar" />
        </div>
      )}
    </header>
  )
}
