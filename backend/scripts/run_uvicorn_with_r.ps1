# 启动后端并指定 Rscript（R 引擎）。若已设置用户/系统环境变量 RSCRIPT_PATH，可注释掉下一行。
$env:RSCRIPT_PATH = "C:\Program Files\R\R-4.6.0\bin\Rscript.exe"

$backendRoot = Split-Path -Parent $PSScriptRoot
Set-Location $backendRoot

if (-not (Test-Path -LiteralPath $env:RSCRIPT_PATH)) {
    Write-Error "未找到 Rscript：$($env:RSCRIPT_PATH)。请修改本脚本中的路径或安装 R。"
    exit 1
}

$activate = Join-Path $backendRoot "venv\Scripts\Activate.ps1"
if (Test-Path -LiteralPath $activate) {
    . $activate
}

Write-Host "RSCRIPT_PATH = $($env:RSCRIPT_PATH)"
Write-Host "Listening on 0.0.0.0:8000 (LAN + local). Set host via UVICORN_HOST if needed."
$uh = if ($env:UVICORN_HOST) { $env:UVICORN_HOST } else { "0.0.0.0" }
uvicorn main:app --host $uh --reload --port 8000
