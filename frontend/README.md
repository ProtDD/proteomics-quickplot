# ProteoFlash — Frontend

**ProteoFlash** 前端（Vite + React + TypeScript + Ant Design + Plotly）。

功能与运行方式、后端联调、环境变量、示例脚本等见仓库根目录 [**README.md**](../../README.md)。

```bash
npm install
npm run dev
npm run build
```

开发时默认将 **`/api`** 代理到 `http://127.0.0.1:8000`；代理目标可通过环境变量 **`API_PROXY_TARGET`** 覆盖。生产构建若需直连 API，使用 **`VITE_API_BASE`**。
