export type Cell = string | number | boolean | null | undefined

export type TableRow = Record<string, Cell>

export interface ParsedTable {
  columns: string[]
  rows: TableRow[]
}
