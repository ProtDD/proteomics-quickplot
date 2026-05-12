import type { Data, Layout } from 'plotly.js'
import type { ParsedTable, TableRow } from './tableTypes'
import { averageLinkageTree } from './hclust'
import { safeLog10, toNumber } from './numberUtils'
import { computeRocFromScores, aucTrapezoid, bestYoudenPoint, prepareRocForMetrics } from './roc'

export type QuickChartKind =
  | 'histogram'
  | 'pca'
  | 'plsda'
  | 'volcano'
  | 'enrichment_bubble'
  | 'enrichment_bar'
  | 'roc_score'
  | 'boxplot'

export interface PlotResult {
  data: Data[]
  layout: Partial<Layout>
}

/**
 * Cell / Cell Press 附图常见风格：白底、Helvetica/Arial、高对比轴线、
 * 经典 Cell 系配色（与 ggsci 等文献常用调色一致：珊瑚红 / 青蓝 / 藏青等）。
 */
const FONT = 'Helvetica, Arial, "Helvetica Neue", sans-serif'
const TEXT = '#222222'
const AXIS = '#333333'
const GRID = '#eceef2'

/** Cell-style categorical (distinct, publication-friendly) */
const PALETTE = ['#E64B35', '#4DBBD5', '#00A087', '#3C5488', '#F39B7F', '#8491B4', '#91D1C2', '#DC0000']

const VOLCANO_NS = '#c8c8c8'
const VOLCANO_UP = '#E64B35'
const VOLCANO_DOWN = '#4DBBD5'

/** 与 r-demo/.../01-deps-volcano-upgrate.R 中 plot_volcano 一致（scale_color_manual） */
const R01_VOLCANO_UP = '#E64A35'
const R01_VOLCANO_DN = '#4DBAD4'
const R01_VOLCANO_NS = '#B3B3B3'
const R01_REF_LINE = '#7F7F7F'

const axisTitle = (text: string) => ({ text, font: { family: FONT, size: 11, color: TEXT } })

const cellAxis = (zeroline?: boolean): Partial<Layout['xaxis']> => ({
  showgrid: true,
  gridcolor: GRID,
  gridwidth: 1,
  zeroline: zeroline ?? false,
  zerolinecolor: '#dddddd',
  zerolinewidth: 1,
  linecolor: AXIS,
  linewidth: 1.25,
  mirror: false,
  ticks: 'outside',
  ticklen: 5,
  tickwidth: 1,
  tickcolor: AXIS,
  tickfont: { family: FONT, size: 10, color: TEXT },
})

const baseLayout = (title: string): Partial<Layout> => ({
  title: {
    text: title,
    font: { family: FONT, size: 14, color: '#1a1a1a' },
    x: 0,
    xanchor: 'left',
    pad: { t: 2, b: 4 },
  },
  paper_bgcolor: '#ffffff',
  plot_bgcolor: '#ffffff',
  font: { family: FONT, size: 10, color: TEXT },
  margin: { l: 56, r: 32, t: 54, b: 50 },
  hovermode: 'closest',
})

function mergeLayout(base: Partial<Layout>, xExtra: Partial<Layout['xaxis']>, yExtra: Partial<Layout['yaxis']>): Partial<Layout> {
  return {
    ...base,
    xaxis: { ...cellAxis(), ...xExtra },
    yaxis: { ...cellAxis(), ...yExtra },
  }
}

export function buildHistogram(
  table: ParsedTable,
  valueCol: string,
  bins: number,
): PlotResult | null {
  if (!valueCol) return null
  const xs: number[] = []
  for (const r of table.rows) {
    const v = toNumber(r[valueCol])
    if (v != null) xs.push(v)
  }
  if (!xs.length) return null
  const data: Data[] = [
    {
      type: 'histogram',
      x: xs,
      nbinsx: bins,
      marker: {
        color: '#3C5488',
        line: { color: '#ffffff', width: 1 },
      },
    } as Data,
  ]
  return {
    data,
    layout: mergeLayout(
      { ...baseLayout('LFQ intensity distribution') },
      { title: axisTitle(valueCol) },
      { title: axisTitle('Count') },
    ),
  }
}

