import { DownloadOutlined, ExperimentOutlined, UploadOutlined } from '@ant-design/icons'
import type { UploadFile, UploadProps } from 'antd'
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Divider,
  Form,
  InputNumber,
  Radio,
  Row,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Typography,
  Upload,
  message,
} from 'antd'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { fetchTaskDetail } from '../lib/authApi'
import { guessGroupColumnsForDe } from '../lib/columnUtils'
import { postDeTwoGroup, type DeTwoGroupMeta } from '../lib/deTwoGroupApi'
import { parseTableFile } from '../lib/parseFile'
import { downloadPlotPng } from '../lib/plotExport'
import { buildDeSignificantHeatmap, buildVolcano, buildVolcanoR01DepsStyle } from '../lib/plots'
import { Plot } from '../lib/plotlyComponent'
import type { ParsedTable } from '../lib/tableTypes'

const { Title, Paragraph, Text } = Typography

function sampleFileUrl(file: string): string {
  const base = import.meta.env.BASE_URL
  const prefix = base.endsWith('/') ? base : `${base}/`
  return `${prefix}samples/${encodeURIComponent(file)}`
}

function csvEscape(v: unknown): string {
  const s = v == null ? '' : String(v)
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

function downloadDeTableCsv(table: ParsedTable, filename: string) {
  const header = table.columns.map(csvEscape).join(',')
  const lines = table.rows.map((r) => table.columns.map((c) => csvEscape(r[c])).join(','))
  const blob = new Blob(['\ufeff', header, '\n', lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

export default function DeTwoGroupPage() {
  const { token } = useAuth()
  const [searchParams] = useSearchParams()
  const viewTaskId = searchParams.get('view')

  const [exprFile, setExprFile] = useState<File | null>(null)
  const [groupFile, setGroupFile] = useState<File | null>(null)
  const [exprTable, setExprTable] = useState<ParsedTable | null>(null)
  const [groupTable, setGroupTable] = useState<ParsedTable | null>(null)
  const [featureIdCol, setFeatureIdCol] = useState('')
  const [sampleCol, setSampleCol] = useState('sample')
  const [groupCol, setGroupCol] = useState('group')
  const [referenceGroup, setReferenceGroup] = useState<string>('')
  const [deLoading, setDeLoading] = useState(false)
  const [deTable, setDeTable] = useState<ParsedTable | null>(null)
  const [deMeta, setDeMeta] = useState<DeTwoGroupMeta | null>(null)
  const [pCol, setPCol] = useState<'pvalue' | 'adjP'>('adjP')
  const [pCutoff, setPCutoff] = useState(0.05)
  /** 火山图竖线：与 R classify_de 默认 fold-change 1.5 对齐为 log2(1.5) */
  const [fcCutoff, setFcCutoff] = useState(() => Math.log2(1.5))
  const [testMethod, setTestMethod] = useState<'wilcox' | 'ttest'>('wilcox')
  const [minIdf, setMinIdf] = useState(3)
  const [minIdp, setMinIdp] = useState(0.1)
  const [minFcLinear, setMinFcLinear] = useState(1.5)
  const [classifyUseFdr, setClassifyUseFdr] = useState(true)
  const [computeEngine, setComputeEngine] = useState<'python' | 'r'>('python')
  const [demoLoading, setDemoLoading] = useState(false)

  const volcanoGraphDivRef = useRef<HTMLElement | null>(null)
  const heatmapGraphDivRef = useRef<HTMLElement | null>(null)
  const [volcanoPngBusy, setVolcanoPngBusy] = useState(false)
  const [heatmapPngBusy, setHeatmapPngBusy] = useState(false)

  useEffect(() => {
    if (!viewTaskId || !token) return
    let cancelled = false
    setDeLoading(true)
    void (async () => {
      try {
        const d = await fetchTaskDetail(token, viewTaskId)
        if (cancelled) return
        const res = d.result as { table: ParsedTable; meta: DeTwoGroupMeta }
        if (!res?.table?.columns || !res?.meta) {
          throw new Error('任务数据不完整')
        }
        setDeTable(res.table)
        setDeMeta(res.meta)
        if (res.meta.classify_p_cutoff != null) setPCutoff(Number(res.meta.classify_p_cutoff))
        if (res.meta.min_fc_linear != null && res.meta.min_fc_linear > 0) {
          setFcCutoff(Math.log2(Number(res.meta.min_fc_linear)))
          setMinFcLinear(Number(res.meta.min_fc_linear))
        }
        if (typeof res.meta.classify_use_fdr === 'boolean') setClassifyUseFdr(res.meta.classify_use_fdr)
        if (res.meta.test_method === 'wilcox' || res.meta.test_method === 'ttest') {
          setTestMethod(res.meta.test_method)
        }
        if (res.meta.compute_engine === 'r' || res.meta.compute_engine === 'python') {
          setComputeEngine(res.meta.compute_engine)
        }
        message.success('已载入历史任务结果（热图需重新上传表达谱）')
      } catch (e) {
        if (!cancelled) message.error(e instanceof Error ? e.message : '载入任务失败')
      } finally {
        if (!cancelled) setDeLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [viewTaskId, token])

  const exprSampleNames = useMemo(() => {
    if (!exprTable?.columns.length) return []
    const id = featureIdCol || exprTable.columns[0]
    return exprTable.columns.filter((c) => c !== id)
  }, [exprTable, featureIdCol])

  const groupOptions = useMemo(() => {
    if (!groupTable || !groupCol) return []
    const s = new Set<string>()
    for (const r of groupTable.rows) {
      const v = r[groupCol]
      if (v == null || v === '') continue
      s.add(String(v).trim())
    }
    return [...s].sort()
  }, [groupTable, groupCol])

  const exprFileList: UploadFile[] = useMemo(
    () => (exprFile ? [{ uid: '-expr', name: exprFile.name, status: 'done' }] : []),
    [exprFile],
  )
  const groupFileList: UploadFile[] = useMemo(
    () => (groupFile ? [{ uid: '-grp', name: groupFile.name, status: 'done' }] : []),
    [groupFile],
  )

  useEffect(() => {
    if (groupOptions.length !== 2) return
    if (!referenceGroup || !groupOptions.includes(referenceGroup)) {
      setReferenceGroup(groupOptions[0])
    }
  }, [groupOptions, referenceGroup])

  const applyGroupColumnGuess = (gt: ParsedTable, exprCols: string[], idCol: string) => {
    const samples = exprCols.filter((c) => c !== idCol)
    if (!samples.length) return
    const g = guessGroupColumnsForDe(gt, samples)
    if (g.sampleCol) setSampleCol(g.sampleCol)
    if (g.groupCol) setGroupCol(g.groupCol)
  }

  const loadRdemoSamples = async () => {
    setDemoLoading(true)
    try {
      const [pr, gr] = await Promise.all([
        fetch(sampleFileUrl('de_volcano_demo_profile.csv')),
        fetch(sampleFileUrl('de_volcano_demo_group.csv')),
      ])
      if (!pr.ok || !gr.ok) {
        throw new Error('无法加载示例（请确认 public/samples 下存在 de_volcano_demo_profile.csv 与 de_volcano_demo_group.csv）')
      }
      const ef = new File([await pr.blob()], 'de_volcano_demo_profile.csv', { type: 'text/csv' })
      const gf = new File([await gr.blob()], 'de_volcano_demo_group.csv', { type: 'text/csv' })
      const exprT = await parseTableFile(ef)
      const groupT = await parseTableFile(gf)
      if (exprT.columns.length < 3) {
        message.error('示例表达矩阵列数异常。')
        return
      }
      const id0 = exprT.columns[0]
      setExprFile(ef)
      setExprTable(exprT)
      setFeatureIdCol(id0)
      setGroupFile(gf)
      setGroupTable(groupT)
      applyGroupColumnGuess(groupT, exprT.columns, id0)
      if (groupT.columns.includes('UniID')) setSampleCol('UniID')
      if (groupT.columns.includes('Group')) setGroupCol('Group')
      setReferenceGroup('Ctrl')
      setDeTable(null)
      setDeMeta(null)
      message.success('已加载 R 演示同构子集（前 350 个蛋白 + 完整分组表；流程见说明）')
    } catch (e) {
      message.error(e instanceof Error ? e.message : '示例加载失败')
    } finally {
      setDemoLoading(false)
    }
  }

  const exprUploadProps: UploadProps = {
    maxCount: 1,
    accept: '.csv,.tsv,.txt,.xlsx,.xls',
    fileList: exprFileList,
    beforeUpload: (file) => {
      void (async () => {
        try {
          const t = await parseTableFile(file)
          if (t.columns.length < 3) {
            message.error('表达矩阵至少需要 1 列 ID 与 2 个样本列。')
            return
          }
          const id0 = t.columns[0]
          setExprFile(file)
          setExprTable(t)
          setFeatureIdCol(id0)
          setDeTable(null)
          setDeMeta(null)
          if (groupTable) applyGroupColumnGuess(groupTable, t.columns, id0)
          message.success(`已选择表达谱：${file.name}`)
        } catch (e) {
          message.error(e instanceof Error ? e.message : '解析失败')
        }
      })()
      return false
    },
    onRemove: () => {
      setExprFile(null)
      setExprTable(null)
      setFeatureIdCol('')
      setDeTable(null)
      setDeMeta(null)
      return true
    },
  }

  const groupUploadProps: UploadProps = {
    maxCount: 1,
    accept: '.csv,.tsv,.txt,.xlsx,.xls',
    fileList: groupFileList,
    beforeUpload: (file) => {
      void (async () => {
        try {
          const t = await parseTableFile(file)
          if (t.columns.length < 2) {
            message.error('分组文件至少需要两列（样本与分组）。')
            return
          }
          setGroupFile(file)
          setGroupTable(t)
          setDeTable(null)
          setDeMeta(null)
          if (exprTable) {
            const id = featureIdCol || exprTable.columns[0]
            applyGroupColumnGuess(t, exprTable.columns, id)
          }
          message.success(`已选择分组表：${file.name}`)
        } catch (e) {
          message.error(e instanceof Error ? e.message : '解析失败')
        }
      })()
      return false
    },
    onRemove: () => {
      setGroupFile(null)
      setGroupTable(null)
      setDeTable(null)
      setDeMeta(null)
      return true
    },
  }

  const volcanoUsesR01Style = deMeta?.compute_engine === 'r'

  const plot = useMemo(() => {
    if (!deTable) return null
    if (volcanoUsesR01Style && deMeta?.reference_group && deMeta?.comparison_group) {
      return buildVolcanoR01DepsStyle(deTable, 'protein_id', {
        reference_group: deMeta.reference_group,
        comparison_group: deMeta.comparison_group,
        classify_use_fdr: deMeta.classify_use_fdr ?? true,
        min_fc_linear: deMeta.min_fc_linear ?? 1.5,
        classify_p_cutoff: deMeta.classify_p_cutoff ?? 0.05,
      })
    }
    return buildVolcano(deTable, 'log2FC', pCol, 'protein_id', pCutoff, fcCutoff)
  }, [deTable, deMeta, volcanoUsesR01Style, pCol, pCutoff, fcCutoff])

  const plotLayoutLive = useMemo(() => {
    if (!plot) return null
    return {
      ...plot.layout,
      width: 680,
      height: 440,
      autosize: false,
    }
  }, [plot])

  const sampleToGroup = useMemo(() => {
    if (!groupTable || !sampleCol || !groupCol) return {} as Record<string, string>
    const m: Record<string, string> = {}
    for (const r of groupTable.rows) {
      const s = r[sampleCol]
      const g = r[groupCol]
      if (s == null || s === '' || g == null || g === '') continue
      m[String(s).trim()] = String(g).trim()
    }
    return m
  }, [groupTable, sampleCol, groupCol])

  const heatmapBuild = useMemo(() => {
    if (!deTable || !exprTable || !deMeta?.samples_used?.length) return null
    const idCol = featureIdCol || exprTable.columns[0]
    return buildDeSignificantHeatmap(
      exprTable,
      idCol,
      deTable,
      deMeta.samples_used,
      sampleToGroup,
      deMeta.reference_group,
      deMeta.comparison_group,
    )
  }, [deTable, exprTable, deMeta, featureIdCol, sampleToGroup])

  const heatmapLayoutLive = useMemo(() => {
    if (!heatmapBuild) return null
    const h = typeof heatmapBuild.plot.layout.height === 'number' ? heatmapBuild.plot.layout.height : 480
    return {
      ...heatmapBuild.plot.layout,
      width: 720,
      height: h,
      autosize: false,
    }
  }, [heatmapBuild])

  const downloadVolcanoPng = async () => {
    const gd = volcanoGraphDivRef.current
    if (!gd) {
      message.warning('图表尚未渲染完成，请稍候再试。')
      return
    }
    setVolcanoPngBusy(true)
    try {
      await downloadPlotPng(gd, 'de_two_group_volcano')
      message.success('火山图已下载')
    } catch (e) {
      message.error(e instanceof Error ? e.message : '火山图导出失败')
    } finally {
      setVolcanoPngBusy(false)
    }
  }

  const downloadHeatmapPng = async () => {
    const gd = heatmapGraphDivRef.current
    if (!gd) {
      message.warning('热图尚未渲染完成，请稍候再试。')
      return
    }
    setHeatmapPngBusy(true)
    try {
      await downloadPlotPng(gd, 'de_two_group_heatmap')
      message.success('热图已下载')
    } catch (e) {
      message.error(e instanceof Error ? e.message : '热图导出失败')
    } finally {
      setHeatmapPngBusy(false)
    }
  }

  useEffect(() => {
    if (!deTable) {
      volcanoGraphDivRef.current = null
      heatmapGraphDivRef.current = null
    }
  }, [deTable])

  const hasUpDnInDeTable = useMemo(() => {
    if (!deTable) return false
    return deTable.rows.some((r) => {
      const s = String(r['diff_status'] ?? '').trim().toUpperCase()
      return s === 'UP' || s === 'DN'
    })
  }, [deTable])

  const runAnalysis = async () => {
    if (!exprFile || !groupFile) {
      message.warning('请先上传表达谱与分组文件。')
      return
    }
    if (!sampleCol || !groupCol) {
      message.warning('请填写分组表中的样本列名与分组列名。')
      return
    }
    if (groupOptions.length !== 2) {
      message.warning('分组列中必须恰好包含 2 个不同取值。')
      return
    }
    if (!token) {
      message.error('未登录，请重新登录。')
      return
    }
    setDeLoading(true)
    try {
      const fd = new FormData()
      fd.append('expression', exprFile)
      fd.append('groups', groupFile)
      fd.append('sample_col', sampleCol)
      fd.append('group_col', groupCol)
      const first = exprTable?.columns[0] ?? ''
      fd.append('feature_id_col', featureIdCol && featureIdCol !== first ? featureIdCol : '')
      fd.append('reference_group', referenceGroup || '')
      fd.append('min_idf', String(minIdf))
      fd.append('min_idp', String(minIdp))
      fd.append('test_method', testMethod)
      fd.append('min_fc_linear', String(minFcLinear))
      fd.append('classify_p_cutoff', String(pCutoff))
      fd.append('classify_use_fdr', classifyUseFdr ? 'true' : 'false')
      fd.append('engine', computeEngine)
      const out = await postDeTwoGroup(fd, token)
      setDeTable(out.table)
      setDeMeta(out.meta)
      message.success(out.task_id ? `差异分析完成，任务已保存` : '差异分析完成')
    } catch (e) {
      message.error(e instanceof Error ? e.message : '分析失败')
    } finally {
      setDeLoading(false)
    }
  }

  const columnOptions = (cols: string[]) => cols.map((c) => ({ value: c, label: c }))

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <div>
        <Title level={4} style={{ marginTop: 0 }}>
          差异表达分析（两组）
        </Title>
        <Paragraph type="secondary" style={{ marginBottom: 8 }}>
          流程对齐 R 脚本{' '}
          <Text code>r-demo/Differential Expression Analysis/01-deps-volcano-upgrate.R</Text>
          ：检出率 IDP / 检出频数 IDF / 非零均值 → 按 min_idf、min_idp 筛特征 → 仅用各组 <Text strong>&gt;0</Text> 的数值做 Wilcoxon
          或 t 检验（t 检验在 log2 空间）→ <Text code>log2FC = log2(mean(g2+)/mean(g1+))</Text> → BH 校正 → 与 R 相同的 UP/DN/NS 规则写入结果表；火山图基于返回表绘制。
        </Paragraph>
        <Alert
          type="info"
          showIcon
          message="文件格式与运行说明"
          description={
            <ul style={{ margin: '8px 0 0 18px', padding: 0 }}>
              <li>
                <Text strong>表达谱</Text>：首列为蛋白质 / 肽段 ID，其余列为各样本表达值（CSV / TSV / Excel）。列名需与分组表中的样本名一致。
              </li>
              <li>
                <Text strong>分组表</Text>：两列为主——样本 ID、分组名（恰好两组）；列名可自定义并在下方选择。
              </li>
              <li>
                <Text strong>示例数据</Text>：可点击「加载 R 演示同构子集」，来自同一流程的{' '}
                <Text code>volcano-demo-profile.csv</Text> 前 350 行蛋白 + 完整 <Text code>volcano-demo-group.csv</Text>（Ctrl / Case）。
              </li>
              <li>
                <Text strong>后端</Text>：<Text code>cd backend</Text> 后 <Text code>pip install -r requirements.txt</Text>，再{' '}
                <Text code>uvicorn main:app --reload --port 8000</Text>；开发模式下前端将 <Text code>/api</Text> 代理到该端口。若选择「R
                引擎」，服务器需安装 R 且可在 PATH 中执行 <Text code>Rscript</Text>，并安装 <Text code>jsonlite</Text>；上传 Excel 时还需{' '}
                <Text code>readxl</Text>。
              </li>
            </ul>
          }
        />
      </div>

      <Card title="1. 上传文件" size="small">
        <Row gutter={[16, 16]} align="middle">
          <Col xs={24} md={12}>
            <Text strong>表达谱文件</Text>
            <Upload {...exprUploadProps} style={{ marginTop: 8, display: 'block' }}>
              <Button icon={<UploadOutlined />}>选择文件</Button>
            </Upload>
          </Col>
          <Col xs={24} md={12}>
            <Text strong>分组文件</Text>
            <Upload {...groupUploadProps} style={{ marginTop: 8, display: 'block' }}>
              <Button icon={<UploadOutlined />}>选择文件</Button>
            </Upload>
          </Col>
          <Col xs={24}>
            <Button icon={<ExperimentOutlined />} loading={demoLoading} onClick={() => void loadRdemoSamples()}>
              加载 R 演示同构子集
            </Button>
            <Text type="secondary" style={{ marginLeft: 12 }}>
              与 <Text code>01-deps-volcano-upgrate.R</Text> 中示例同源；表达谱为前 350 个蛋白以控制体积。
            </Text>
          </Col>
        </Row>
      </Card>

      <Card title="2. 列映射与参考组" size="small">
        <Form layout="vertical">
          <Form.Item label="计算引擎">
            <Radio.Group value={computeEngine} onChange={(e) => setComputeEngine(e.target.value)}>
              <Radio value="python">Python（scipy，默认）</Radio>
              <Radio value="r">R（Rscript，Wilcox 用 stats::wilcox.test）</Radio>
            </Radio.Group>
          </Form.Item>
          <Row gutter={16}>
            <Col xs={24} md={8}>
              <Form.Item label="特征 ID 列（表达谱）">
                <Select
                  showSearch
                  allowClear
                  placeholder="默认首列"
                  options={exprTable ? columnOptions(exprTable.columns) : []}
                  value={featureIdCol || undefined}
                  onChange={(v) => {
                    const next = v ?? ''
                    setFeatureIdCol(next)
                    if (groupTable && exprTable) {
                      const id = next || exprTable.columns[0]
                      applyGroupColumnGuess(groupTable, exprTable.columns, id)
                    }
                  }}
                  disabled={!exprTable}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item label="样本列（分组表）">
                <Select
                  showSearch
                  options={groupTable ? columnOptions(groupTable.columns) : []}
                  value={sampleCol}
                  onChange={setSampleCol}
                  disabled={!groupTable}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item label="分组列（分组表）">
                <Select
                  showSearch
                  options={groupTable ? columnOptions(groupTable.columns) : []}
                  value={groupCol}
                  onChange={(v) => {
                    setGroupCol(v)
                    setReferenceGroup('')
                  }}
                  disabled={!groupTable}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item label="参考组（g1，正值均值作 log2FC 分母）">
                <Select
                  options={groupOptions.map((g) => ({ value: g, label: g }))}
                  value={referenceGroup || undefined}
                  onChange={setReferenceGroup}
                  disabled={groupOptions.length !== 2}
                  placeholder="自动取排序靠前者"
                />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col xs={24} sm={8} md={6}>
              <Form.Item label="检验方法（R test_method）">
                <Select
                  value={testMethod}
                  onChange={(v) => setTestMethod(v as 'wilcox' | 'ttest')}
                  options={[
                    { value: 'wilcox', label: 'Wilcoxon（默认）' },
                    { value: 'ttest', label: 't 检验（log2 正值）' },
                  ]}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8} md={6}>
              <Form.Item label="min_idf（检出频数 &gt; 该值）">
                <InputNumber min={0} max={500} step={1} style={{ width: '100%' }} value={minIdf} onChange={(v) => setMinIdf(typeof v === 'number' ? v : 3)} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8} md={6}>
              <Form.Item label="min_idp（检出率 &gt; 该值）">
                <InputNumber min={0} max={1} step={0.05} style={{ width: '100%' }} value={minIdp} onChange={(v) => setMinIdp(typeof v === 'number' ? v : 0.1)} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8} md={6}>
              <Form.Item label="分类 fold-change（线性，R min_fc）">
                <InputNumber min={1} max={8} step={0.1} style={{ width: '100%' }} value={minFcLinear} onChange={(v) => setMinFcLinear(typeof v === 'number' ? v : 1.5)} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item label="diff_status 用 FDR（R use_fdr）">
                <Switch checked={classifyUseFdr} onChange={setClassifyUseFdr} checkedChildren="FDR" unCheckedChildren="P" />
              </Form.Item>
            </Col>
          </Row>
          <Space>
            <Button type="primary" onClick={() => void runAnalysis()} loading={deLoading} disabled={!exprFile || !groupFile}>
              运行差异分析
            </Button>
            {exprSampleNames.length > 0 && groupTable && (
              <Text type="secondary">
                表达谱中待匹配样本列数：{exprSampleNames.length}（与分组表样本列求交集后用于检验）
              </Text>
            )}
          </Space>
        </Form>
      </Card>

      {deLoading && (
        <div style={{ textAlign: 'center', padding: 24 }}>
          <Spin tip="正在分析…" />
        </div>
      )}

      {deTable && deMeta && !deLoading && (
        <>
          <Card title="分析摘要" size="small">
            <Descriptions size="small" column={{ xs: 1, sm: 2, md: 2 }} bordered>
              <Descriptions.Item label="计算引擎">{deMeta.compute_engine ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="检验方法">{deMeta.test_method ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="筛参 min_idf / min_idp">
                {(deMeta.min_idf ?? '—') + ' / ' + (deMeta.min_idp ?? '—')}
              </Descriptions.Item>
              <Descriptions.Item label="特征 ID 列">{deMeta.feature_id_column}</Descriptions.Item>
              <Descriptions.Item label="分类 fold（线性）">{deMeta.min_fc_linear ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="参考组（g1）">{deMeta.reference_group}</Descriptions.Item>
              <Descriptions.Item label="比较组（g2）">{deMeta.comparison_group}</Descriptions.Item>
              <Descriptions.Item label="log2FC" span={2}>
                {deMeta.log2FC_definition}
              </Descriptions.Item>
              <Descriptions.Item label="输入行数">{deMeta.n_features_input ?? deMeta.n_features ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="检出筛选后行数">{deMeta.n_features_after_detection ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="diff_status（UP/DN/NS）">
                {deMeta.diff_status_counts
                  ? `${deMeta.diff_status_counts.UP} / ${deMeta.diff_status_counts.DN} / ${deMeta.diff_status_counts.NS}`
                  : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="样本数（参考 / 比较）">
                {deMeta.n_reference} / {deMeta.n_comparison}
              </Descriptions.Item>
            </Descriptions>
          </Card>

          <Card
            title="3. 差异结果表"
            size="small"
            extra={
              <Button icon={<DownloadOutlined />} size="small" onClick={() => downloadDeTableCsv(deTable, 'de_two_group_results.csv')}>
                下载 CSV
              </Button>
            }
          >
            <Table
              size="small"
              scroll={{ x: true }}
              pagination={{ pageSize: 12, showSizeChanger: true, pageSizeOptions: [12, 30, 60] }}
              dataSource={deTable.rows.map((r, i) => ({
                ...r,
                key: `${String(r.protein_id ?? i)}-${i}`,
              }))}
              columns={deTable.columns.map((c) => ({
                title: c,
                dataIndex: c,
                key: c,
                ellipsis: true,
              }))}
            />
          </Card>

          <Card
            title="火山图"
            size="small"
            extra={
              plot && plotLayoutLive ? (
                <Button
                  icon={<DownloadOutlined />}
                  size="small"
                  loading={volcanoPngBusy}
                  onClick={() => void downloadVolcanoPng()}
                >
                  下载 PNG
                </Button>
              ) : undefined
            }
          >
            {volcanoUsesR01Style ? (
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 12 }}
                message="与 01-deps-volcano-upgrate.R 对齐"
                description={
                  <>
                    按 <Text code>diff_status</Text> 着色（UP / DN / NS 与 R{' '}
                    <Text code>scale_color_manual</Text> 同色）、纵轴为分析时的{' '}
                    {deMeta.classify_use_fdr !== false ? (
                      <>
                        <Text code>adjP</Text>（−log10(FDR)）
                      </>
                    ) : (
                      <>
                        <Text code>pvalue</Text>（−log10(P-value)）
                      </>
                    )}
                    、虚线参考线与 R 中 <Text code>geom_vline / geom_hline</Text> 一致；横轴固定为 [−6, 6]；上调 / 下调各标注显著性最小的前 10
                    个蛋白 ID（对应 R <Text code>geom_text_repel</Text> 的选取规则，前端为静态文本布局）。
                  </>
                }
              />
            ) : (
              <Row gutter={16} style={{ marginBottom: 12 }}>
                <Col xs={24} sm={8}>
                  <Text type="secondary">显著性列</Text>
                  <Select
                    style={{ width: '100%', marginTop: 4 }}
                    value={pCol}
                    onChange={(v) => setPCol(v as 'pvalue' | 'adjP')}
                    options={[
                      { value: 'adjP', label: 'adjP（BH FDR）' },
                      { value: 'pvalue', label: 'pvalue' },
                    ]}
                  />
                </Col>
                <Col xs={24} sm={8}>
                  <Text type="secondary">P 阈值</Text>
                  <InputNumber
                    style={{ width: '100%', marginTop: 4 }}
                    min={1e-9}
                    max={1}
                    step={0.01}
                    value={pCutoff}
                    onChange={(v) => setPCutoff(typeof v === 'number' ? v : 0.05)}
                  />
                </Col>
                <Col xs={24} sm={8}>
                  <Text type="secondary">|log2FC| 阈值</Text>
                  <InputNumber
                    style={{ width: '100%', marginTop: 4 }}
                    min={0}
                    max={20}
                    step={0.1}
                    value={fcCutoff}
                    onChange={(v) => setFcCutoff(typeof v === 'number' ? v : Math.log2(1.5))}
                  />
                </Col>
              </Row>
            )}
            {plot && plotLayoutLive ? (
              <div
                style={{
                  width: 'min(100%, 720px)',
                  maxWidth: 720,
                  margin: '0 auto',
                  borderRadius: 10,
                  background: '#fff',
                  border: '1px solid rgba(0,0,0,0.06)',
                  padding: 8,
                }}
              >
                <Plot
                  data={plot.data}
                  layout={plotLayoutLive}
                  config={{
                    responsive: false,
                    displayModeBar: true,
                    displaylogo: false,
                    toImageButtonOptions: { format: 'png', scale: 2 },
                  }}
                  style={{ width: '100%', height: 440 }}
                  onInitialized={(_fig, gd) => {
                    volcanoGraphDivRef.current = gd
                  }}
                  onUpdate={(_fig, gd) => {
                    volcanoGraphDivRef.current = gd
                  }}
                />
              </div>
            ) : (
              <Alert type="warning" message="当前阈值下无可绘点，请放宽 P 或 FC 阈值。" />
            )}
          </Card>

          <Card
            title="UP / DN 蛋白表达热图"
            size="small"
            extra={
              heatmapBuild && heatmapBuild.nShown > 0 && heatmapLayoutLive ? (
                <Button
                  icon={<DownloadOutlined />}
                  size="small"
                  loading={heatmapPngBusy}
                  onClick={() => void downloadHeatmapPng()}
                >
                  下载 PNG
                </Button>
              ) : undefined
            }
          >
            <Paragraph type="secondary" style={{ marginBottom: 12 }}>
              取 <Text code>diff_status</Text> 为 UP/DN 的蛋白，在<strong>原始表达谱</strong>中做{' '}
              <Text code>log2(x+1)</Text> 后<strong>按行 z-score</strong>，配色为 diverging 蓝–白–红（偏 CNS 附图）；<strong>行顺序</strong>为欧氏距离 +{' '}
              <strong>平均连锁（UPGMA）</strong>聚类；<strong>列顶</strong>为 Group 注释条（参考组 / 比较组），列顺序仍为参考组在前、比较组在后。最多展示 |log2FC| 最大的前 400 条。
            </Paragraph>
            {!heatmapBuild ? (
              <Alert
                type="info"
                showIcon
                message="暂无热图"
                description={
                  hasUpDnInDeTable
                    ? '存在 UP/DN 行，但在当前上传的表达谱中无法匹配到对应 protein_id（请检查特征 ID 列是否与差异表一致）。'
                    : '当前结果中无 diff_status 为 UP 或 DN 的蛋白；可先放宽分类阈值或检验参数后重新运行分析。'
                }
              />
            ) : (
              <>
                {heatmapBuild.truncated && (
                  <Alert
                    type="warning"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message={`UP+DN 共 ${heatmapBuild.nCandidates} 个，已按 |log2FC| 取前 ${heatmapBuild.nShown} 个绘制。`}
                  />
                )}
                {heatmapBuild.nSkippedNoExpr > 0 && (
                  <Alert
                    type="info"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message={`有 ${heatmapBuild.nSkippedNoExpr} 个 UP/DN 在表达谱中无匹配行，已跳过。`}
                  />
                )}
                {heatmapBuild.nShown > 0 && heatmapLayoutLive ? (
                  <div
                    style={{
                      width: 'min(100%, 760px)',
                      maxWidth: 760,
                      margin: '0 auto',
                      borderRadius: 10,
                      background: '#fff',
                      border: '1px solid rgba(0,0,0,0.06)',
                      padding: 8,
                      overflow: 'auto',
                    }}
                  >
                    <Plot
                      data={heatmapBuild.plot.data}
                      layout={heatmapLayoutLive}
                      config={{
                        responsive: false,
                        displayModeBar: true,
                        displaylogo: false,
                        toImageButtonOptions: { format: 'png', scale: 2 },
                      }}
                      style={{
                        width: '100%',
                        height: typeof heatmapLayoutLive.height === 'number' ? heatmapLayoutLive.height : 480,
                      }}
                      onInitialized={(_fig, gd) => {
                        heatmapGraphDivRef.current = gd
                      }}
                      onUpdate={(_fig, gd) => {
                        heatmapGraphDivRef.current = gd
                      }}
                    />
                  </div>
                ) : (
                  <Alert type="warning" message="UP/DN 蛋白在表达谱中均无匹配，无法绘制热图。" />
                )}
              </>
            )}
          </Card>
        </>
      )}

      <Divider style={{ margin: '8px 0' }} />
    </Space>
  )
}
