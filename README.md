# ProteoFlash（proteomics-quickplot 子工程）

**ProteoFlash** — 蛋白质组学在线分析：前端 **SPA** + **FastAPI** 后端（认证、任务、两组差异分析、管理员用户管理等）。

完整说明（功能列表、环境变量、局域网部署、目录结构）见仓库根目录 [**README.md**](../README.md)。

```bash
# 前端
cd frontend && npm install && npm run dev

# 后端（另开终端）
cd backend && pip install -r requirements.txt && uvicorn main:app --host 0.0.0.0 --reload --port 8000
```