export function buildScatterQC(
  table: ParsedTable,
  xCol: string,
  yCol: string,
  groupCol: string | undefined,
  sampleCol: string | undefined,
  title: string,
): PlotResult | null {
  if (!xCol || !yCol) return null
  const xs: number[] = []
  const ys: number[] = []
  const groups: string[] = []
  const text: string[] = []
  for (const r of table.rows) {
    const x = toNumber(r[xCol])
    const y = toNumber(r[yCol])
    if (x == null || y == null) continue
    xs.push(x)
    ys.push(y)
    const g = groupCol ? String(r[groupCol] ?? '') : 'Group'
    groups.push(g || 'NA')
    const t = sampleCol ? String(r[sampleCol] ?? '') : ''
    text.push(t)
  }
  if (!xs.length) return null

  const uniq = [...new Set(groups)]
  const traces: Data[] = uniq.map((g, i) => {
    const idx = groups.map((gg, j) => (gg === g ? j : -1)).filter((j) => j >= 0)
    const c = PALETTE[i % PALETTE.length]
    return {
      type: 'scatter',
      mode: 'markers',
      name: g,
      x: idx.map((j) => xs[j]),
      y: idx.map((j) => ys[j]),
      text: idx.map((j) => text[j] || undefined),
      marker: {
        size: 7,
        color: c,
        line: { width: 0.5, color: '#ffffff' },
        opacity: 0.92,
      },
    } as Data
  })

  return {
    data: traces,
    layout: {
      ...mergeLayout(
        { ...baseLayout(title) },
        { title: axisTitle(xCol), zeroline: true },
        { title: axisTitle(yCol), zeroline: true },
      ),
      legend: {
        orientation: 'h',
        y: -0.22,
        x: 0,
        xanchor: 'left',
        font: { family: FONT, size: 9, color: TEXT },
        bgcolor: 'rgba(255,255,255,0.85)',
        borderwidth: 0,
      },
    },
  }
}

export function buildVolcano(
  table: ParsedTable,
  fcCol: string,
  pCol: string,
  labelCol: string | undefined,
  pCutoff: number,
  fcCutoff: number,
): PlotResult | null {
  if (!fcCol || !pCol) return null
  const x: number[] = []
  const y: number[] = []
  const labels: string[] = []
  const colors: string[] = []
  for (const r of table.rows) {
    const fc = toNumber(r[fcCol])
    const pv = toNumber(r[pCol])
    if (fc == null || pv == null || pv <= 0) continue
    const ly = safeLog10(pv)
    x.push(fc)
    y.push(ly)
    labels.push(labelCol ? String(r[labelCol] ?? '') : '')
    const sig = pv < pCutoff && Math.abs(fc) >= fcCutoff
    if (!sig) colors.push(VOLCANO_NS)
    else if (fc >= fcCutoff) colors.push(VOLCANO_UP)
    else colors.push(VOLCANO_DOWN)
  }
  if (!x.length) return null

  const data: Data[] = [
    {
      type: 'scatter',
      mode: 'markers',
      x,
      y,
      text: labels,
      marker: { size: 5, color: colors, opacity: 0.88, line: { width: 0 } },
      hovertemplate: '%{text}<br>log2FC=%{x:.3f}<br>−log10(p)=%{y:.3f}<extra></extra>',
    },
  ]

  const pLine = safeLog10(pCutoff)
  const ymax = Math.max(...y) * 1.05
  const xmin = Math.min(...x)
  const xmax = Math.max(...x)
  const shapes: Layout['shapes'] = [
    {
      type: 'line',
      x0: fcCutoff,
      x1: fcCutoff,
      y0: 0,
      y1: ymax,
      line: { dash: 'dot', color: '#888888', width: 1 },
    },
    {
      type: 'line',
      x0: -fcCutoff,
      x1: -fcCutoff,
      y0: 0,
      y1: ymax,
      line: { dash: 'dot', color: '#888888', width: 1 },
    },
    {
      type: 'line',
      x0: xmin * 1.02,
      x1: xmax * 1.02,
      y0: pLine,
      y1: pLine,
      line: { dash: 'dot', color: '#888888', width: 1 },
    },
  ]

  return {
    data,
    layout: {
      ...mergeLayout(
        { ...baseLayout('Differential abundance (volcano)') },
        { title: axisTitle(fcCol) },
        { title: axisTitle('−log10(P)') },
      ),
      shapes,
    },
  }
}

