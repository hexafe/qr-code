[CmdletBinding()]
param()

$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

function Print-Check([string]$Name, [scriptblock]$Check) {
  Write-Host ""
  Write-Host "[$Name]" -ForegroundColor Cyan
  try {
    & $Check
  } catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
  }
}

$portable = Get-ChildItem -Path ".tools" -Filter "node-v*-win-x64" -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
if ($portable) {
  $env:Path = "$($portable.FullName);$env:Path"
}

Print-Check "Node" {
  & node --version
  & npm --version
}

Print-Check "NVIDIA" {
  & nvidia-smi
}

Print-Check "Python Runtime" {
  if (!(Test-Path ".venv\Scripts\python.exe")) {
    throw ".venv\Scripts\python.exe not found"
  }
  & ".venv\Scripts\python.exe" -c "import sys; print(sys.version)"
}

Print-Check "Torch CUDA" {
  & ".venv\Scripts\python.exe" -c "import torch, torchvision; print('torch', torch.__version__); print('torchvision', torchvision.__version__); print('cuda', torch.cuda.is_available()); print('cuda_version', torch.version.cuda); print('device', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'NONE')"
}

Print-Check "Diffusion Runtime" {
  & ".venv\Scripts\python.exe" -c "import diffusers, transformers, fastapi, uvicorn; print('diffusers', diffusers.__version__); print('transformers', transformers.__version__); print('fastapi', fastapi.__version__)"
}

Print-Check "Model Cache" {
  $cache = ".models\huggingface\hub"
  if (!(Test-Path $cache)) {
    throw "$cache not found"
  }
  Get-ChildItem $cache -Directory | Where-Object { $_.Name -like "models--*" } | Select-Object Name
}

Write-Host ""
Write-Host "Expected launch command: .\launch.ps1" -ForegroundColor Green
