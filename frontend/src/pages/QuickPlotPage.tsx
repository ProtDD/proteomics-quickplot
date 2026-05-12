import { DownloadOutlined, ExperimentOutlined, InboxOutlined, LineChartOutlined } from '@ant-design/icons'
import type { UploadProps } from 'antd'
import {
  Alert,
  Button,
  Card,
  Col,
  Collapse,
  Divider,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Space,
  Spin,
  Table,
  Tooltip,
  Typography,
  Upload,
  message,
} from 'antd'
import { Component, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Plot } from '../lib/plotlyComponent'
import {
  guessBoxplotColumns,
  guessEnrichmentColumns,
  guessScoreColumns,
  guessVolcanoColumns,
} from '../lib/columnUtils'
import { downloadPlotPdf, downloadPlotPng, downloadPlotTiff } from '../lib/plotExport'
import { fetchSampleTable, parseTableFile } from '../lib/parseFile'
import { SAMPLE_DATASETS, type SampleDatasetMeta } from '../lib/sampleDatasets'
import type { ParsedTable } from '../lib/tableTypes'
import {
  type QuickChartKind,
  buildBoxplot,
  buildEnrichmentBar,
  buildEnrichmentBubble,
  buildHistogram,
  buildRocFromScore,
  buildScatterQC,
  buildVolcano,
} from '../lib/plots'

const { Dragger } = Upload
const { Text, Paragraph, Link } = Typography

function sampleFileUrl(file: string): string {
  const base = import.meta.env.BASE_URL
  const prefix = base.endsWith('/') ? base : `${base}/`
  return `${prefix}samples/${encodeURIComponent(file)}`
}

const CHART_OPTIONS: { value: QuickChartKind; label: string; group: string }[] = [
  { group: '1. 预处理与概况', value: 'histogram', label: '直方图（单变量分布）' },
  { group: '2. 质控与样本关系', value: 'pca', label: 'PCA 得分图' },
  { group: '2. 质控与样本关系', value: 'plsda', label: 'PLS-DA 得分图' },
  { group: '3. 差异分析', value: 'volcano', label: '火山图' },
  { group: '4. 功能富集', value: 'enrichment_bubble', label: '富集气泡图' },
  { group: '4. 功能富集', value: 'enrichment_bar', label: '富集柱形图' },
  { group: '5. 标志物', value: 'roc_score', label: 'ROC（分数）' },
  { group: '5. 标志物', value: 'boxplot', label: '箱线图（长表）' },
]

const MAX_PREVIEW = 12
const SAMPLE_PREVIEW_ROWS = 6
/** 图表外壳：随视口高度在区间内变化，兼顾大屏与笔记本 */
const PLOT_SHELL_HEIGHT = 'min(840px, max(360px, 58vh))'
/** 最大宽度：宽屏上 PCA/散点不致过扁；与高度搭配更接近期刊附图比例 */
const PLOT_SHELL_MAX_WIDTH = 680
/** 富集气泡/柱形、ROC 等横向标签多，壳体放宽 */
const PLOT_SHELL_MAX_WIDTH_WIDE = 960

function plotShellMaxWidthForKind(chartKind: QuickChartKind): number {
  if (chartKind === 'enrichment_bubble' || chartKind === 'enrichment_bar' || chartKind === 'roc_score') {
    return PLOT_SHELL_MAX_WIDTH_WIDE
  }
  return PLOT_SHELL_MAX_WIDTH
}
const PLOT_MEASURE_DEBOUNCE_MS = 64
const WARN_BYTES = 12 * 1024 * 1024

type PlotBoundaryProps = {
  resetKey: number
  children: ReactNode
}

class PlotBoundary extends Component<PlotBoundaryProps, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidUpdate(prevProps: PlotBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  render() {
    if (this.state.error) {
      return (
        <Alert
          type="error"
          showIcon
          message="图表渲染失败"
          description={this.state.error.message}
        />
      )
    }
    return this.props.children
  }
}