/** 与 01-deps-volcano-upgrate.R::plot_volcano 对齐（Diff_status 着色、dashed 参考线、x∈[-6,6]、Top N 标签）。 */
export type R01VolcanoMeta = {
  reference_group: string
  comparison_group: string
  classify_use_fdr: boolean
  min_fc_linear: number
  classify_p_cutoff: number
}

export function buildVolcanoR01DepsStyle(
  table: ParsedTable,
  labelCol: string,
  meta: R01VolcanoMeta,
  topN = 10,
): PlotResult | null {
  const fcCol = 'log2FC'
  const pCol = meta.classify_use_fdr ? 'adjP' : 'pvalue'
  const fcThresh = Math.log2(meta.min_fc_linear > 0 ? meta.min_fc_linear : 1.5)
  const pCut = meta.classify_p_cutoff
  const g1 = meta.reference_group
  const g2 = meta.comparison_group

  const x: number[] = []
  const y: number[] = []
  const labels: string[] = []
  const colors: string[] = []
  const rows: TableRow[] = []

  for (const r of table.rows) {
    const fc = toNumber(r[fcCol])
    const pv = toNumber(r[pCol])
    if (fc == null || pv == null || !(pv > 0)) continue
    const ly = safeLog10(pv)
    const st = String(r['diff_status'] ?? r['Diff_status'] ?? 'NS')
      .trim()
      .toUpperCase()
    let c = R01_VOLCANO_NS
    if (st === 'UP') c = R01_VOLCANO_UP
    else if (st === 'DN') c = R01_VOLCANO_DN
    x.push(fc)
    y.push(ly)
    labels.push(labelCol ? String(r[labelCol] ?? '') : '')
    colors.push(c)
    rows.push(r)
  }
  if (!x.length) return null

  const pForSort = (r: TableRow) => {
    const v = toNumber(r[pCol])
    return v != null && v > 0 ? v : 1
  }
  const upRows = rows.filter((r) => String(r['diff_status'] ?? '').trim().toUpperCase() === 'UP')
  const dnRows = rows.filter((r) => String(r['diff_status'] ?? '').trim().toUpperCase() === 'DN')
  upRows.sort((a, b) => pForSort(a) - pForSort(b))
  dnRows.sort((a, b) => pForSort(a) - pForSort(b))
  const labelRows = [...upRows.slice(0, topN), ...dnRows.slice(0, topN)]
  const lx: number[] = []
  const ly: number[] = []
  const lt: string[] = []
  for (const r of labelRows) {
    const fc = toNumber(r[fcCol])
    const pv = toNumber(r[pCol])
    if (fc == null || pv == null || !(pv > 0)) continue
    lx.push(fc)
    ly.push(safeLog10(pv))
    lt.push(labelCol ? String(r[labelCol] ?? '') : '')
  }

  const data: Data[] = [
    {
      type: 'scatter',
      mode: 'markers',
      x,
      y,
      text: labels,
      marker: { size: 8, color: colors, opacity: 0.7, line: { width: 0 } },
      hovertemplate: '%{text}<br>log2FC=%{x:.4f}<br>−log10(' + (meta.classify_use_fdr ? 'FDR' : 'P') + ')=%{y:.3f}<extra></extra>',
    },
  ]
  if (lx.length) {
    data.push({
      type: 'scatter',
      mode: 'text',
      x: lx,
      y: ly,
      text: lt,
      textposition: 'top center',
      textfont: { family: FONT, size: 11, color: '#000000' },
      hoverinfo: 'skip',
      showlegend: false,
    } as Data)
  }

  const pLine = safeLog10(pCut)
  const ymax = Math.max(...y, pLine, ...ly, 0.05) * 1.12
  const shapes: Layout['shapes'] = [
    {
      type: 'line',
      x0: fcThresh,
      x1: fcThresh,
      y0: 0,
      y1: ymax,
      line: { dash: 'dash', color: R01_REF_LINE, width: 1 },
    },
    {
      type: 'line',
      x0: -fcThresh,
      x1: -fcThresh,
      y0: 0,
      y1: ymax,
      line: { dash: 'dash', color: R01_REF_LINE, width: 1 },
    },
    {
      type: 'line',
      x0: -6,
      x1: 6,
      y0: pLine,
      y1: pLine,
      line: { dash: 'dash', color: R01_REF_LINE, width: 1 },
    },
  ]

  const yTitle = meta.classify_use_fdr ? '−log10(FDR)' : '−log10(P-value)'
  const xTitle = `Log2(Fold Change) (${g2}/${g1})`

  return {
    data,
    layout: {
      ...mergeLayout(
        {
          ...baseLayout('Volcano Plot'),
          title: {
            text: 'Volcano Plot',
            font: { family: FONT, size: 15, color: '#1a1a1a' },
            x: 0.5,
            xanchor: 'center',
            pad: { t: 4, b: 8 },
          },
        },
        { title: axisTitle(xTitle), range: [-6, 6], dtick: 2, zeroline: true },
        { title: axisTitle(yTitle), range: [0, ymax], zeroline: false },
      ),
      shapes,
      showlegend: false,
    },
  }
}

