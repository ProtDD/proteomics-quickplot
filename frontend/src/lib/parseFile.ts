import type { ParseResult } from 'papaparse'
import Papa from 'papaparse'
import * as XLSX from 'xlsx'
import type { ParsedTable, TableRow } from './tableTypes'

function tableFromPapaResult(res: ParseResult<TableRow>): ParsedTable {
  const cols = (res.meta.fields ?? []).filter(
    (c): c is string => typeof c === 'string' && c.length > 0,
  )
  const rows = (res.data as TableRow[]).filter(
    (row) => row && Object.keys(row).some((k) => row[k] != null && row[k] !== ''),
  )
  return { columns: cols, rows }
}

export function parseCsvString(csv: string): ParsedTable {
  const res = Papa.parse<TableRow>(csv, {
    header: true,
    skipEmptyLines: 'greedy',
    dynamicTyping: true,
  })
  const bad = res.errors.find((e) => e.type !== 'Quotes' && e.type !== 'Delimiter')
  if (bad) throw new Error(bad.message || 'CSV 解析错误')
  return tableFromPapaResult(res)
}

function parseDelimitedFile(file: File, delimiter?: string): Promise<ParsedTable> {
  return new Promise((resolve, reject) => {
    Papa.parse<TableRow>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      dynamicTyping: true,
      ...(delimiter !== undefined ? { delimiter } : {}),
      complete: (res) => {
        try {
          resolve(tableFromPapaResult(res))
        } catch (e) {
          reject(e)
        }
      },
      error: (err) => reject(err),
    })
  })
}

function parseXlsx(file: File): Promise<ParsedTable> {
  return file.arrayBuffer().then((buf) => {
    const wb = XLSX.read(buf, { type: 'array' })
    const name = wb.SheetNames[0]
    if (!name) return { columns: [], rows: [] }
    const sheet = wb.Sheets[name]
    const json = XLSX.utils.sheet_to_json<TableRow>(sheet, {
      defval: null,
      raw: true,
    })
    const columns = json.length ? Object.keys(json[0]) : []
    return { columns, rows: json }
  })
}

export async function parseTableFile(file: File): Promise<ParsedTable> {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) return parseXlsx(file)
  if (lower.endsWith('.tsv')) return parseDelimitedFile(file, '\t')
  // .txt 常为制表符或逗号分隔，交由 Papa 自动识别
  if (lower.endsWith('.txt')) return parseDelimitedFile(file, '')
  return parseDelimitedFile(file, ',')
}

/** 从站点根路径 `public/samples/` 下加载 CSV（受 `base` 影响时使用 import.meta.env.BASE_URL）。 */
export async function fetchSampleTable(file: string): Promise<ParsedTable> {
  const base = import.meta.env.BASE_URL
  const prefix = base.endsWith('/') ? base : `${base}/`
  const url = `${prefix}samples/${file}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`无法加载示例 (${res.status})`)
  const text = await res.text()
  return parseCsvString(text)
}
