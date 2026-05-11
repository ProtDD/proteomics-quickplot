import type { TableRow } from './tableTypes'
import { toNumber } from './numberUtils'

function normalizeLabel(v: unknown, positive: string): number | null {
  if (v == null || v === '') return null
  const s = String(v).trim()
  if (s === positive) return 1
  if (s === '1' || s.toLowerCase() === 'true' || s.toLowerCase() === 'pos' || s.toLowerCase() === 'case')
    return 1
  if (s === '0' || s.toLowerCase() === 'false' || s.toLowerCase() === 'neg' || s.toLowerCase() === 'ctrl' || s.toLowerCase() === 'control')
    return 0
  return null
}

/** 按 FPR 排序；同 FPR 保留较大 TPR，并强制 TPR 随 FPR 不减（便于梯形积分与读点）。 */
export function prepareRocForMetrics(fprIn: number[], tprIn: number[]): { fpr: number[]; tpr: number[] } {
  const n = Math.min(fprIn.length, tprIn.length)
  if (!n) return { fpr: [], tpr: [] }
  const pairs = []
  for (let i = 0; i < n; i++) pairs.push({ f: fprIn[i], t: tprIn[i] })
  pairs.sort((a, b) => a.f - b.f || a.t - b.t)
  const out: { f: number; t: number }[] = []
  for (const p of pairs) {
    const last = out[out.length - 1]
    if (last && Math.abs(last.f - p.f) < 1e-12) {
      if (p.t > last.t) last.t = p.t
    } else {
      out.push({ f: p.f, t: p.t })
    }
  }
  for (let i = 1; i < out.length; i++) {
    if (out[i].t < out[i - 1].t) out[i].t = out[i - 1].t
  }
  return { fpr: out.map((x) => x.f), tpr: out.map((x) => x.t) }
}

/** 梯形法 AUC；输入应为沿 FPR 升序的 ROC 折线。 */
export function aucTrapezoid(fpr: number[], tpr: number[]): number {
  if (fpr.length < 2) return 0.5
  let auc = 0
  for (let i = 1; i < fpr.length; i++) {
    const dx = fpr[i] - fpr[i - 1]
    auc += dx * ((tpr[i] + tpr[i - 1]) / 2)
  }
  return Math.max(0, Math.min(1, auc))
}

/** 离散点上最大化 Youden J = TPR − FPR；并列时取距 (0,1) 最近，再优先非角点。 */
export function bestYoudenPoint(fpr: number[], tpr: number[]): { fpr: number; tpr: number; j: number; idx: number } {
  let bestJ = -Infinity
  let idx = 0
  let bestDist = Infinity
  for (let i = 0; i < fpr.length; i++) {
    const j = tpr[i] - fpr[i]
    const dist = Math.hypot(fpr[i], 1 - tpr[i])
    if (j > bestJ + 1e-12) {
      bestJ = j
      idx = i
      bestDist = dist
    } else if (Math.abs(j - bestJ) <= 1e-12) {
      if (dist < bestDist - 1e-12) {
        idx = i
        bestDist = dist
      } else if (Math.abs(dist - bestDist) <= 1e-12) {
        const iIn = i > 0 && i < fpr.length - 1
        const prevIn = idx > 0 && idx < fpr.length - 1
        if (iIn && !prevIn) idx = i
      }
    }
  }
  return { fpr: fpr[idx], tpr: tpr[idx], j: bestJ, idx }
}

export interface RocFromScoresResult {
  fpr: number[]
  tpr: number[]
  auc: number
  bestFpr: number
  bestTpr: number
  youdenJ: number
  /**
   * 与 bestFpr/bestTpr 一致：预测规则为「分数 ≥ cutoff 判为阳性」（分数越高越倾向阳性）。
   * 边界（全阴/全阳）为 null。
   */
  bestCutoff: number | null
}

/** 规则：分数 ≥ thr 判为阳性。 */
function confusionAtThreshold(pts: { s: number; y: number }[], thr: number) {
  let tp = 0
  let fp = 0
  let tn = 0
  let fn = 0
  for (const p of pts) {
    const pred = p.s >= thr ? 1 : 0
    if (pred === 1 && p.y === 1) tp++
    else if (pred === 1 && p.y === 0) fp++
    else if (pred === 0 && p.y === 0) tn++
    else fn++
  }
  return { tp, fp, tn, fn }
}

function ratesFromConfusion(tp: number, fp: number, tn: number, fn: number) {
  const tpr = tp + fn > 0 ? tp / (tp + fn) : 0
  const fpr = fp + tn > 0 ? fp / (fp + tn) : 0
  return { tpr, fpr, j: tpr - fpr }
}

