[CmdletBinding()]
param(
  [string]$NodeVersion = "24.16.0",
  [string]$TorchVersion = "2.10.0",
  [string]$TorchVisionVersion = "0.25.0",
  [string]$CudaWheel = "cu128"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

function Write-Step([string]$Message) {
  Write-Host ""
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Add-PathFront([string]$PathToAdd) {
  if ($env:Path -notlike "*$PathToAdd*") {
    $env:Path = "$PathToAdd;$env:Path"
  }
}

function Get-PortableNode {
  $tools = Join-Path $Root ".tools"
  $nodeDir = Join-Path $tools "node-v$NodeVersion-win-x64"
  $nodeExe = Join-Path $nodeDir "node.exe"

  if (!(Test-Path $nodeExe)) {
    Write-Step "Downloading portable Node.js $NodeVersion"
    New-Item -ItemType Directory -Force -Path $tools | Out-Null
    $zip = Join-Path $tools "node-v$NodeVersion-win-x64.zip"
    $url = "https://nodejs.org/dist/v$NodeVersion/node-v$NodeVersion-win-x64.zip"
    Invoke-WebRequest -Uri $url -OutFile $zip
    Expand-Archive -Force -Path $zip -DestinationPath $tools
  }

  Add-PathFront $nodeDir
  return @{
    Node = $nodeExe
    Npm = Join-Path $nodeDir "npm.cmd"
  }
}

function Get-UvExe {
  $uv = Get-Command uv -ErrorAction SilentlyContinue
  if ($uv) {
    return $uv.Source
  }

  Write-Step "Installing uv user-scope"
  powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
  $uvDir = Join-Path $env:USERPROFILE ".local\bin"
  Add-PathFront $uvDir
  $uv = Get-Command uv -ErrorAction SilentlyContinue

  if (!$uv) {
    throw "uv was installed but is not visible on PATH. Restart PowerShell and run setup.ps1 again."
  }

  return $uv.Source
}

Write-Step "Checking NVIDIA GPU"
$nvidia = Get-Command nvidia-smi -ErrorAction SilentlyContinue
if (!$nvidia) {
  Write-Warning "nvidia-smi was not found. CUDA acceleration will not be available unless the NVIDIA driver is installed."
} else {
  & $nvidia.Source
}

$nodeTools = Get-PortableNode
$uv = Get-UvExe

Write-Step "Installing Python 3.12 and creating .venv"
& $uv python install 3.12
& $uv venv .venv --python 3.12
$python = Join-Path $Root ".venv\Scripts\python.exe"

Write-Step "Installing PyTorch CUDA wheels"
& $uv pip install --python $python "torch==$TorchVersion" "torchvision==$TorchVisionVersion" --index-url "https://download.pytorch.org/whl/$CudaWheel"

Write-Step "Installing QR diffusion runtime"
& $uv pip install --python $python -r "ai\qr-diffusion\requirements-runtime.txt"

Write-Step "Checking PyTorch acceleration"
$cuda = & $python -c "import torch; print(torch.cuda.is_available()); print(torch.version.cuda); print(torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'NO CUDA')"
Write-Host $cuda
if ($cuda[0] -ne "True") {
  Write-Warning "PyTorch installed, but CUDA is not available. The web app will offer slow CPU generation after explicit confirmation."
}

Write-Step "Installing Node dependencies"
& $nodeTools.Npm install

Write-Step "Building workspace"
& $nodeTools.Npm run build

Write-Step "Generating QR control blueprints"
& $nodeTools.Npm run ai:blueprints

Write-Step "Prefetching Stable Diffusion and QR Code Monster models"
& $nodeTools.Npm run ai:prefetch

Write-Step "Running environment doctor"
& powershell -ExecutionPolicy Bypass -File ".\doctor.ps1"

Write-Host ""
Write-Host "Setup complete. Run .\launch.ps1 to start the QR Code Art Generator." -ForegroundColor Green
