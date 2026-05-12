# 监听 0.0.0.0，供局域网内其他设备访问 API（默认端口 8000）。
# 用法：在 backend 目录外执行 .\scripts\run_uvicorn_lan.ps1
# 请在 Windows 防火墙中放行本端口。

$backendRoot = Split-Path -Parent $PSScriptRoot
Set-Location $backendRoot

$activate = Join-Path $backendRoot "venv\Scripts\Activate.ps1"
if (Test-Path -LiteralPath $activate) {
    . $activate
}

$port = if ($env:UVICORN_PORT) { $env:UVICORN_PORT } else { "8000" }
Write-Host "Listening on 0.0.0.0:$port (LAN). Example: http://<this-pc-ip>:$port/docs"
uvicorn main:app --host 0.0.0.0 --reload --port $port