const DE_HEATMAP_MAX_ROWS = 400

export type DeHeatmapBuildResult = {
  plot: PlotResult
  nCandidates: number
  nShown: number
  nSkippedNoExpr: number
  truncated: boolean
}

function mean(xs: number[]): number {
  if (!xs.length) return 0
  return xs.reduce((a, b) => a + b, 0) / xs.length
}

function stdSample(xs: number[]): number {
  if (xs.length < 2) return 1
  const m = mean(xs)
  const v = mean(xs.map((x) => (x - m) ** 2))
  const s = Math.sqrt(v)
  return s > 1e-9 ? s : 1
}

/** 差异结果中 UP/DN 蛋白表达热图：行聚类（平均连锁）+ 列 Group 注释条 + Cell 系配色（偏 CNS 附图风格）。 */
export function buildDeSignificantHeatmap(
  expr: ParsedTable,
  featureIdCol: string,
  de: ParsedTable,
  sampleOrder: string[],
  sampleToGroup: Record<string, string>,
  referenceGroup: string,
  comparisonGroup: string,
  maxRows: number = DE_HEATMAP_MAX_ROWS,
): DeHeatmapBuildResult | null {
  const idCol = featureIdCol && expr.columns.includes(featureIdCol) ? featureIdCol : expr.columns[0]
  const idToRow = new Map<string, TableRow>()
  for (const row of expr.rows) {
    const id = String(row[idCol] ?? '').trim()
    if (id) idToRow.set(id, row)
  }

  type Cand = { id: string; status: string; absLfc: number }
  const cands: Cand[] = []
  for (const r of de.rows) {
    const st = String(r['diff_status'] ?? '').trim().toUpperCase()
    if (st !== 'UP' && st !== 'DN') continue
    const id = String(r['protein_id'] ?? '').trim()
    if (!id) continue
    const lfc = toNumber(r['log2FC'])
    const absLfc = lfc != null && Number.isFinite(lfc) ? Math.abs(lfc) : 0
    cands.push({ id, status: st, absLfc })
  }
  if (!cands.length) return null

  cands.sort((a, b) => b.absLfc - a.absLfc)
  const truncated = cands.length > maxRows
  const use = cands.slice(0, maxRows)

  const refS = sampleOrder.filter((s) => sampleToGroup[s] === referenceGroup)
  const cmpS = sampleOrder.filter((s) => sampleToGroup[s] === comparisonGroup)
  const rest = sampleOrder.filter((s) => !refS.includes(s) && !cmpS.includes(s))
  const colOrder = [...refS, ...cmpS, ...rest]

  const zMat: number[][] = []
  const yLabs: string[] = []
  let nSkipped = 0

  for (const { id, status } of use) {
    const row = idToRow.get(id)
    if (!row) {
      nSkipped++
      continue
    }
    const raw: number[] = []
    for (const s of colOrder) {
      raw.push(toNumber(row[s]) ?? NaN)
    }
    const logv = raw.map((v) => (Number.isFinite(v) && v >= 0 ? Math.log2(v + 1) : NaN))
    const finite = logv.filter((x) => Number.isFinite(x))
    const m = mean(finite.length ? finite : [0])
    const sd = stdSample(finite.length >= 2 ? finite : [0, 0])
    const zrow = logv.map((x) => (Number.isFinite(x) ? (x - m) / sd : 0))
    zMat.push(zrow)
    yLabs.push(status === 'DN' ? `${id} (DN)` : `${id} (UP)`)
  }

  if (!zMat.length) return null

  /** 行聚类：在「展示用 z-score 矩阵」上做平均连锁 */
  let zOrdered = zMat
  let yOrdered = yLabs
  if (zMat.length >= 2) {
    const tree = averageLinkageTree(zMat)
    zOrdered = tree.leafOrder.map((i) => zMat[i]!)
    yOrdered = tree.leafOrder.map((i) => yLabs[i]!)
  }

  const stripVals = colOrder.map((s) => {
    const g = sampleToGroup[s]
    if (g === referenceGroup) return 0
    if (g === comparisonGroup) return 1
    return 0.5
  })
  const zStrip = [stripVals]

  const stripColorscale: [number, string][] = [
    [0, PALETTE[3]],
    [0.24, PALETTE[3]],
    [0.26, '#b8b8b8'],
    [0.49, '#b8b8b8'],
    [0.51, '#b8b8b8'],
    [0.74, '#b8b8b8'],
    [0.76, PALETTE[0]],
    [1, PALETTE[0]],
  ]

  const totalH = Math.min(880, Math.max(356, zOrdered.length * 9 + 180))

  const data: Data[] = [
    {
      type: 'heatmap',
      x: colOrder,
      y: ['Group'],
      z: zStrip,
      xaxis: 'x2',
      yaxis: 'y2',
      colorscale: stripColorscale,
      zmin: 0,
      zmax: 1,
      showscale: false,
      xgap: 0.6,
      hovertemplate: '%{x}<br>Group: %{customdata}<extra></extra>',
      customdata: [colOrder.map((s) => String(sampleToGroup[s] ?? 'NA'))],
    } as Data,
    {
      type: 'heatmap',
      x: colOrder,
      y: yOrdered,
      z: zOrdered,
      xaxis: 'x',
      yaxis: 'y',
      colorscale: [
        [0, '#2166ac'],
        [0.45, '#92c5de'],
        [0.5, '#f7f7f7'],
        [0.55, '#fddbc7'],
        [1, '#b2182b'],
      ],
      zmid: 0,
      xgap: 0.6,
      ygap: 0.6,
      hovertemplate: '%{y}<br>%{x}<br>Row z-score=%{z:.2f}<extra></extra>',
      colorbar: {
        title: { text: 'Row z-score', font: { family: FONT, size: 10, color: TEXT } },
        tickfont: { family: FONT, size: 9, color: TEXT },
        len: 0.72,
        y: 0.45,
        yanchor: 'middle',
        outlinewidth: 0,
      },
    } as Data,
  ]

  const layout: Partial<Layout> = {
    title: {
      text: 'UP / DN expression heatmap (average linkage · row z-score)',
      font: { family: FONT, size: 13, color: '#1a1a1a' },
      x: 0,
      xanchor: 'left',
      pad: { t: 4, b: 2 },
    },
    paper_bgcolor: '#ffffff',
    plot_bgcolor: '#ffffff',
    font: { family: FONT, size: 10, color: TEXT },
    margin: { l: 132, r: 100, t: 58, b: Math.min(150, 52 + colOrder.length * 1.8) },
    height: totalH,
    showlegend: false,
    xaxis: {
      domain: [0.02, 0.98],
      anchor: 'y',
      title: axisTitle('Sample'),
      showgrid: false,
      zeroline: false,
      tickangle: colOrder.length > 24 ? -50 : -38,
      automargin: true,
      linecolor: AXIS,
      linewidth: 1,
      mirror: false,
      ticks: 'outside',
      tickfont: { family: FONT, size: 9, color: TEXT },
    },
    yaxis: {
      domain: [0, 0.86],
      anchor: 'x',
      title: axisTitle('Protein (clustered)'),
      autorange: 'reversed',
      showgrid: false,
      zeroline: false,
      automargin: true,
      tickfont: { family: FONT, size: Math.max(6, Math.min(9, 110 / Math.sqrt(yOrdered.length + 1))), color: TEXT },
      linecolor: AXIS,
      linewidth: 1,
      ticks: 'outside',
    },
    xaxis2: {
      domain: [0.02, 0.98],
      anchor: 'y2',
      matches: 'x',
      showticklabels: false,
      showgrid: false,
      zeroline: false,
      fixedrange: true,
    },
    yaxis2: {
      domain: [0.88, 0.995],
      anchor: 'x2',
      fixedrange: true,
      showgrid: false,
      zeroline: false,
      tickmode: 'array',
      tickvals: ['Group'],
      ticktext: ['Group'],
      tickfont: { family: FONT, size: 10, color: TEXT },
      side: 'right',
    },
    annotations: [
      {
        x: 0.02,
        y: 0.995,
        xref: 'paper',
        yref: 'paper',
        xanchor: 'left',
        yanchor: 'bottom',
        text: `Top strip = Group (${referenceGroup} / ${comparisonGroup}); heatmap rows = average linkage order`,
        showarrow: false,
        font: { family: FONT, size: 10, color: TEXT },
      },
    ],
  }

  return {
    plot: { data, layout },
    nCandidates: cands.length,
    nShown: zMat.length,
    nSkippedNoExpr: nSkipped,
    truncated,
  }
}

