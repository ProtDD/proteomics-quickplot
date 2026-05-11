import createPlotlyComponent from 'react-plotly.js/factory'
// 必须使用 dist 预构建包；主入口 `plotly.js` 含 Node 依赖，Vite 无法解析 buffer/stream 等。
// @ts-expect-error dist 子路径无独立类型声明
import Plotly from 'plotly.js/dist/plotly'

const factory =
  typeof createPlotlyComponent === 'function'
    ? createPlotlyComponent
    : (createPlotlyComponent as { default: typeof createPlotlyComponent }).default

const plotlyRoot =
  typeof Plotly === 'object' && Plotly !== null && 'default' in Plotly
    ? (Plotly as { default: typeof Plotly }).default
    : Plotly

/** Vite 下 `import Plot from 'react-plotly.js'` 可能得到模块对象而非组件，改用 factory 显式构造。 */
export const Plot = factory(plotlyRoot as never)
export default Plot
