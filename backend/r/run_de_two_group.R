#!/usr/bin/env Rscript
# 两组差异表达：与 Python de_two_group 及 01-deps-volcano-upgrate.R 流程对齐。
# 依赖：jsonlite（install.packages("jsonlite")）
# 用法：Rscript run_de_two_group.R <config.json>
# config 字段：expr_path, group_path, sample_col, group_col, feature_id_col,
#            reference_group, min_idf, min_idp, test_method, min_fc_linear,
#            classify_p_cutoff, classify_use_fdr

if (!requireNamespace("jsonlite", quietly = TRUE)) {
  writeLines("{\"error\":\"需要安装 R 包 jsonlite：install.packages(\\\"jsonlite\\\")\"}", stdout())
  quit(status = 1)
}

err_json <- function(msg) {
  cat(jsonlite::toJSON(list(error = msg), auto_unbox = TRUE, null = "null"), "\n", sep = "")
  quit(status = 1)
}

args <- commandArgs(trailingOnly = TRUE)
if (length(args) < 1) err_json("缺少参数：config.json 路径")
cfg_path <- args[[1]]
if (!file.exists(cfg_path)) err_json(paste0("配置文件不存在: ", cfg_path))

cfg <- tryCatch(jsonlite::fromJSON(cfg_path, simplifyVector = TRUE),
                error = function(e) err_json(paste0("解析 config.json 失败: ", e$message)))

read_table <- function(path) {
  low <- tolower(path)
  if (grepl("\\.(xlsx|xls)$", low)) {
    if (!requireNamespace("readxl", quietly = TRUE)) {
      err_json("读取 Excel 需要 R 包 readxl：install.packages(\"readxl\")")
    }
    as.data.frame(readxl::read_excel(path))
  } else {
    sep <- if (grepl("\\.tsv$", low)) "\t" else if (grepl("\\.csv$", low)) "," else NULL
    read.csv(path, sep = sep, check.names = FALSE, stringsAsFactors = FALSE,
             fileEncoding = "UTF-8", na.strings = c("", "NA"))
  }
}

benjamini_hochberg <- function(p) {
  p <- as.numeric(p)
  n <- length(p)
  if (n == 0) return(p)
  o <- order(p)
  ps <- p[o]
  rk <- seq_len(n)
  raw <- ps * n / rk
  adj <- rev(cummin(rev(raw)))
  out <- rep(NA_real_, n)
  out[o] <- pmin(pmax(adj, 0), 1)
  out
}

safe_num <- function(x) suppressWarnings(as.numeric(x))

det_block <- function(rowv, idx1, idx2) {
  g1 <- rowv[idx1]
  g2 <- rowv[idx2]
  g1 <- g1[is.finite(g1)]
  g2 <- g2[is.finite(g2)]
  n1 <- length(g1)
  n2 <- length(g2)
  idf1 <- sum(g1 > 0, na.rm = TRUE)
  idf2 <- sum(g2 > 0, na.rm = TRUE)
  idp1 <- if (n1 > 0) idf1 / n1 else 0
  idp2 <- if (n2 > 0) idf2 / n2 else 0
  nz1 <- if (idf1 > 0) mean(g1[g1 > 0], na.rm = TRUE) else NA_real_
  nz2 <- if (idf2 > 0) mean(g2[g2 > 0], na.rm = TRUE) else NA_real_
  list(idp1 = idp1, idp2 = idp2, idf1 = idf1, idf2 = idf2, nz1 = nz1, nz2 = nz2)
}

de_one <- function(rowv, idx1, idx2, method) {
  x1 <- rowv[idx1]
  x2 <- rowv[idx2]
  x1 <- x1[is.finite(x1)]
  x2 <- x2[is.finite(x2)]
  x1p <- x1[x1 > 0]
  x2p <- x2[x2 > 0]
  m1 <- if (length(x1p)) mean(x1p) else NA_real_
  m2 <- if (length(x2p)) mean(x2p) else NA_real_
  if (!is.finite(m1) || !is.finite(m2) || m1 <= 0 || m2 <= 0) {
    return(list(p = 1, log2fc = NA_real_))
  }
  log2fc <- log2(m2 / m1)
  if (length(x1p) < 1 || length(x2p) < 1) return(list(p = 1, log2fc = log2fc))
  if (identical(method, "wilcox")) {
    if (length(x1p) == 1 && length(x2p) == 1) return(list(p = 1, log2fc = log2fc))
    wt <- tryCatch(suppressWarnings(wilcox.test(x1p, x2p, alternative = "two.sided")),
                   error = function(e) NULL)
    pv <- if (is.null(wt) || !is.finite(wt$p.value)) 1 else min(1, max(0, as.numeric(wt$p.value)))
    return(list(p = pv, log2fc = log2fc))
  }
  # ttest on log2 positives
  if (length(x1p) < 2 || length(x2p) < 2) return(list(p = 1, log2fc = log2fc))
  tt <- tryCatch(suppressWarnings(t.test(log2(x2p), log2(x1p), alternative = "two.sided", var.equal = FALSE)),
                 error = function(e) NULL)
  pv <- if (is.null(tt) || !is.finite(tt$p.value)) 1 else min(1, max(0, as.numeric(tt$p.value)))
  list(p = pv, log2fc = log2fc)
}