function enrichmentRows(table: ParsedTable, termCol: string, pCol: string) {
  const out: { term: string; p: number; neglog: number; row: TableRow }[] = []
  for (const r of table.rows) {
    const t = String(r[termCol] ?? '').trim()
    const pv = toNumber(r[pCol])
    if (!t || pv == null || pv <= 0) continue
    out.push({ term: t, p: pv, neglog: safeLog10(pv), row: r })
  }
  out.sort((a, b) => b.neglog - a.neglog)
  return out
}

export function buildEnrichmentBubble(
  table: ParsedTable,
  termCol: string,
  pCol: string,
  countCol: string | undefined,
  ratioCol: string | undefined,
  topN: number,
): PlotResult | null {
  if (!termCol || !pCol) return null
  const rows = enrichmentRows(table, termCol, pCol).slice(0, topN)
  if (!rows.length) return null

  const x: number[] = []
  const y: string[] = []
  const size: number[] = []
  const color: number[] = []
  const text: string[] = []

  for (const { term, neglog, row } of rows) {
    y.push(term)
    const ratio = ratioCol ? toNumber(row[ratioCol]) : null
    const cnt = countCol ? toNumber(row[countCol]) : null
    x.push(ratio != null ? ratio : neglog)
    size.push(Math.max(6, Math.min(28, Math.sqrt((cnt ?? 12) * 8))))
    color.push(neglog)
    text.push(term)
  }

  const data: Data[] = [
    {
      type: 'scatter',
      mode: 'markers',
      x,
      y,
      text,
      marker: {
        size,
        color,
        colorscale: [
          [0, '#fff7f4'],
          [0.35, '#f39b7f'],
          [0.65, '#e64b35'],
          [1, '#7e1d0e'],
        ],
        showscale: true,
        colorbar: {
          title: { text: '−log10(P)', font: { family: FONT, size: 10, color: TEXT } },
          tickfont: { family: FONT, size: 9, color: TEXT },
          outlinecolor: AXIS,
          outlinewidth: 0.5,
        },
        line: { width: 0.4, color: '#ffffff' },
      },
      hovertemplate:
        '%{y}<br>' +
        (ratioCol ? `${ratioCol}=%{x:.3f}<br>` : `x=%{x:.3f}<br>`) +
        '−log10(P)=%{marker.color:.3f}<extra></extra>',
    } as Data,
  ]

  return {
    data,
    layout: {
      ...mergeLayout(
        { ...baseLayout('GO enrichment (bubble)') },
        { title: axisTitle(ratioCol ?? 'Gene ratio') },
        { title: { text: '' }, automargin: true },
      ),
      margin: { l: Math.min(300, 36 + Math.max(...y.map((s) => s.length)) * 6.5), r: 88, t: 56, b: 52 },
    },
  }
}

