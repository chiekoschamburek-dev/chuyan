import { X } from 'lucide-react'

export interface ToastItem {
  id: string
  tone: 'success' | 'error' | 'info'
  title: string
  description?: string
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[]
  onDismiss: (id: string) => void
}) {
  if (toasts.length === 0) return null

  return (
    <div
      className="pointer-events-none fixed top-20 right-4 z-[60] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const stateAttr =
          toast.tone === 'error' ? 'interrupt' : toast.tone === 'info' ? 'caution' : 'nominal'
        const codeTag =
          toast.tone === 'error' ? 'INT' : toast.tone === 'info' ? 'SYS' : 'ACK'

        return (
          <div
            key={toast.id}
            className="isx-enter isx-alert pointer-events-auto border border-isx-line bg-isx-panel"
            data-state={stateAttr}
            role={toast.tone === 'error' ? 'alert' : 'status'}
          >
            <span className="isx-dot" data-state={stateAttr} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="isx-micro">{codeTag}</span>
                <p className="truncate text-[13px] font-bold text-isx-text">{toast.title}</p>
              </div>
              {toast.description && (
                <p className="mt-1 text-xs leading-relaxed text-isx-text2">{toast.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="p-1 text-isx-text2 transition-colors hover:bg-isx-raised hover:text-isx-text"
              aria-label="关闭通知"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
