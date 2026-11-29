export type IsxPreset = 'standard' | 'daylight' | 'cold-store' | 'site' | 'night-shift'
export type IsxState = 'NOMINAL' | 'CAUTION' | 'INTERRUPT'

export const ISX_PRESETS: ReadonlyArray<{ id: IsxPreset; label: string; zh: string }> = [
  { id: 'standard', label: 'STANDARD', zh: '标准暗墨' },
  { id: 'daylight', label: 'DAYLIGHT', zh: '黄白日间' },
  { id: 'cold-store', label: 'COLD-STORE', zh: '冷白档案' },
  { id: 'site', label: 'SITE', zh: '现场工位' },
  { id: 'night-shift', label: 'NIGHT-SHIFT', zh: '夜间值守' },
]

const STORAGE_PRESET_KEY = 'isx-preset'
const SEQ: Record<IsxState, number> = { NOMINAL: 0, CAUTION: 1, INTERRUPT: 2 }

export const ISX_CUT = { chip: 4, card: 8, panel: 14 } as const

export function cutOf(level: keyof typeof ISX_CUT): number {
  return ISX_CUT[level]
}

export function getPreset(): IsxPreset {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-isx-preset') as IsxPreset | null
    if (attr && ISX_PRESETS.some((p) => p.id === attr)) return attr
  }
  return 'standard'
}

export function setPreset(preset: IsxPreset): void {
  if (!ISX_PRESETS.some((p) => p.id === preset)) return
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-isx-preset', preset)
  }
  try {
    localStorage.setItem(STORAGE_PRESET_KEY, preset)
  } catch {
    // ignore storage errors
  }
}

export function restorePreset(): IsxPreset {
  try {
    const saved = localStorage.getItem(STORAGE_PRESET_KEY) as IsxPreset | null
    if (saved && ISX_PRESETS.some((p) => p.id === saved)) {
      setPreset(saved)
      return saved
    }
  } catch {
    // ignore storage errors
  }
  setPreset('standard')
  return 'standard'
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function stamp(mode: 'iso' | 'time' | 'datetime' = 'datetime', date: Date = new Date()): string {
  const Y = date.getFullYear()
  const M = pad2(date.getMonth() + 1)
  const D = pad2(date.getDate())
  const h = pad2(date.getHours())
  const m = pad2(date.getMinutes())
  const s = pad2(date.getSeconds())

  if (mode === 'time') return `${h}:${m}:${s}`
  if (mode === 'iso') {
    const off = -date.getTimezoneOffset()
    const sign = off >= 0 ? '+' : '-'
    const oh = pad2(Math.floor(Math.abs(off) / 60))
    const om = pad2(Math.abs(off) % 60)
    return `${Y}-${M}-${D}T${h}:${m}:${s}${sign}${oh}:${om}`
  }
  return `${Y}-${M}-${D} ${h}:${m}:${s}`
}

export interface LatchEvent {
  state: IsxState
  code: string
  message: string
  at: string
}

export interface StateSnapshot {
  current: IsxState
  peak: IsxState
  lastEvent: LatchEvent | null
}

/**
 * Industrial latching state machine (只升不降):
 * - raise() escalates peak immediately; lower inputs update current but NEVER lower peak.
 * - acknowledge() is the sole explicit human reset path to lower peak.
 */
export class IsxStateMachine {
  current: IsxState
  peak: IsxState
  lastEvent: LatchEvent | null = null

  constructor(initial: IsxState = 'NOMINAL') {
    this.current = initial
    this.peak = initial
  }

  raise(next: IsxState, code: string, message: string, at: string = stamp('time')): StateSnapshot {
    this.current = next
    if (SEQ[next] > SEQ[this.peak]) {
      this.peak = next
      this.lastEvent = { state: next, code, message, at }
    } else if (SEQ[next] === SEQ[this.peak] && next !== 'NOMINAL') {
      this.lastEvent = { state: next, code, message, at }
    }
    return this.snapshot()
  }

  acknowledge(target: IsxState = 'NOMINAL'): StateSnapshot {
    this.peak = target
    this.current = target
    if (target === 'NOMINAL') {
      this.lastEvent = null
    }
    return this.snapshot()
  }

  snapshot(): StateSnapshot {
    return {
      current: this.current,
      peak: this.peak,
      lastEvent: this.lastEvent,
    }
  }
}
