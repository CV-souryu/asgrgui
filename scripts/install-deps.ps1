$ErrorActionPreference = "Stop"

# Show current registry and effective config
Write-Host "== npm registry =="
& npm config get registry

# Ensure progress output is visible
$env:NPM_CONFIG_PROGRESS = "true"
$env:NPM_CONFIG_LOGLEVEL = "verbose"
$env:NPM_CONFIG_TIMING = "true"
$env:NPM_CONFIG_FOREGROUND_SCRIPTS = "true"

# Avoid npm audit failures on mirror and ensure Electron uses mirror
$env:NPM_CONFIG_AUDIT = "false"
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/"
$env:DEBUG = "@electron/get:*"

$electronCache = Join-Path $env:LOCALAPPDATA "electron\Cache"
Write-Host "== Electron cache =="
Write-Host $electronCache

Write-Host "== npm install (ignore scripts) =="
& npm install --progress=true --no-audit --ignore-scripts --verbose

Write-Host "== npm rebuild (electron, esbuild) =="
& npm rebuild electron esbuild --verbose

Write-Host "== npm install completed =="
