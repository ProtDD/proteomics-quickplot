# R engine deps: Rscript, jsonlite, readxl (for Excel).
# Run: .\check_r_env.ps1
# Optional: $env:RSCRIPT_PATH = "C:\Program Files\R\R-4.6.0\bin\Rscript.exe"

$ErrorActionPreference = "Stop"

$r = ($env:RSCRIPT_PATH -as [string]).Trim()
if (-not $r) {
    $fallback = "C:\Program Files\R\R-4.6.0\bin\Rscript.exe"
    if (Test-Path -LiteralPath $fallback) { $r = $fallback } else { $r = "Rscript" }
}

Write-Host "Rscript: $r"

$pathOk = $false
if (Test-Path -LiteralPath $r) { $pathOk = $true }
elseif (Get-Command $r -ErrorAction SilentlyContinue) { $pathOk = $true }

if (-not $pathOk) {
    Write-Error "Rscript not found. Set RSCRIPT_PATH or add R bin to PATH."
    exit 1
}

$rExpr = (@'
if (!requireNamespace('jsonlite', quietly = TRUE)) quit('no', 1); if (!requireNamespace('readxl', quietly = TRUE)) cat('WARN: readxl missing\n'); cat('R_ENGINE_DEPS_OK\n')
'@).Trim()

& $r -e $rExpr
exit $LASTEXITCODE
