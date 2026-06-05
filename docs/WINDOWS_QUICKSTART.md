# Windows Quick Start

This repo is designed to be cloned from GitHub and launched from PowerShell.

## Supported Target

- Windows 10/11 x64
- NVIDIA GPU with working `nvidia-smi` is strongly recommended
- Current NVIDIA driver compatible with CUDA 12.x PyTorch wheels for fast generation
- Internet access for npm, uv, PyTorch wheels, and Hugging Face model downloads

CPU generation is intentionally not the default. Stable Diffusion + ControlNet candidate generation is GPU-oriented, but the webapp can run a slow CPU fallback after explicit confirmation.

## Install

```powershell
git clone https://github.com/hexafe/qr-code.git
cd qr-code
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

The setup script performs user-scope installation only:

- Downloads portable Node.js into `.tools`.
- Installs `uv` if it is not available.
- Installs Python 3.12 and creates `.venv`.
- Installs CUDA PyTorch and the QR diffusion runtime.
- Runs `npm install` and `npm run build`.
- Generates QR control blueprints.
- Downloads Stable Diffusion 1.5 and QR Code Monster v2 into `.models\huggingface`.
- Checks `torch.cuda.is_available()` and warns when CUDA is not available.

## Launch

```powershell
powershell -ExecutionPolicy Bypass -File .\launch.ps1
```

The launcher starts the local backend and webapp:

- API: `http://127.0.0.1:7865`
- Webapp: `http://127.0.0.1:5173`

## Diagnose

```powershell
powershell -ExecutionPolicy Bypass -File .\doctor.ps1
```

Use this when setup or generation fails. It checks Node, npm, NVIDIA driver visibility, Python, PyTorch CUDA, Diffusers, FastAPI, and model cache presence.

## Models

Default models:

- Base model: `stable-diffusion-v1-5/stable-diffusion-v1-5`
- ControlNet: `monster-labs/control_v1p_sd15_qrcode_monster`, subfolder `v2`

Model weights are not committed to Git. They are cached locally under `.models\huggingface`.
