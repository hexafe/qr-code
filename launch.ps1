[CmdletBinding()]
param(
  [int]$ApiPort = 7865,
  [int]$WebPort = 5173,
  [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

function Resolve-NodeTools {
  $portable = Get-ChildItem -Path ".tools" -Filter "node-v*-win-x64" -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
  if ($portable) {
    $nodeDir = $portable.FullName
    $env:Path = "$nodeDir;$env:Path"
    return @{
      Node = Join-Path $nodeDir "node.exe"
      Npm = Join-Path $nodeDir "npm.cmd"
    }
  }

  return @{
    Node = "node"
    Npm = "npm.cmd"
  }
}

if (!(Test-Path ".venv\Scripts\python.exe")) {
  throw ".venv is missing. Run .\setup.ps1 first."
}

$tools = Resolve-NodeTools
$apiArgs = @("scripts/run-python.mjs", "ai/qr-diffusion/src/server.py", "--host", "127.0.0.1", "--port", "$ApiPort")
$webArgs = @("run", "dev", "-w", "@qrart/web", "--", "--host", "127.0.0.1", "--port", "$WebPort")

Write-Host "Starting QR API on http://127.0.0.1:$ApiPort"
$api = Start-Process -FilePath $tools.Node -ArgumentList $apiArgs -WorkingDirectory $Root -PassThru

Write-Host "Starting web app on http://127.0.0.1:$WebPort"
$web = Start-Process -FilePath $tools.Npm -ArgumentList $webArgs -WorkingDirectory $Root -PassThru

try {
  for ($i = 0; $i -lt 60; $i++) {
    try {
      Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$ApiPort/api/health" | Out-Null
      break
    } catch {
      Start-Sleep -Milliseconds 500
    }
  }

  if (!$NoBrowser) {
    Start-Process "http://127.0.0.1:$WebPort/"
  }

  Write-Host "Launcher is running. Close this window or press Ctrl+C to stop child processes."
  while (!$api.HasExited -and !$web.HasExited) {
    Start-Sleep -Seconds 1
  }
} finally {
  if (!$api.HasExited) {
    Stop-Process -Id $api.Id -Force -ErrorAction SilentlyContinue
  }
  if (!$web.HasExited) {
    Stop-Process -Id $web.Id -Force -ErrorAction SilentlyContinue
  }
}