/**
 * 「分数 ≥ thr 判阳」下枚举阈值（相邻分数中点及两端），取 Youden J 最大；
 * cutoff 与该 (FPR,TPR) 严格一致。
 */
function optimalYoudenByThreshold(pts: { s: number; y: number }[]): {
  thr: number | null
  fpr: number
  tpr: number
  j: number
} {
  const uniq = [...new Set(pts.map((p) => p.s))].sort((a, b) => a - b)
  if (!uniq.length) return { thr: null, fpr: 0, tpr: 0, j: 0 }
  const span = uniq[uniq.length - 1] - uniq[0]
  const eps = Math.max(1e-9, span * 1e-9, Number.EPSILON * 10)

  const candidates: number[] = []
  candidates.push(uniq[uniq.length - 1] + eps)
  for (let i = 0; i < uniq.length - 1; i++) {
    candidates.push((uniq[i] + uniq[i + 1]) / 2)
  }
  candidates.push(uniq[0] - eps)

  let thr: number | null = null
  let bestJ = -Infinity
  let bestFpr = 0
  let bestTpr = 0
  let bestDist = Infinity

  for (const c of candidates) {
    const { tp, fp, tn, fn } = confusionAtThreshold(pts, c)
    const { tpr, fpr, j } = ratesFromConfusion(tp, fp, tn, fn)
    const dist = Math.hypot(fpr, 1 - tpr)
    if (j > bestJ + 1e-12) {
      bestJ = j
      thr = c
      bestFpr = fpr
      bestTpr = tpr
      bestDist = dist
    } else if (Math.abs(j - bestJ) <= 1e-12) {
      if (dist < bestDist - 1e-12) {
        thr = c
        bestFpr = fpr
        bestTpr = tpr
        bestDist = dist
      }
    }
  }

  return { thr, fpr: bestFpr, tpr: bestTpr, j: bestJ }
}

/** Computes ROC from continuous score and binary labels; higher score ⇒ more likely positive. */
export function computeRocFromScores(
  rows: TableRow[],
  scoreCol: string,
  labelCol: string,
  positiveClass: string,
): RocFromScoresResult {
  const pts: { s: number; y: number }[] = []
  for (const r of rows) {
    const s = toNumber(r[scoreCol])
    const y = normalizeLabel(r[labelCol], positiveClass)
    if (s == null || y == null) continue
    pts.push({ s, y })
  }
  if (!pts.length) {
    return {
      fpr: [0, 1],
      tpr: [0, 1],
      auc: 0.5,
      bestFpr: 0,
      bestTpr: 0,
      youdenJ: 0,
      bestCutoff: null,
    }
  }

  const pos = pts.filter((p) => p.y === 1).length
  const neg = pts.length - pos
  if (!pos || !neg) {
    return {
      fpr: [0, 1],
      tpr: [0, 1],
      auc: 0.5,
      bestFpr: 0,
      bestTpr: 0,
      youdenJ: 0,
      bestCutoff: null,
    }
  }

  /** 同分：阳性样本先纳入（上包络 ROC，与常见软件一致）。 */
  pts.sort((a, b) => b.s - a.s || b.y - a.y)

  let tp = 0
  let fp = 0
  const fpr: number[] = [0]
  const tpr: number[] = [0]

  for (let i = 0; i < pts.length; i++) {
    if (pts[i].y === 1) tp++
    else fp++
    fpr.push(fp / neg)
    tpr.push(tp / pos)
  }

  let auc = 0
  for (let i = 1; i < fpr.length; i++) {
    const dx = fpr[i] - fpr[i - 1]
    const yavg = (tpr[i] + tpr[i - 1]) / 2
    auc += dx * yavg
  }
  auc = Math.max(0, Math.min(1, auc))

  const opt = optimalYoudenByThreshold(pts)

  let bestCutoff: number | null = opt.thr
  if (bestCutoff != null) {
    const uniqScores = [...new Set(pts.map((p) => p.s))].sort((a, b) => a - b)
    const span = uniqScores[uniqScores.length - 1] - uniqScores[0]
    const eps = Math.max(1e-9, span * 1e-9, Number.EPSILON * 10)
    const hiThr = uniqScores[uniqScores.length - 1] + eps
    const loThr = uniqScores[0] - eps
    if (Math.abs(bestCutoff - hiThr) <= 1e-8 || Math.abs(bestCutoff - loThr) <= 1e-8) {
      bestCutoff = null
    }
  }

  return {
    fpr,
    tpr,
    auc,
    bestFpr: opt.fpr,
    bestTpr: opt.tpr,
    youdenJ: opt.j,
    bestCutoff,
  }
}
