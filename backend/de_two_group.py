"""两组差异表达，对齐 R 脚本 `01-deps-volcano-upgrate.R` 流程。

步骤：原始矩阵 → 检出统计（IDP/IDF/非零均值）→ 按检出筛行 →
Wilcoxon 或 t 检验（仅用各组 **>0** 的观测；t 检验在 log2 空间）→
log2FC = log2(mean(g2 正值) / mean(g1 正值)) → BH(FDR) → 合并检出列 → Diff_status。
"""

from __future__ import annotations

import io
from typing import Any, Literal

import numpy as np
import pandas as pd
from scipy.stats import ranksums, ttest_ind

TestMethod = Literal["wilcox", "ttest"]


def benjamini_hochberg(pvalues: np.ndarray) -> np.ndarray:
    p = np.asarray(pvalues, dtype=np.float64)
    n = len(p)
    if n == 0:
        return p
    order = np.argsort(p)
    p_sorted = p[order]
    ranks = np.arange(1, n + 1, dtype=np.float64)
    raw = p_sorted * n / ranks
    adjusted = np.minimum.accumulate(raw[::-1])[::-1]
    out = np.empty(n, dtype=np.float64)
    out[order] = np.clip(adjusted, 0.0, 1.0)
    return out


def read_table_bytes(content: bytes, filename: str) -> pd.DataFrame:
    bio = io.BytesIO(content)
    low = filename.lower()
    if low.endswith((".xlsx", ".xls")):
        return pd.read_excel(bio)
    sep: str | None = None
    if low.endswith(".tsv"):
        sep = "\t"
    elif low.endswith(".csv"):
        sep = ","
    return pd.read_csv(
        bio,
        sep=sep,
        engine="python" if sep is None else "c",
        encoding="utf-8-sig",
    )


def _detection_block(
    row: np.ndarray,
    idx_g1: list[int],
    idx_g2: list[int],
) -> tuple[float, float, int, int, float, float]:
    """单行：IDP/IDF/非零均值（与 R calc_detection_stats 一致，>0 判定检出）。"""
    g1 = row[idx_g1]
    g2 = row[idx_g2]
    g1 = g1[np.isfinite(g1)]
    g2 = g2[np.isfinite(g2)]
    n1, n2 = len(g1), len(g2)
    det1 = g1 > 0
    det2 = g2 > 0
    idf1 = int(np.sum(det1))
    idf2 = int(np.sum(det2))
    idp1 = float(idf1 / n1) if n1 else 0.0
    idp2 = float(idf2 / n2) if n2 else 0.0
    nz1 = float(np.mean(g1[det1])) if idf1 else float("nan")
    nz2 = float(np.mean(g2[det2])) if idf2 else float("nan")
    return idp1, idp2, idf1, idf2, nz1, nz2


def _de_one_row(
    row: np.ndarray,
    idx_g1: list[int],
    idx_g2: list[int],
    method: TestMethod,
) -> tuple[float, float]:
    """返回 (pvalue, log2FC)；log2FC = log2(mean_pos_g2/mean_pos_g1)，与 R perform_de_analysis 一致。"""
    x_g1 = row[idx_g1]
    x_g2 = row[idx_g2]
    x_g1 = x_g1[np.isfinite(x_g1)]
    x_g2 = x_g2[np.isfinite(x_g2)]
    x_g1 = x_g1[x_g1 > 0]
    x_g2 = x_g2[x_g2 > 0]
    m1 = float(np.mean(x_g1)) if x_g1.size else float("nan")
    m2 = float(np.mean(x_g2)) if x_g2.size else float("nan")
    if not np.isfinite(m1) or not np.isfinite(m2) or m1 <= 0 or m2 <= 0:
        return 1.0, float("nan")
    log2fc = float(np.log2(m2 / m1))
    if x_g1.size < 1 or x_g2.size < 1:
        return 1.0, log2fc
    if method == "wilcox":
        if x_g1.size == 1 and x_g2.size == 1:
            return 1.0, log2fc
        try:
            _, pv = ranksums(x_g1, x_g2)
            pv = float(pv) if np.isfinite(pv) else 1.0
        except Exception:  # noqa: BLE001
            pv = 1.0
        return max(0.0, min(1.0, pv)), log2fc
    # t 检验：对正值取 log2（R: t.test(log2(x_g1), log2(x_g2))）
    log_x1 = np.log2(x_g1)
    log_x2 = np.log2(x_g2)
    if log_x1.size < 2 or log_x2.size < 2:
        return 1.0, log2fc
    try:
        res = ttest_ind(log_x2, log_x1, equal_var=False, nan_policy="omit")
        pv = float(res.pvalue)
        if not np.isfinite(pv) or pv < 0:
            pv = 1.0
    except Exception:  # noqa: BLE001
        pv = 1.0
    return max(0.0, min(1.0, pv)), log2fc


