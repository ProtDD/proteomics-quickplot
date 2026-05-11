/**
 * 生成 ROC（分数）示例 CSV：≥100 行个体分数 + 二分类标签。
 * 运行：node scripts/genRocSample.mjs
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const rand = mulberry32(20260509)
const nNeg = 60
const nPos = 60

/** 均匀分布区间经种子 20260509 校验，梯形法 AUC ≈ 0.90 */
function scoreNeg() {
  return Math.min(1, Math.max(0, 0.2 + rand() * 0.35))
}
function scorePos() {
  return Math.min(1, Math.max(0, 0.38 + rand() * 0.5))
}

const rows = []
for (let i = 0; i < nNeg; i++) {
  const id = `HC${String(i + 1).padStart(3, '0')}`
  rows.push({ id, s: scoreNeg(), y: 0 })
}
for (let i = 0; i < nPos; i++) {
  const id = `CA${String(i + 1).padStart(3, '0')}`
  rows.push({ id, s: scorePos(), y: 1 })
}
for (let i = rows.length - 1; i > 0; i--) {
  const j = Math.floor(rand() * (i + 1))
  ;[rows[i], rows[j]] = [rows[j], rows[i]]
}

const scoreLines = ['patient_id,composite_risk_score,case_control']
for (const r of rows) {
  scoreLines.push(`${r.id},${r.s.toFixed(4)},${r.y}`)
}
fs.writeFileSync(path.join(__dirname, '../public/samples/roc_score.csv'), scoreLines.join('\n'))

function computeAucFromScores(pts) {
  const sorted = [...pts].sort((a, b) => b.s - a.s || b.y - a.y)
  const pos = sorted.filter((p) => p.y === 1).length
  const neg = sorted.length - pos
  let tp = 0
  let fp = 0
  const fpr = [0]
  const tpr = [0]
  for (const p of sorted) {
    if (p.y === 1) tp++
    else fp++
    fpr.push(fp / neg)
    tpr.push(tp / pos)
  }
  let auc = 0
  for (let i = 1; i < fpr.length; i++) {
    auc += (fpr[i] - fpr[i - 1]) * ((tpr[i] + tpr[i - 1]) / 2)
  }
  return auc
}

const pts = rows.map((r) => ({ s: r.s, y: r.y }))
const auc = computeAucFromScores(pts)
console.log(`Wrote roc_score.csv (${rows.length} rows). AUC ≈ ${auc.toFixed(3)}`)
