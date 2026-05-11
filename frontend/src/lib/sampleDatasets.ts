import type { QuickChartKind } from './plots'

export interface SampleDatasetMeta {
  id: string
  title: string
  /** 简短说明 + 文献/数据背景（示例数值经整理，便于教学） */
  description: string
  file: string
  defaultKind: QuickChartKind
  positiveClass?: string
}

export const SAMPLE_DATASETS: SampleDatasetMeta[] = [
  {
    id: 'histogram',
    title: '直方图',
    description:
      'Log2 LFQ 强度分布；分布形态与标记定量蛋白质组常见质控图一致（量级参考 Cox & Mann, Nat Biotechnol 2008; Geiger et al., Science 2012 等全蛋白质组研究中的强度范围）。',
    file: 'histogram.csv',
    defaultKind: 'histogram',
  },
  {
    id: 'pca',
    title: 'PCA',
    description:
      'PCA 得分示意：分组分离模式参考血浆/血清蛋白质组大队列中的批次与生物学分组（如 Lehallier et al., Nat Med 2019 衰老血浆蛋白组图谱中的 PCA 呈现方式）。',
    file: 'pca_scores.csv',
    defaultKind: 'pca',
  },
  {
    id: 'plsda',
    title: 'PLS-DA',
    description:
      'PLS-DA 得分示意：用于组间判别时常与代谢组/蛋白组标志物研究联用（展示风格参考 Wold et al. PLS 在组学中的经典应用）。',
    file: 'plsda_scores.csv',
    defaultKind: 'plsda',
  },
  {
    id: 'volcano',
    title: '火山图',
    description:
      '≥520 条蛋白质编码基因（HGNC 常见符号 + 合成 TSYN 编号）；log2FC 与 P 值由固定种子模拟，量级参考大队列差异蛋白组学（如肿瘤 vs 癌旁 TMT/label-free 补充表）。出图风格为 Cell 系期刊常用配色与线宽。',
    file: 'volcano.csv',
    defaultKind: 'volcano',
  },
  {
    id: 'enrichment_bubble',
    title: '富集气泡图',
    description:
      'GO 条目为 Gene Ontology 真实 ID 与术语；Count / GeneRatio / p.adjust 结构符合 clusterProfiler / g:Profiler 等工具输出形式，数值为示意性富集结果。',
    file: 'go_enrichment.csv',
    defaultKind: 'enrichment_bubble',
  },
  {
    id: 'enrichment_bar',
    title: '富集柱形图',
    description: '与气泡图同一套 GO 富集示例；条形图样式参考 Cell / Cell Reports 等附图常用版式。',
    file: 'go_enrichment.csv',
    defaultKind: 'enrichment_bar',
  },
  {
    id: 'roc_score',
    title: 'ROC（分数）',
    description:
      '≥100 例个体：对照与病例的复合风险分数（固定种子模拟，AUC≈0.9）；出图含 AUC、Youden 最佳点及对应分数 cutoff。',
    file: 'roc_score.csv',
    defaultKind: 'roc_score',
    positiveClass: '1',
  },
  {
    id: 'boxplot',
    title: '箱线图',
    description:
      '候选蛋白在病理分期中的表达：分组设计参考肿瘤分期（癌旁 / II 期 / III 期）与组织蛋白质组箱线图呈现（量级参考同类 IHC / MS 论文附图）。',
    file: 'boxplot_long.csv',
    defaultKind: 'boxplot',
  },
]