def _classify(
    log2fc: float,
    adj_p: float,
    raw_p: float,
    fc_thresh_log2: float,
    min_p: float,
    use_fdr: bool,
) -> str:
    p_use = adj_p if use_fdr else raw_p
    if not np.isfinite(log2fc) or not np.isfinite(p_use):
        return "NS"
    if p_use < min_p and log2fc >= fc_thresh_log2:
        return "UP"
    if p_use < min_p and log2fc <= -fc_thresh_log2:
        return "DN"
    return "NS"


def run_de_two_group(
    expr_bytes: bytes,
    group_bytes: bytes,
    expr_filename: str,
    group_filename: str,
    feature_id_col: str | None,
    sample_col: str,
    group_col: str,
    reference_group: str | None,
    *,
    min_idf: int = 3,
    min_idp: float = 0.1,
    test_method: TestMethod = "wilcox",
    min_fc_linear: float = 1.5,
    classify_p_cutoff: float = 0.05,
    classify_use_fdr: bool = True,
) -> dict[str, Any]:
    df = read_table_bytes(expr_bytes, expr_filename)
    if df.shape[1] < 3:
        raise ValueError("表达矩阵至少需要 1 列特征 ID 与 2 个样本列。")

    if feature_id_col and feature_id_col in df.columns:
        feat_col = feature_id_col
        mat = df.drop(columns=[feat_col])
    else:
        feat_col = str(df.columns[0])
        mat = df.iloc[:, 1:].copy()

    mat.columns = mat.columns.astype(str)
    for c in mat.columns:
        mat[c] = pd.to_numeric(mat[c], errors="coerce")

    feature_ids = df[feat_col].astype(str).tolist()
    sample_cols = list(mat.columns)

    gdf = read_table_bytes(group_bytes, group_filename)
    if sample_col not in gdf.columns:
        raise ValueError(f"分组文件中找不到样本列「{sample_col}」。")
    if group_col not in gdf.columns:
        raise ValueError(f"分组文件中找不到分组列「{group_col}」。")

    gsub = gdf[[sample_col, group_col]].copy()
    gsub[sample_col] = gsub[sample_col].astype(str).str.strip()
    gsub[group_col] = gsub[group_col].astype(str).str.strip()
    gsub = gsub.dropna(subset=[sample_col, group_col])
    mapping = dict(zip(gsub[sample_col], gsub[group_col]))

    present = [c for c in sample_cols if c in mapping]
    if len(present) < 4:
        raise ValueError(
            "表达矩阵列名与分组表样本名的交集过少（至少需 4 个匹配样本以支持两组分析）。"
        )

    groups_list = [mapping[c] for c in present]
    uniq = sorted(set(groups_list))
    if len(uniq) != 2:
        raise ValueError(f"分组列中必须恰好包含 2 个不同分组，当前为：{uniq}。")

    if reference_group and reference_group.strip():
        g1 = reference_group.strip()
        if g1 not in uniq:
            raise ValueError(f"参考组「{g1}」不在分组中：{uniq}。")
    else:
        g1 = uniq[0]

    g2 = uniq[1] if uniq[0] == g1 else uniq[0]

    idx_g1 = [j for j, g in enumerate(groups_list) if g == g1]
    idx_g2 = [j for j, g in enumerate(groups_list) if g == g2]
    if len(idx_g1) < 2 or len(idx_g2) < 2:
        raise ValueError(
            f"每组至少需要 2 个样本；当前参考组「{g1}」={len(idx_g1)}，比较组「{g2}」={len(idx_g2)}。"
        )

    X = mat[present].to_numpy(dtype=np.float64)
    n_in = X.shape[0]

    if min_idf < 0:
        raise ValueError("min_idf 须为非负整数。")
    if not (0.0 <= min_idp <= 1.0):
        raise ValueError("min_idp 须在 [0,1] 内。")

    # 与 R filter_by_detection：idf[,k] > min_idf 且 idp[,k] > min_idp（两列均满足）
    keep_mask = np.zeros(n_in, dtype=bool)
    idp1_all = np.empty(n_in)
    idp2_all = np.empty(n_in)
    idf1_all = np.empty(n_in, dtype=np.int32)
    idf2_all = np.empty(n_in, dtype=np.int32)
    nz1_all = np.empty(n_in)
    nz2_all = np.empty(n_in)

    for i in range(n_in):
        idp1, idp2, idf1, idf2, nz1, nz2 = _detection_block(X[i], idx_g1, idx_g2)
        idp1_all[i] = idp1
        idp2_all[i] = idp2
        idf1_all[i] = idf1
        idf2_all[i] = idf2
        nz1_all[i] = nz1
        nz2_all[i] = nz2
        if idf1 > min_idf and idf2 > min_idf and idp1 > min_idp and idp2 > min_idp:
            keep_mask[i] = True

    n_keep = int(np.sum(keep_mask))
    if n_keep == 0:
        raise ValueError(
            "没有蛋白通过检出筛选。请放宽 min_idf / min_idp，或检查表达矩阵是否以 0 表示未检出。"
        )

    fc_thresh_log2 = float(np.log2(min_fc_linear)) if min_fc_linear > 0 else 0.0

    pvals: list[float] = []
    log2fcs: list[float] = []
    kept_ids: list[str] = []
    kept_idx: list[int] = []

    for i in range(n_in):
        if not keep_mask[i]:
            continue
        pv, lfc = _de_one_row(X[i], idx_g1, idx_g2, test_method)
        pvals.append(pv)
        log2fcs.append(lfc)
        kept_ids.append(feature_ids[i])
        kept_idx.append(i)

    p_arr = np.array(pvals, dtype=np.float64)
    adj = benjamini_hochberg(p_arr)

    rows: list[dict[str, Any]] = []
    up = dn = ns = 0
    for j, i_orig in enumerate(kept_idx):
        lfc = log2fcs[j]
        pv = float(p_arr[j])
        ap = float(adj[j]) if np.isfinite(adj[j]) else 1.0
        st = _classify(lfc, ap, pv, fc_thresh_log2, classify_p_cutoff, classify_use_fdr)
        if st == "UP":
            up += 1
        elif st == "DN":
            dn += 1
        else:
            ns += 1
        rows.append(
            {
                "protein_id": kept_ids[j],
                "log2FC": None if not np.isfinite(lfc) else round(lfc, 6),
                "pvalue": round(pv, 10) if pv < 1 else 1.0,
                "adjP": round(ap, 10) if ap < 1 else 1.0,
                f"nonzeroMean_{g1}": None
                if not np.isfinite(nz1_all[i_orig])
                else round(float(nz1_all[i_orig]), 6),
                f"nonzeroMean_{g2}": None
                if not np.isfinite(nz2_all[i_orig])
                else round(float(nz2_all[i_orig]), 6),
                f"IDP_{g1}": round(float(idp1_all[i_orig]), 4),
                f"IDP_{g2}": round(float(idp2_all[i_orig]), 4),
                f"IDF_{g1}": int(idf1_all[i_orig]),
                f"IDF_{g2}": int(idf2_all[i_orig]),
                "diff_status": st,
            }
        )

    col_order = [
        "protein_id",
        "log2FC",
        "pvalue",
        "adjP",
        f"nonzeroMean_{g1}",
        f"nonzeroMean_{g2}",
        f"IDP_{g1}",
        f"IDP_{g2}",
        f"IDF_{g1}",
        f"IDF_{g2}",
        "diff_status",
    ]

    return {
        "table": {"columns": col_order, "rows": rows},
        "meta": {
            "pipeline": "Python（scipy）：对齐 R calc_detection_stats → filter_by_detection → perform_de_analysis → BH → classify_de",
            "r_reference_script": "r-demo/Differential Expression Analysis/01-deps-volcano-upgrate.R",
            "compute_engine": "python",
            "feature_id_column": feat_col,
            "reference_group": g1,
            "comparison_group": g2,
            "log2FC_definition": f"log2(mean(正值|{g2}) / mean(正值|{g1}))",
            "test_method": test_method,
            "min_idf": min_idf,
            "min_idp": min_idp,
            "min_fc_linear": min_fc_linear,
            "classify_p_cutoff": classify_p_cutoff,
            "classify_use_fdr": classify_use_fdr,
            "n_features_input": n_in,
            "n_features_after_detection": n_keep,
            "diff_status_counts": {"UP": up, "DN": dn, "NS": ns},
            "samples_used": present,
            "n_reference": len(idx_g1),
            "n_comparison": len(idx_g2),
        },
    }
