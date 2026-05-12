import type { ParsedTable } from './tableTypes'

export type DeTwoGroupMeta = {
  pipeline?: string
  r_reference_script?: string
  /** 后端实际使用的计算引擎：`python` | `r` */
  compute_engine?: string
  feature_id_column: string
  reference_group: string
  comparison_group: string
  log2FC_definition: string
  test_method?: string
  min_idf?: number
  min_idp?: number
  min_fc_linear?: number
  classify_p_cutoff?: number
  classify_use_fdr?: boolean
  n_features_input?: number
  n_features_after_detection?: number
  diff_status_counts?: { UP: number; DN: number; NS: number }
  /** @deprecated 保留兼容旧后端 */
  transform?: string
  n_features?: number
  samples_used: string[]
  n_reference: number
  n_comparison: number
}

export type DeTwoGroupResponse = {
  task_id?: string
  table: ParsedTable
  meta: DeTwoGroupMeta
}

function detailMessage(detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) return detail.map((x) => JSON.stringify(x)).join('; ')
  if (detail && typeof detail === 'object' && 'msg' in detail) return String((detail as { msg: unknown }).msg)
  return JSON.stringify(detail)
}

/** 需携带登录 JWT（Bearer）。 */
export async function postDeTwoGroup(formData: FormData, accessToken: string): Promise<DeTwoGroupResponse> {
  const base = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') ?? ''
  const url = `${base}/api/de-two-group`
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: formData,
  })
  const data: unknown = await res.json().catch(() => ({}))
  if (!res.ok) {
    const d = data && typeof data === 'object' && 'detail' in data ? (data as { detail: unknown }).detail : data
    throw new Error(detailMessage(d) || `请求失败 (${res.status})`)
  }
  return data as DeTwoGroupResponse
}