export default function QuickPlotPage() {
  const [table, setTable] = useState<ParsedTable | null>(null)
  const [parsing, setParsing] = useState(false)
  /** 示例数据加载后需用户点击「画图」才渲染；本地上传为 false */
  const [sampleAwaitingDraw, setSampleAwaitingDraw] = useState(false)
  /** 示例「画图」后延迟挂载 Plotly，避免预览卡片卸载与图表初始化竞态导致白屏 */
  const [plotDomReady, setPlotDomReady] = useState(true)
  const [plotInstanceKey, setPlotInstanceKey] = useState(0)
  const plotMountTimersRef = useRef<number[]>([])
  const plotlyGdRef = useRef<HTMLElement | null>(null)
  const plotPanelRef = useRef<HTMLDivElement>(null)
  const [plotPanelPx, setPlotPanelPx] = useState<{ w: number; h: number } | null>(null)
  const plotResizeDebounceRef = useRef<number>(0)
  const [plotlyExportReady, setPlotlyExportReady] = useState(false)
  const [exportBusy, setExportBusy] = useState<'png' | 'pdf' | 'tiff' | null>(null)
  const [kind, setKind] = useState<QuickChartKind>('volcano')

  const [histCol, setHistCol] = useState('')
  const [histBins, setHistBins] = useState(40)

  const [qx, setQx] = useState('')
  const [qy, setQy] = useState('')
  const [qGroup, setQGroup] = useState<string | undefined>(undefined)
  const [qSample, setQSample] = useState<string | undefined>(undefined)

  const [fcCol, setFcCol] = useState('')
  const [pCol, setPCol] = useState('')
  const [labelCol, setLabelCol] = useState<string | undefined>(undefined)
  const [pCutoff, setPCutoff] = useState(0.05)
  const [fcCutoff, setFcCutoff] = useState(1)

  const [termCol, setTermCol] = useState('')
  const [enrPCol, setEnrPCol] = useState('')
  const [countCol, setCountCol] = useState<string | undefined>(undefined)
  const [ratioCol, setRatioCol] = useState<string | undefined>(undefined)
  const [topN, setTopN] = useState(25)

  const [scoreCol, setScoreCol] = useState('')
  const [truthCol, setTruthCol] = useState('')
  const [positiveClass, setPositiveClass] = useState('1')

  const [boxGroup, setBoxGroup] = useState('')
  const [boxValue, setBoxValue] = useState('')

  useEffect(() => {
    if (!table) return
    const v = guessVolcanoColumns(table)
    setFcCol(v.log2fc ?? '')
    setPCol(v.pval ?? '')
    setLabelCol(v.label)

    const s = guessScoreColumns(table)
    setQx(s.x ?? '')
    setQy(s.y ?? '')
    setQGroup(s.group)
    setQSample(s.sample)

    const e = guessEnrichmentColumns(table)
    setTermCol(e.term ?? '')
    setEnrPCol(e.pval ?? '')
    setCountCol(e.count)
    setRatioCol(e.ratio)

    const b = guessBoxplotColumns(table)
    setBoxGroup(b.group ?? '')
    setBoxValue(b.value ?? '')

    const numCol = table.columns.find((c) => table.rows.slice(0, 50).some((row) => row[c] != null))
    setHistCol(numCol ?? table.columns[0] ?? '')
    setScoreCol(
      table.columns.find((c) => /prob|score|pred|risk/i.test(c)) ?? numCol ?? '',
    )
    setTruthCol(b.group ?? s.group ?? '')
  }, [table])

  const clearPlotMountTimers = () => {
    plotMountTimersRef.current.forEach((id) => window.clearTimeout(id))
    plotMountTimersRef.current = []
  }

  useEffect(() => () => clearPlotMountTimers(), [])

  const runPlotExport = useCallback(
    async (format: 'png' | 'pdf' | 'tiff') => {
      const gd = plotlyGdRef.current
      if (!gd) {
        message.warning('图表尚未就绪，请稍候再试')
        return
      }
      setExportBusy(format)
      const base = `quickplot-${kind}`
      try {
        if (format === 'png') await downloadPlotPng(gd, base)
        else if (format === 'pdf') await downloadPlotPdf(gd, base)
        else await downloadPlotTiff(gd, base)
        message.success('已开始下载')
      } catch (e) {
        message.error(e instanceof Error ? e.message : '导出失败')
      } finally {
        setExportBusy(null)
      }
    },
    [kind],
  )

  /** 示例流程：结束预览后再挂载图表，给布局一帧时间，避免 Plotly 拿到 0 宽高或已卸载节点 */
  const schedulePlotMountAfterSampleDraw = () => {
    clearPlotMountTimers()
    setPlotDomReady(false)
    const tid = window.setTimeout(() => {
      setPlotDomReady(true)
      setPlotInstanceKey((k) => k + 1)
    }, 80)
    plotMountTimersRef.current.push(tid)
  }

  const columnOptions = useMemo(
    () =>
      (table?.columns ?? []).map((c) => ({
        value: c,
        label: c,
      })),
    [table],
  )

  const plot = useMemo(() => {
    if (!table) return null
    switch (kind) {
      case 'histogram':
        return buildHistogram(table, histCol, histBins)
      case 'pca':
        return buildScatterQC(table, qx, qy, qGroup, qSample, 'PCA 得分图')
      case 'plsda':
        return buildScatterQC(table, qx, qy, qGroup, qSample, 'PLS-DA 得分图')
      case 'volcano':
        return buildVolcano(table, fcCol, pCol, labelCol, pCutoff, fcCutoff)
      case 'enrichment_bubble':
        return buildEnrichmentBubble(table, termCol, enrPCol, countCol, ratioCol, topN)
      case 'enrichment_bar':
        return buildEnrichmentBar(table, termCol, enrPCol, topN)
      case 'roc_score':
        return buildRocFromScore(table, scoreCol, truthCol, positiveClass)
      case 'boxplot':
        return buildBoxplot(table, boxGroup, boxValue)
      default:
        return null
    }
  }, [
    table,
    kind,
    histCol,
    histBins,
    qx,
    qy,
    qGroup,
    qSample,
    fcCol,
    pCol,
    labelCol,
    pCutoff,
    fcCutoff,
    termCol,
    enrPCol,
    countCol,
    ratioCol,
    topN,
    scoreCol,
    truthCol,
    positiveClass,
    boxGroup,
    boxValue,
  ])

  const plotLayoutLive = useMemo(() => {
    if (!plot) return null
    const w = plotPanelPx?.w
    const h = plotPanelPx?.h
    if (w != null && h != null && w >= 120 && h >= 120) {
      return {
        ...plot.layout,
        width: w,
        height: h,
        autosize: false,
      }
    }
    return {
      ...plot.layout,
      autosize: true,
    }
  }, [plot, plotPanelPx])

  const plotShellMaxPx = useMemo(() => plotShellMaxWidthForKind(kind), [kind])

  useEffect(() => {
    setPlotlyExportReady(false)
    plotlyGdRef.current = null
  }, [plotInstanceKey])

  useLayoutEffect(() => {
    if (!plot || !plotDomReady || sampleAwaitingDraw) {
      setPlotPanelPx(null)
      return
    }
    const el = plotPanelRef.current
    if (!el) return

    const readSize = () => {
      const w = Math.floor(el.clientWidth)
      const h = Math.floor(el.clientHeight)
      if (w < 120 || h < 120) return
      setPlotPanelPx((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }))
    }

    const debounced = () => {
      window.clearTimeout(plotResizeDebounceRef.current)
      plotResizeDebounceRef.current = window.setTimeout(() => {
        requestAnimationFrame(readSize)
      }, PLOT_MEASURE_DEBOUNCE_MS)
    }

    readSize()
    const ro = new ResizeObserver(debounced)
    ro.observe(el)
    window.addEventListener('resize', debounced)

    return () => {
      window.clearTimeout(plotResizeDebounceRef.current)
      window.removeEventListener('resize', debounced)
      ro.disconnect()
    }
  }, [plot, plotDomReady, sampleAwaitingDraw, plotInstanceKey])

  const loadSample = async (meta: SampleDatasetMeta) => {
    setParsing(true)
    try {
      const t = await fetchSampleTable(meta.file)
      if (!t.columns.length || !t.rows.length) {
        message.error('示例数据为空。')
        return
      }
      setKind(meta.defaultKind)
      if (meta.positiveClass != null) setPositiveClass(meta.positiveClass)
      clearPlotMountTimers()
      setPlotDomReady(false)
      setTable(t)
      setSampleAwaitingDraw(true)
      message.success(`已加载示例「${meta.title}」：${t.rows.length} 行，请预览数据后点击「画图」。`)
    } catch {
      message.error('示例加载失败，请确认开发服务器已启动且 public/samples 可访问。')
    } finally {
      setParsing(false)
    }
  }

  const uploadProps: UploadProps = {
    name: 'file',
    multiple: false,
    showUploadList: true,
    accept: '.csv,.tsv,.txt,text/csv,text/plain,.xlsx,.xls',
    beforeUpload: (file) => {
      if (file.size > WARN_BYTES) {
        message.warning('文件较大，解析可能稍慢；超大文件建议预先抽样。')
      }
      setParsing(true)
      parseTableFile(file)
        .then((t) => {
          if (!t.columns.length || !t.rows.length) {
            message.error('未解析到有效表格，请检查首行是否为列名。')
            setTable(null)
            setSampleAwaitingDraw(false)
            clearPlotMountTimers()
            setPlotDomReady(true)
            return
          }
          clearPlotMountTimers()
          setPlotDomReady(true)
          setPlotInstanceKey((k) => k + 1)
          setTable(t)
          setSampleAwaitingDraw(false)
          message.success(`已加载 ${t.rows.length} 行 × ${t.columns.length} 列`)
        })
        .catch(() => {
          message.error('解析失败，请确认格式为 CSV / TSV / TXT / Excel。')
          setTable(null)
          setSampleAwaitingDraw(false)
          clearPlotMountTimers()
          setPlotDomReady(true)
        })
        .finally(() => setParsing(false))
      return false
    },
  }

  const previewColumns =
    table?.columns.slice(0, MAX_PREVIEW).map((c) => ({
      title: c,
      dataIndex: c,
      key: c,
      ellipsis: true,
      width: 140,
    })) ?? []

  const samplePreviewColumns =
    table?.columns.map((c) => ({
      title: c,
      dataIndex: c,
      key: c,
      ellipsis: true,
      width: Math.min(180, 40 + c.length * 8),
    })) ?? []

  const previewData = table?.rows.slice(0, 8) ?? []
  const samplePreviewData = table?.rows.slice(0, SAMPLE_PREVIEW_ROWS) ?? []

  const groupedSelect = useMemo(() => {
    const groups = [...new Set(CHART_OPTIONS.map((o) => o.group))]
    return groups.map((g) => ({
      label: g,
      options: CHART_OPTIONS.filter((o) => o.group === g).map((o) => ({
        value: o.value,
        label: o.label,
      })),
    }))
  }, [])

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <div>
        <Text type="secondary">
          Mode 1 · Quick Plot：上传已完成的分析结果表（CSV / TSV / TXT / Excel），选择图表类型并映射列名，浏览器端即时渲染交互式图形。
        </Text>
      </div>

      <Card
        title={
          <Space>
            <ExperimentOutlined />
            示例数据（一键测试作图）
          </Space>
        }
        size="small"
      >
        <Paragraph type="secondary" style={{ marginBottom: 12 }}>
          以下为各图表类型配套的演示 CSV（位于 <code>public/samples/</code>）。点击按钮将加载数据并<strong>先展示前 {SAMPLE_PREVIEW_ROWS} 行</strong>，确认后在预览区点击「画图」生成图表。每个示例均可<strong>下载 CSV</strong> 到本地编辑或再上传。
        </Paragraph>
        <Space wrap size={[16, 12]}>
          {SAMPLE_DATASETS.map((s) => (
            <div
              key={s.id}
              style={{
                display: 'inline-flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 6,
                padding: '4px 0',
              }}
            >
              <Tooltip title={s.description} placement="bottom" styles={{ root: { maxWidth: 400 } }}>
                <Button type="default" disabled={parsing} onClick={() => loadSample(s)}>
                  {s.title}
                </Button>
              </Tooltip>
              <Link href={sampleFileUrl(s.file)} download={s.file}>
                <DownloadOutlined /> {s.file}
              </Link>
            </div>
          ))}
        </Space>
      </Card>

      <Card title="数据上传" size="small">
        <Dragger {...uploadProps} disabled={parsing}>
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">点击或拖拽 CSV / TSV / TXT / Excel 到此处</p>
          <p className="ant-upload-hint">首行需为列名；TXT 与 CSV 支持逗号或制表符分隔（自动识别）；Excel 默认读取第一个工作表。</p>
        </Dragger>
      </Card>

      {table && sampleAwaitingDraw && (
        <Card title={`示例数据预览（前 ${SAMPLE_PREVIEW_ROWS} 行）`} size="small">
          <Paragraph type="secondary" style={{ marginBottom: 12 }}>
            可在下方「图表与参数」中核对或修改列映射与阈值，再点击本卡片下方的「画图」。
          </Paragraph>
          <Table
            size="small"
            scroll={{ x: 'max-content' }}
            pagination={false}
            rowKey={(_, i) => String(i)}
            columns={samplePreviewColumns}
            dataSource={samplePreviewData}
          />
          <div style={{ marginTop: 16 }}>
            <Button
              type="primary"
              size="large"
              icon={<LineChartOutlined />}
              disabled={parsing}
              onClick={() => {
                setSampleAwaitingDraw(false)
                schedulePlotMountAfterSampleDraw()
                message.success('已生成图表，可在下方继续调整参数。')
              }}
            >
              画图
            </Button>
          </div>
        </Card>
      )}

      {table && !sampleAwaitingDraw && (
        <Collapse
          size="small"
          items={[
            {
              key: 'preview',
              label: `数据预览（前 8 行，展示前 ${MAX_PREVIEW} 列）`,
              children: (
                <Table
                  size="small"
                  scroll={{ x: true }}
                  pagination={false}
                  rowKey={(_, i) => String(i)}
                  columns={previewColumns}
                  dataSource={previewData}
                />
              ),
            },
          ]}
        />
      )}

      <Card title="图表与参数" size="small">
        <Form layout="vertical">
          <Form.Item label="图表类型">
            <Select<QuickChartKind>
              value={kind}
              onChange={setKind}
              options={groupedSelect}
              style={{ maxWidth: 420 }}
            />
          </Form.Item>

          {!table && <Paragraph type="warning">请先上传数据表。</Paragraph>}

          {table && kind === 'histogram' && (
            <Row gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item label="数值列">
                  <Select
                    showSearch
                    options={columnOptions}
                    value={histCol || undefined}
                    onChange={setHistCol}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item label="分箱数">
                  <InputNumber min={10} max={200} value={histBins} onChange={(v) => setHistBins(v ?? 40)} />
                </Form.Item>
              </Col>
            </Row>
          )}

          {table && (kind === 'pca' || kind === 'plsda') && (
            <Row gutter={16}>
              <Col xs={24} md={6}>
                <Form.Item label="X 轴列（如 PC1 / 成分1）">
                  <Select showSearch options={columnOptions} value={qx || undefined} onChange={setQx} />
                </Form.Item>
              </Col>
              <Col xs={24} md={6}>
                <Form.Item label="Y 轴列（如 PC2 / 成分2）">
                  <Select showSearch options={columnOptions} value={qy || undefined} onChange={setQy} />
                </Form.Item>
              </Col>
              <Col xs={24} md={6}>
                <Form.Item label="分组 / 上色列（可选）">
                  <Select
                    allowClear
                    showSearch
                    options={columnOptions}
                    value={qGroup}
                    onChange={setQGroup}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={6}>
                <Form.Item label="样本名列（悬停，可选）">
                  <Select
                    allowClear
                    showSearch
                    options={columnOptions}
                    value={qSample}
                    onChange={setQSample}
                  />
                </Form.Item>
              </Col>
            </Row>
          )}

          {table && kind === 'volcano' && (
            <Row gutter={16}>
              <Col xs={24} md={6}>
                <Form.Item label="倍数变化列（如 log2FC）">
                  <Select showSearch options={columnOptions} value={fcCol || undefined} onChange={setFcCol} />
                </Form.Item>
              </Col>
              <Col xs={24} md={6}>
                <Form.Item label="p 值 / FDR 列（原始 p，非 -log10）">
                  <Select showSearch options={columnOptions} value={pCol || undefined} onChange={setPCol} />
                </Form.Item>
              </Col>
              <Col xs={24} md={6}>
                <Form.Item label="标签列（蛋白名，可选）">
                  <Select
                    allowClear
                    showSearch
                    options={columnOptions}
                    value={labelCol}
                    onChange={setLabelCol}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={3}>
                <Form.Item label="p 阈值">
                  <InputNumber
                    min={1e-12}
                    max={1}
                    step={0.01}
                    value={pCutoff}
                    onChange={(v) => setPCutoff(Number(v) || 0.05)}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={3}>
                <Form.Item label="|log2FC| 阈值">
                  <InputNumber min={0} step={0.1} value={fcCutoff} onChange={(v) => setFcCutoff(Number(v) || 0)} />
                </Form.Item>
              </Col>
            </Row>
          )}

          {table && (kind === 'enrichment_bubble' || kind === 'enrichment_bar') && (
            <Row gutter={16}>
              <Col xs={24} md={8}>
                <Form.Item label="条目 / 通路描述列">
                  <Select showSearch options={columnOptions} value={termCol || undefined} onChange={setTermCol} />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item label="显著性列（p.adjust / FDR / pvalue）">
                  <Select showSearch options={columnOptions} value={enrPCol || undefined} onChange={setEnrPCol} />
                </Form.Item>
              </Col>
              <Col xs={24} md={4}>
                <Form.Item label="展示 Top N">
                  <InputNumber min={5} max={200} value={topN} onChange={(v) => setTopN(v ?? 25)} />
                </Form.Item>
              </Col>
              {kind === 'enrichment_bubble' && (
                <>
                  <Col xs={24} md={4}>
                    <Form.Item label="Gene count（气泡大小，可选）">
                      <Select
                        allowClear
                        showSearch
                        options={columnOptions}
                        value={countCol}
                        onChange={setCountCol}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={4}>
                    <Form.Item label="GeneRatio（X 轴，可选）">
                      <Select
                        allowClear
                        showSearch
                        options={columnOptions}
                        value={ratioCol}
                        onChange={setRatioCol}
                      />
                    </Form.Item>
                  </Col>
                </>
              )}
            </Row>
          )}

          {table && kind === 'roc_score' && (
            <Row gutter={16}>
              <Col xs={24} md={8}>
                <Form.Item label="预测分数 / 概率列（越大越倾向阳性）">
                  <Select showSearch options={columnOptions} value={scoreCol || undefined} onChange={setScoreCol} />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item label="真实标签列（二分类）">
                  <Select showSearch options={columnOptions} value={truthCol || undefined} onChange={setTruthCol} />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item label="阳性类取值（与表中一致）">
                  <Input value={positiveClass} onChange={(e) => setPositiveClass(e.target.value)} placeholder="如 1、Case、Disease" />
                </Form.Item>
              </Col>
            </Row>
          )}

          {table && kind === 'boxplot' && (
            <Row gutter={16}>
              <Col xs={24} md={8}>
                <Form.Item label="分组列">
                  <Select showSearch options={columnOptions} value={boxGroup || undefined} onChange={setBoxGroup} />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item label="表达值列（长表）">
                  <Select showSearch options={columnOptions} value={boxValue || undefined} onChange={setBoxValue} />
                </Form.Item>
              </Col>
            </Row>
          )}
        </Form>

        <Divider style={{ margin: '12px 0' }} />

        {sampleAwaitingDraw ? (
          <Paragraph type="secondary">示例数据已加载：请在上方「示例数据预览」中查看前 {SAMPLE_PREVIEW_ROWS} 行并点击「画图」。</Paragraph>
        ) : !plotDomReady ? (
          <div style={{ textAlign: 'center', padding: '48px 0' }}>
            <Spin tip="正在渲染图表…" />
          </div>
        ) : plot && plotLayoutLive ? (
          <PlotBoundary resetKey={plotInstanceKey}>
            <div
              style={{
                width: `min(100%, ${plotShellMaxPx}px)`,
                maxWidth: plotShellMaxPx,
                marginLeft: 'auto',
                marginRight: 'auto',
                borderRadius: 14,
                background: 'linear-gradient(180deg, #f8f9fb 0%, #f0f2f5 100%)',
                border: '1px solid rgba(0,0,0,0.06)',
                boxShadow: '0 2px 12px rgba(0,0,0,0.06), inset 0 1px 0 rgba(255,255,255,0.9)',
                padding: 10,
                boxSizing: 'border-box',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  gap: 8,
                  padding: '4px 6px 12px',
                  borderBottom: '1px solid rgba(0,0,0,0.05)',
                  marginBottom: 8,
                }}
              >
                <Text type="secondary" style={{ marginRight: 'auto', fontSize: 12, letterSpacing: 0.2 }}>
                  图表区域随窗口自适应
                </Text>
                <Button
                  size="small"
                  disabled={!plotlyExportReady}
                  loading={exportBusy === 'png'}
                  icon={<DownloadOutlined />}
                  onClick={() => void runPlotExport('png')}
                >
                  PNG
                </Button>
                <Button
                  size="small"
                  disabled={!plotlyExportReady}
                  loading={exportBusy === 'tiff'}
                  icon={<DownloadOutlined />}
                  onClick={() => void runPlotExport('tiff')}
                >
                  TIFF
                </Button>
                <Button
                  size="small"
                  disabled={!plotlyExportReady}
                  loading={exportBusy === 'pdf'}
                  icon={<DownloadOutlined />}
                  onClick={() => void runPlotExport('pdf')}
                >
                  PDF
                </Button>
              </div>
              <div
                style={{
                  width: '100%',
                  height: PLOT_SHELL_HEIGHT,
                  minHeight: 360,
                  borderRadius: 10,
                  background: '#ffffff',
                  boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.04)',
                  overflow: 'hidden',
                  position: 'relative',
                }}
              >
                <div
                  ref={plotPanelRef}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    minHeight: 0,
                  }}
                >
                  <Plot
                    key={plotInstanceKey}
                    data={plot.data}
                    layout={plotLayoutLive}
                    config={{
                      responsive: true,
                      displayModeBar: true,
                      displaylogo: false,
                      modeBarButtonsToRemove: ['lasso2d', 'select2d'],
                      toImageButtonOptions: { format: 'png', scale: 2 },
                    }}
                    style={{ width: '100%', height: '100%' }}
                    useResizeHandler
                    onInitialized={(_figure, gd) => {
                      plotlyGdRef.current = gd
                      setPlotlyExportReady(true)
                    }}
                  />
                </div>
              </div>
            </div>
          </PlotBoundary>
        ) : (
          table && <Text type="secondary">无法生成图形：请检查列映射或数值是否有效。</Text>
        )}
      </Card>
    </Space>
  )
}
