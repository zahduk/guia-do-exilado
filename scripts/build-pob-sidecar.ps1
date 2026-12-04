<#
.SYNOPSIS
Empacota o sidecar headless Python (ExileLens PoB2) com PyInstaller.

.DESCRIPTION
Gera um bundle em main/pob-sidecar/dist/pob-sidecar/ sem PySide6/Qt, incluindo runtime/lua do ExileLens.
Usa um venv isolado em main/pob-sidecar/.venv quando PyInstaller nao estiver instalado no Python global.
#>
[CmdletBinding()]
param(
  [switch]$OneFile
)

$ErrorActionPreference = 'Stop'

$GuiaRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$WorkspaceRoot = (Resolve-Path (Join-Path $GuiaRoot '..')).Path
$ExileLensRoot = Join-Path $WorkspaceRoot 'ExileLens'
$ExileLensSrc = Join-Path $ExileLensRoot 'src'
$ExileLensLua = Join-Path $ExileLensRoot 'runtime\lua'
$SidecarDir = Join-Path $GuiaRoot 'main\pob-sidecar'
$Entrypoint = Join-Path $SidecarDir 'bridge_server.py'
$DistDir = Join-Path $SidecarDir 'dist'
$BuildDir = Join-Path $SidecarDir 'build'
$VenvDir = Join-Path $SidecarDir '.venv'
$VenvPython = Join-Path $VenvDir 'Scripts\python.exe'

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
  throw 'Python nao encontrado no PATH.'
}
if (-not (Test-Path $ExileLensSrc)) {
  throw "ExileLens/src nao encontrado em: $ExileLensSrc"
}
if (-not (Test-Path $ExileLensLua)) {
  throw "ExileLens/runtime/lua nao encontrado em: $ExileLensLua"
}
if (-not (Test-Path $Entrypoint)) {
  throw "bridge_server.py nao encontrado em: $Entrypoint"
}

function Test-PyInstaller([string]$PyExe) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    & $PyExe -m PyInstaller --version *> $null
    return ($LASTEXITCODE -eq 0)
  } finally {
    $ErrorActionPreference = $prev
  }
}

$BuildPython = 'python'
if (-not (Test-PyInstaller $BuildPython)) {
  if (-not (Test-Path $VenvPython)) {
    Write-Host "Criando venv isolado em $VenvDir para o PyInstaller..."
    & python -m venv $VenvDir
    if ($LASTEXITCODE -ne 0) {
      throw 'Falha ao criar .venv para o sidecar.'
    }
  }
  if (-not (Test-PyInstaller $VenvPython)) {
    Write-Host 'Instalando PyInstaller no venv isolado do sidecar...'
    & $VenvPython -m pip install --upgrade pip pyinstaller
    if ($LASTEXITCODE -ne 0) {
      throw 'Falha ao instalar PyInstaller no venv do sidecar.'
    }
  }
  $BuildPython = $VenvPython
}

$ModeFlag = if ($OneFile) { '--onefile' } else { '--onedir' }

$ArgsList = @(
  '-m', 'PyInstaller',
  '--noconfirm',
  '--clean',
  '--console',
  $ModeFlag,
  '--name', 'pob-sidecar',
  '--distpath', $DistDir,
  '--workpath', $BuildDir,
  '--specpath', $BuildDir,
  '--paths', $ExileLensSrc,
  '--paths', $SidecarDir,
  '--add-data', "$ExileLensLua;runtime/lua",
  '--add-data', "$SidecarDir\trader_bridge.lua;.",
  '--collect-submodules', 'exilelens.items',
  '--collect-submodules', 'exilelens.pob',
  '--exclude-module', 'PySide6',
  '--exclude-module', 'PyQt6',
  '--exclude-module', 'PyQt5',
  '--exclude-module', 'tkinter',
  '--exclude-module', 'matplotlib',
  '--exclude-module', 'exilelens.ui',
  '--exclude-module', 'exilelens.filters',
  '--exclude-module', 'exilelens.updater',
  '--exclude-module', 'pytest',
  '--exclude-module', 'unittest',
  '--hidden-import', 'exilelens._version',
  '--hidden-import', 'exilelens.baseline',
  '--hidden-import', 'exilelens.build_source',
  '--hidden-import', 'exilelens.build_sources',
  '--hidden-import', 'exilelens.config',
  '--hidden-import', 'exilelens.engine',
  '--hidden-import', 'exilelens.errors',
  '--hidden-import', 'exilelens.metrics',
  '--hidden-import', 'exilelens.pob_discovery',
  '--hidden-import', 'exilelens.tooltip_perf',
  '--hidden-import', 'exilelens.worker',
  '--hidden-import', 'trader',
  $Entrypoint
)

Write-Host "Construindo pob-sidecar ($ModeFlag) usando $BuildPython..."
& $BuildPython @ArgsList
if ($LASTEXITCODE -ne 0) {
  throw "PyInstaller falhou com codigo $LASTEXITCODE"
}

$ExpectedExe = if ($OneFile) { Join-Path $DistDir 'pob-sidecar.exe' } else { Join-Path $DistDir 'pob-sidecar\pob-sidecar.exe' }
if (-not (Test-Path $ExpectedExe)) {
  throw "Executavel esperado nao encontrado apos o build: $ExpectedExe"
}

Write-Host "Build concluido em: $ExpectedExe"