export function buildEnrichmentBar(
  table: ParsedTable,
  termCol: string,
  pCol: string,
  topN: number,
): PlotResult | null {
  if (!termCol || !pCol) return null
  const rows = enrichmentRows(table, termCol, pCol).slice(0, topN)
  if (!rows.length) return null
  const x = rows.map((r) => r.neglog)
  const y = rows.map((r) => r.term)
  const data: Data[] = [
    {
      type: 'bar',
      orientation: 'h',
      x,
      y,
      marker: { color: '#3C5488', line: { width: 0 } },
      hovertemplate: '%{y}<br>−log10(P)=%{x:.3f}<extra></extra>',
    },
  ]
  return {
    data,
    layout: {
      ...mergeLayout(
        { ...baseLayout('GO enrichment (bar)') },
        { title: axisTitle('−log10(P)') },
        { title: { text: '' }, automargin: true },
      ),
      margin: { l: Math.min(320, 44 + Math.max(...y.map((s) => s.length)) * 6.5), r: 28, t: 56, b: 52 },
    },
  }
}

export function buildRocCurve(
  table: ParsedTable,
  fprCol: string,
  tprCol: string,
  extras?: {
    /** 来自分数路径时传入，与表内曲线一致 */
    auc?: number
    bestFpr?: number
    bestTpr?: number
    /** 最佳 cutoff 与判定规则说明 */
    cutoffLine?: string | null
    /** Youden J = TPR − FPR */
    youdenJ?: number
  },
): PlotResult | null {
  if (!fprCol || !tprCol) return null
  const fprRaw: number[] = []
  const tprRaw: number[] = []
  for (const r of table.rows) {
    const x = toNumber(r[fprCol])
    const y = toNumber(r[tprCol])
    if (x == null || y == null) continue
    fprRaw.push(x)
    tprRaw.push(y)
  }
  if (fprRaw.length < 2) return null

  const { fpr: fprM, tpr: tprM } = prepareRocForMetrics(fprRaw, tprRaw)
  const auc = extras?.auc ?? aucTrapezoid(fprM, tprM)
  const youden =
    extras?.bestFpr != null && extras?.bestTpr != null
      ? { fpr: extras.bestFpr, tpr: extras.bestTpr, j: extras.bestTpr - extras.bestFpr, idx: -1 }
      : bestYoudenPoint(fprM, tprM)

  const data: Data[] = [
    {
      type: 'scatter',
      mode: 'lines',
      name: 'Classifier',
      x: fprRaw,
      y: tprRaw,
      line: { color: '#3C5488', width: 2 },
      fill: 'tozeroy',
      fillcolor: 'rgba(60, 84, 136, 0.1)',
    },
    {
      type: 'scatter',
      mode: 'lines',
      name: 'Chance',
      x: [0, 1],
      y: [0, 1],
      line: { dash: 'dash', color: '#999999', width: 1 },
    },
    {
      type: 'scatter',
      mode: 'markers',
      name: 'Youden 最佳点',
      x: [youden.fpr],
      y: [youden.tpr],
      marker: { size: 11, color: '#E64B35', line: { width: 1.5, color: '#ffffff' } },
      hovertemplate: 'FPR=%{x:.3f}<br>TPR=%{y:.3f}<extra></extra>',
    },
  ]

  const cutoffBlock = extras?.cutoffLine ? `${extras.cutoffLine}<br>` : ''
  const jLine = `Youden J = ${(extras?.youdenJ ?? youden.j).toFixed(3)}<br>`
  const annText = `AUC = ${auc.toFixed(3)}<br>${jLine}${cutoffBlock}最佳点 FPR = ${youden.fpr.toFixed(3)}，TPR = ${youden.tpr.toFixed(3)}`

  return {
    data,
    layout: {
      ...mergeLayout(
        { ...baseLayout('ROC（分数）') },
        { title: axisTitle('False positive rate'), constrain: 'domain' },
        { title: axisTitle('True positive rate'), scaleanchor: 'x', scaleratio: 1 },
      ),
      legend: {
        x: 0.98,
        xanchor: 'right',
        y: 0.03,
        yanchor: 'bottom',
        font: { family: FONT, size: 9, color: TEXT },
        bgcolor: 'rgba(255,255,255,0.9)',
        borderwidth: 0,
      },
      annotations: [
        {
          x: 0.02,
          y: 0.98,
          xref: 'paper',
          yref: 'paper',
          xanchor: 'left',
          yanchor: 'top',
          showarrow: false,
          align: 'left',
          bgcolor: 'rgba(255,255,255,0.92)',
          bordercolor: '#cccccc',
          borderwidth: 1,
          borderpad: 6,
          font: { family: FONT, size: 10, color: TEXT },
          text: annText,
        },
      ],
    },
  }
}