classify_de <- function(log2fc, adjP, rawP, fc_thresh_log2, min_p, use_fdr) {
  puse <- if (isTRUE(use_fdr)) adjP else rawP
  if (!is.finite(log2fc) || !is.finite(puse)) return("NS")
  if (puse < min_p && log2fc >= fc_thresh_log2) return("UP")
  if (puse < min_p && log2fc <= -fc_thresh_log2) return("DN")
  "NS"
}

# --- main ---
tryCatch({
  expr_path <- cfg$expr_path
  group_path <- cfg$group_path
  sample_col <- cfg$sample_col
  group_col <- cfg$group_col
  feat_in <- cfg$feature_id_col
  ref_in <- cfg$reference_group
  min_idf <- as.integer(cfg$min_idf)
  min_idp <- as.numeric(cfg$min_idp)
  test_method <- tolower(as.character(cfg$test_method))
  min_fc_linear <- as.numeric(cfg$min_fc_linear)
  classify_p_cutoff <- as.numeric(cfg$classify_p_cutoff)
  classify_use_fdr <- isTRUE(cfg$classify_use_fdr) || cfg$classify_use_fdr %in% c("true", "1", "yes", "on")

  if (!test_method %in% c("wilcox", "ttest")) stop("test_method 须为 wilcox 或 ttest")

  df <- read_table(expr_path)
  if (ncol(df) < 3) stop("表达矩阵至少需要 1 列特征 ID 与 2 个样本列。")

  fi <- as.character(feat_in)
  if (nzchar(fi) && fi %in% names(df)) {
    feat_col <- fi
    mat <- df[, setdiff(names(df), feat_col), drop = FALSE]
  } else {
    feat_col <- as.character(names(df)[[1]])
    mat <- df[, -1, drop = FALSE]
  }
  for (cn in names(mat)) mat[[cn]] <- safe_num(mat[[cn]])
  feature_ids <- as.character(df[[feat_col]])

  gdf <- read_table(group_path)
  if (!sample_col %in% names(gdf)) stop(paste0("分组文件中找不到样本列「", sample_col, "」"))
  if (!group_col %in% names(gdf)) stop(paste0("分组文件中找不到分组列「", group_col, "」"))

  gsub <- gdf[, c(sample_col, group_col), drop = FALSE]
  gsub[[sample_col]] <- trimws(as.character(gsub[[sample_col]]))
  gsub[[group_col]] <- trimws(as.character(gsub[[group_col]]))
  gsub <- gsub[!is.na(gsub[[sample_col]]) & gsub[[sample_col]] != "" &
               !is.na(gsub[[group_col]]) & gsub[[group_col]] != "", , drop = FALSE]
  mapping <- stats::setNames(gsub[[group_col]], gsub[[sample_col]])

  sample_cols <- names(mat)
  present <- sample_cols[sample_cols %in% names(mapping)]
  if (length(present) < 4) stop("表达矩阵列名与分组表样本名的交集过少（至少需 4 个匹配样本）。")

  groups_list <- unname(mapping[present])
  uniq <- sort(unique(groups_list))
  if (length(uniq) != 2) stop(paste0("分组列中必须恰好包含 2 个不同分组，当前为：", paste(uniq, collapse = ", ")))

  ri <- trimws(as.character(ref_in))
  if (nzchar(ri)) {
    if (!ri %in% uniq) {
      stop(paste0("参考组「", ri, "」不在分组中：", paste(uniq, collapse = ", ")))
    }
    g1 <- ri
  } else {
    g1 <- uniq[[1]]
  }
  g2 <- if (uniq[[1]] == g1) uniq[[2]] else uniq[[1]]

  idx_g1 <- which(groups_list == g1)
  idx_g2 <- which(groups_list == g2)
  if (length(idx_g1) < 2 || length(idx_g2) < 2) {
    stop(sprintf("每组至少需要 2 个样本；参考组「%s」=%d，比较组「%s」=%d", g1, length(idx_g1), g2, length(idx_g2)))
  }

  X <- as.matrix(mat[, present, drop = FALSE])
  mode(X) <- "numeric"
  n_in <- nrow(X)

  if (min_idf < 0) stop("min_idf 须为非负整数")
  if (min_idp < 0 || min_idp > 1) stop("min_idp 须在 [0,1] 内")

  idp1_all <- idp2_all <- nz1_all <- nz2_all <- rep(NA_real_, n_in)
  idf1_all <- idf2_all <- integer(n_in)
  keep_mask <- rep(FALSE, n_in)
  for (i in seq_len(n_in)) {
    rowv <- as.numeric(X[i, ])
    db <- det_block(rowv, idx_g1, idx_g2)
    idp1_all[i] <- db$idp1
    idp2_all[i] <- db$idp2
    idf1_all[i] <- db$idf1
    idf2_all[i] <- db$idf2
    nz1_all[i] <- db$nz1
    nz2_all[i] <- db$nz2
    if (db$idf1 > min_idf && db$idf2 > min_idf && db$idp1 > min_idp && db$idp2 > min_idp) keep_mask[i] <- TRUE
  }

  n_keep <- sum(keep_mask)
  if (n_keep == 0) stop("没有蛋白通过检出筛选。请放宽 min_idf / min_idp。")

  fc_thresh_log2 <- if (min_fc_linear > 0) log2(min_fc_linear) else 0

  kept_idx <- which(keep_mask)
  pvals <- numeric(length(kept_idx))
  log2fcs <- numeric(length(kept_idx))
  kept_ids <- character(length(kept_idx))
  for (j in seq_along(kept_idx)) {
    i <- kept_idx[j]
    rowv <- as.numeric(X[i, ])
    res <- de_one(rowv, idx_g1, idx_g2, test_method)
    pvals[j] <- res$p
    log2fcs[j] <- res$log2fc
    kept_ids[j] <- feature_ids[i]
  }

  adj <- benjamini_hochberg(pvals)

  rows_named <- lapply(seq_along(kept_idx), function(j) {
    i_orig <- kept_idx[j]
    lfc <- log2fcs[j]
    pv <- pvals[j]
    ap <- adj[j]
    if (!is.finite(ap)) ap <- 1
    st <- classify_de(lfc, ap, pv, fc_thresh_log2, classify_p_cutoff, classify_use_fdr)
    nz1v <- nz1_all[i_orig]
    nz2v <- nz2_all[i_orig]
    out <- list(
      protein_id = kept_ids[j],
      log2FC = if (is.finite(lfc)) round(lfc, 6) else NULL,
      pvalue = if (pv < 1) round(pv, 10) else 1,
      adjP = if (ap < 1) round(ap, 10) else 1
    )
    out[[paste0("nonzeroMean_", g1)]] <- if (is.finite(nz1v)) round(nz1v, 6) else NULL
    out[[paste0("nonzeroMean_", g2)]] <- if (is.finite(nz2v)) round(nz2v, 6) else NULL
    out[[paste0("IDP_", g1)]] <- round(idp1_all[i_orig], 4)
    out[[paste0("IDP_", g2)]] <- round(idp2_all[i_orig], 4)
    out[[paste0("IDF_", g1)]] <- as.integer(idf1_all[i_orig])
    out[[paste0("IDF_", g2)]] <- as.integer(idf2_all[i_orig])
    out$diff_status <- st
    out
  })

  up <- sum(vapply(rows_named, function(r) identical(r$diff_status, "UP"), logical(1)))
  dn <- sum(vapply(rows_named, function(r) identical(r$diff_status, "DN"), logical(1)))
  ns <- sum(vapply(rows_named, function(r) identical(r$diff_status, "NS"), logical(1)))

  col_order <- c(
    "protein_id", "log2FC", "pvalue", "adjP",
    paste0("nonzeroMean_", g1), paste0("nonzeroMean_", g2),
    paste0("IDP_", g1), paste0("IDP_", g2),
    paste0("IDF_", g1), paste0("IDF_", g2),
    "diff_status"
  )

  result <- list(
    table = list(columns = col_order, rows = rows_named),
    meta = list(
      pipeline = "R 原生实现：检出 → 筛选 → wilcox/t.test → p.adjust(BH) → 分类（与 Python 接口一致）",
      r_reference_script = "proteomics-quickplot/backend/r/run_de_two_group.R",
      compute_engine = "r",
      feature_id_column = feat_col,
      reference_group = g1,
      comparison_group = g2,
      log2FC_definition = sprintf("log2(mean(正值|%s) / mean(正值|%s))", g2, g1),
      test_method = test_method,
      min_idf = min_idf,
      min_idp = min_idp,
      min_fc_linear = min_fc_linear,
      classify_p_cutoff = classify_p_cutoff,
      classify_use_fdr = classify_use_fdr,
      n_features_input = n_in,
      n_features_after_detection = as.integer(n_keep),
      diff_status_counts = list(UP = up, DN = dn, NS = ns),
      samples_used = present,
      n_reference = length(idx_g1),
      n_comparison = length(idx_g2)
    )
  )

  cat(jsonlite::toJSON(result, auto_unbox = TRUE, null = "null", digits = NA), "\n", sep = "")
}, error = function(e) {
  err_json(conditionMessage(e))
})
