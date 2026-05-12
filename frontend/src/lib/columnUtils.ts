import type { ParsedTable, TableRow } from './tableTypes'
import { toNumber } from './numberUtils'

const SAMPLE = 400

export function isNumericColumn(rows: TableRow[], col: string, minRatio = 0.8): boolean {
  if (!col || !rows.length) return false
  let ok = 0
  let n = 0
  for (let i = 0; i < rows.length && i < SAMPLE; i++) {
    const v = rows[i][col]
    if (v == null || v === '') continue
    n++
    if (toNumber(v) != null) ok++
  }
  return n > 0 && ok / n >= minRatio
}

export function pickFirstMatch(cols: string[], patterns: RegExp[]): string | undefined {
  for (const p of patterns) {
    const hit = cols.find((c) => p.test(c.trim()))
    if (hit) return hit
  }
  return undefined
}

export function guessVolcanoColumns(table: ParsedTable) {
  const { columns: c } = table
  const log2fc =
    pickFirstMatch(c, [
      /^log2fc$/i,
      /^log_?2fc$/i,
      /^log2\s*\(?fc\)?$/i,
      /log2.*fold/i,
      /^fc$/i,
      /foldchange/i,
    ]) ?? c.find((x) => isNumericColumn(table.rows, x))
  const pval = pickFirstMatch(c, [
    /^p\.?value$/i,
    /^pvalue$/i,
    /^pval$/i,
    /^p_value$/i,
    /^adj\.?\s*p/i,
    /^fdr$/i,
    /^q\.?value$/i,
  ])
  const label = pickFirstMatch(c, [
    /^gene$/i,
    /^gene.?symbol$/i,
    /^protein$/i,
    /^protein.?id$/i,
    /^acc/i,
    /^id$/i,
    /^symbol$/i,
  ])
  return { log2fc, pval, label }
}

export function guessScoreColumns(table: ParsedTable) {
  const { columns: c } = table
  const x =
    pickFirstMatch(c, [/^pc1$/i, /^PC1$/]) ??
    pickFirstMatch(c, [/comp.*1/i, /^x$/i, /^score1$/i])
  const y =
    pickFirstMatch(c, [/^pc2$/i, /^PC2$/]) ??
    pickFirstMatch(c, [/comp.*2/i, /^y$/i, /^score2$/i])
  const group = pickFirstMatch(c, [
    /^group$/i,
    /^condition$/i,
    /^class$/i,
    /^sample.?type$/i,
    /^label$/i,
    /^age.?group$/i,
    /^pathology$/i,
    /^case.?control$/i,
  ])
  const sample = pickFirstMatch(c, [/^sample$/i, /^sample.?id$/i, /^patient.?id$/i, /^name$/i, /^id$/i])
  return { x, y, group, sample }
}

export function guessEnrichmentColumns(table: ParsedTable) {
  const { columns: c } = table
  const term = pickFirstMatch(c, [
    /^term$/i,
    /^go_?term$/i,
    /^description$/i,
    /^go.?term$/i,
    /^pathway$/i,
  ])
  const pval = pickFirstMatch(c, [/^p\.?adjust/i, /^padj$/i, /^fdr$/i, /^p\.?value$/i])
  const count = pickFirstMatch(c, [/^count$/i, /^gene.?count$/i, /^set.?size$/i])
  const ratio = pickFirstMatch(c, [/gene.?ratio/i, /^ratio$/i, /^rich.?factor/i])
  return { term, pval, count, ratio }
}

/** 分组表：根据与表达矩阵样本列名的交集猜测样本列，其余列中再猜分组列。 */
export function guessGroupColumnsForDe(groupTable: ParsedTable, exprSampleNames: string[]) {
  const norm = (s: string) => String(s).trim()
  const sampleSet = new Set(exprSampleNames.map(norm))
  let bestCol: string | undefined
  let bestHits = 0
  for (const col of groupTable.columns) {
    let hits = 0
    for (const r of groupTable.rows) {
      const v = r[col]
      if (v == null || v === '') continue
      if (sampleSet.has(norm(String(v)))) hits++
    }
    if (hits > bestHits) {
      bestHits = hits
      bestCol = col
    }
  }
  if (!bestCol || bestHits === 0) return { sampleCol: undefined as string | undefined, groupCol: undefined as string | undefined }

  const rest = groupTable.columns.filter((x) => x !== bestCol)
  const groupCol =
    pickFirstMatch(rest, [/^group$/i, /^condition$/i, /^class$/i, /^label$/i, /^treat$/i]) ?? rest[0]
  return { sampleCol: bestCol, groupCol }
}

export function guessBoxplotColumns(table: ParsedTable) {
  const { columns: c } = table
  const group = pickFirstMatch(c, [
    /^group$/i,
    /^condition$/i,
    /^class$/i,
    /^tissue.?stage$/i,
  ])
  const value =
    pickFirstMatch(c, [
      /^value$/i,
      /^expression$/i,
      /^abundance$/i,
      /^intensity$/i,
      /log2.*intensity/i,
    ]) ?? c.find((col) => isNumericColumn(table.rows, col) && col !== group)
  return { group, value }
}