export function buildRocFromScore(
  table: ParsedTable,
  scoreCol: string,
  labelCol: string,
  positiveClass: string,
): PlotResult | null {
  if (!scoreCol || !labelCol || !positiveClass) return null
  const { fpr, tpr, auc, bestFpr, bestTpr, bestCutoff, youdenJ } = computeRocFromScores(
    table.rows,
    scoreCol,
    labelCol,
    positiveClass,
  )
  const cutoffLine =
    bestCutoff != null
      ? `最佳 cutoff = ${bestCutoff.toFixed(4)}（规则：分数 ≥ cutoff 判为阳性）`
      : null
  return buildRocCurve(
    { columns: ['fpr', 'tpr'], rows: fpr.map((f, i) => ({ fpr: f, tpr: tpr[i] })) },
    'fpr',
    'tpr',
    {
      auc,
      bestFpr,
      bestTpr,
      cutoffLine,
      youdenJ,
    },
  )
}

export function buildBoxplot(
  table: ParsedTable,
  groupCol: string,
  valueCol: string,
): PlotResult | null {
  if (!groupCol || !valueCol) return null
  const map = new Map<string, number[]>()
  for (const r of table.rows) {
    const g = String(r[groupCol] ?? '').trim()
    const v = toNumber(r[valueCol])
    if (!g || v == null) continue
    if (!map.has(g)) map.set(g, [])
    map.get(g)!.push(v)
  }
  if (!map.size) return null

  const entries = [...map.entries()]
  const data: Data[] = entries.map(([name, vals], i) => ({
    type: 'box',
    name,
    y: vals,
    boxpoints: 'outliers',
    marker: { color: PALETTE[i % PALETTE.length], outliercolor: TEXT },
    line: { color: AXIS, width: 1 },
    fillcolor: '#ffffff',
  })) as Data[]

  return {
    data,
    layout: {
      ...mergeLayout(
        { ...baseLayout('Candidate protein abundance') },
        { title: axisTitle(groupCol) },
        { title: axisTitle(valueCol) },
      ),
      showlegend: false,
    },
  }
}
