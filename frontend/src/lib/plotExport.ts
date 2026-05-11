import { jsPDF } from 'jspdf'
// @ts-expect-error UTIF 为 CommonJS，无类型声明
import UTIF from 'utif'
// @ts-expect-error dist 子路径无独立类型声明
import Plotly from 'plotly.js/dist/plotly'

const plotlyRoot =
  typeof Plotly === 'object' && Plotly !== null && 'default' in Plotly
    ? (Plotly as { default: typeof Plotly }).default
    : Plotly

type PlotlyGraphDiv = HTMLElement & { _fullLayout?: { width: number; height: number } }

const Snapshot = plotlyRoot.Snapshot as {
  downloadImage: (gd: HTMLElement, opts?: Record<string, unknown>) => Promise<string>
  toImage: (gd: HTMLElement, opts?: Record<string, unknown>) => Promise<string>
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

async function pngDataUrlFromPlot(graphDiv: HTMLElement, scale = 2): Promise<{ dataUrl: string; w: number; h: number }> {
  const dataUrl = (await Snapshot.toImage(graphDiv, {
    format: 'png',
    scale,
    imageDataOnly: false,
  })) as string
  const gd = graphDiv as PlotlyGraphDiv
  const w = gd._fullLayout?.width ?? 800
  const h = gd._fullLayout?.height ?? 600
  return { dataUrl, w, h }
}

function imageDataFromDataUrl(dataUrl: string): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const ctx = c.getContext('2d')
      if (!ctx) {
        reject(new Error('无法创建画布'))
        return
      }
      ctx.drawImage(img, 0, 0)
      resolve(ctx.getImageData(0, 0, c.width, c.height))
    }
    img.onerror = () => reject(new Error('无法解码导出的图片'))
    img.src = dataUrl
  })
}

export async function downloadPlotPng(graphDiv: HTMLElement, baseName = 'quickplot'): Promise<void> {
  await Snapshot.downloadImage(graphDiv, {
    format: 'png',
    scale: 2,
    filename: baseName,
  })
}

async function naturalSizeFromDataUrl(dataUrl: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = () => reject(new Error('无法读取导出图尺寸'))
    img.src = dataUrl
  })
}

export async function downloadPlotPdf(graphDiv: HTMLElement, baseName = 'quickplot'): Promise<void> {
  const { dataUrl } = await pngDataUrlFromPlot(graphDiv)
  const { w, h } = await naturalSizeFromDataUrl(dataUrl)
  const pdf = new jsPDF({
    orientation: w >= h ? 'landscape' : 'portrait',
    unit: 'px',
    format: [w, h],
    hotfixes: ['px_scaling'],
  })
  pdf.addImage(dataUrl, 'PNG', 0, 0, w, h)
  pdf.save(`${baseName}.pdf`)
}

export async function downloadPlotTiff(graphDiv: HTMLElement, baseName = 'quickplot'): Promise<void> {
  const { dataUrl } = await pngDataUrlFromPlot(graphDiv)
  const id = await imageDataFromDataUrl(dataUrl)
  const buf = UTIF.encodeImage(id.data, id.width, id.height) as ArrayBuffer
  triggerBlobDownload(new Blob([buf], { type: 'image/tiff' }), `${baseName}.tiff`)
}
