/**
 * 平均连锁（UPGMA）层次聚类，用于热图行重排（欧氏距离 + Lance–Williams 平均连锁更新）。
 */

function euclidean(a: number[], b: number[]): number {
  let s = 0
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i]
    s += d * d
  }
  return Math.sqrt(s)
}

export type MergeRecord = { lo: number; hi: number; newId: number; height: number }

export type LinkageTree = {
  /** 热图从上到下的行 = 叶节点原始下标（与输入 rows 下标一致） */
  leafOrder: number[]
  merges: MergeRecord[]
  nLeaves: number
  leftChild: Int32Array
  rightChild: Int32Array
}

/** 平均连锁聚类树；`rows` 为用于聚类的矩阵（与展示矩阵一致）。 */
export function averageLinkageTree(rows: number[][]): LinkageTree {
  const n = rows.length
  if (n === 0) {
    return {
      leafOrder: [],
      merges: [],
      nLeaves: 0,
      leftChild: new Int32Array(0),
      rightChild: new Int32Array(0),
    }
  }
  if (n === 1) {
    const lc = new Int32Array(2)
    const rc = new Int32Array(2)
    lc.fill(-1)
    rc.fill(-1)
    return { leafOrder: [0], merges: [], nLeaves: 1, leftChild: lc, rightChild: rc }
  }

  const MAX = 2 * n
  const D: number[][] = Array.from({ length: MAX }, () => Array(MAX).fill(Number.POSITIVE_INFINITY))
  const active = new Set<number>()
  for (let i = 0; i < n; i++) {
    active.add(i)
    for (let j = 0; j < n; j++) {
      if (i === j) D[i][j] = 0
      else {
        const d = euclidean(rows[i], rows[j])
        D[i][j] = d
        D[j][i] = d
      }
    }
  }

  const size = new Array(MAX).fill(0)
  for (let i = 0; i < n; i++) size[i] = 1

  const leftChild = new Int32Array(MAX).fill(-1)
  const rightChild = new Int32Array(MAX).fill(-1)
  const merges: MergeRecord[] = []

  let nextId = n
  for (let it = 0; it < n - 1; it++) {
    let bi = -1
    let bj = -1
    let best = Number.POSITIVE_INFINITY
    for (const i of active) {
      for (const j of active) {
        if (i >= j) continue
        const d = D[i][j]
        if (d < best) {
          best = d
          bi = i
          bj = j
        }
      }
    }
    if (bi < 0 || bj < 0) break

    const lo = Math.min(bi, bj)
    const hi = Math.max(bi, bj)
    const newId = nextId++
    const ni = size[lo]
    const nj = size[hi]

    for (const k of active) {
      if (k === lo || k === hi) continue
      const val = (ni * D[lo][k] + nj * D[hi][k]) / (ni + nj)
      D[newId][k] = val
      D[k][newId] = val
    }
    D[newId][newId] = 0
    active.delete(lo)
    active.delete(hi)
    active.add(newId)
    size[newId] = ni + nj
    leftChild[newId] = lo
    rightChild[newId] = hi
    merges.push({ lo, hi, newId, height: best })
  }

  const root = 2 * n - 2

  function minLeaf(node: number): number {
    if (node < n) return node
    const a = leftChild[node]
    const b = rightChild[node]
    return Math.min(minLeaf(a), minLeaf(b))
  }

  function collect(node: number): number[] {
    if (node < n) return [node]
    const a = leftChild[node]
    const b = rightChild[node]
    const oa = collect(a)
    const ob = collect(b)
    return minLeaf(a) <= minLeaf(b) ? [...oa, ...ob] : [...ob, ...oa]
  }

  const leafOrder = collect(root)

  return { leafOrder, merges, nLeaves: n, leftChild, rightChild }
}
