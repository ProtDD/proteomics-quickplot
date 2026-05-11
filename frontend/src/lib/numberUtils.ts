import type { Cell } from './tableTypes'

export function toNumber(v: Cell): number | null {
  if (v == null || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'boolean') return v ? 1 : 0
  const n = Number(String(v).trim().replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

export function safeLog10(p: number): number {
  if (!(p > 0)) return 0
  return -Math.log10(p)
}
