# QR Code Art Generator

A local-first QR code art generator for Windows. It combines a React webapp, a Python Stable Diffusion backend, QR Code Monster ControlNet, and decoder validation so generated images can hide a scanner-readable QR payload inside a natural scene.

## What It Does

- Generates AI QR art with Stable Diffusion 1.5 + QR Code Monster ControlNet.
- Supports Max hidden, Balanced, and Readable QR generation modes.
- Uses uploaded images either as the img2img base or as IP-Adapter style guidance.
- Defaults to payload `ARCHIWUM` for the Pieczargotchi archive scene.
- Runs a local FastAPI backend and a local Vite webapp from one launcher.
- Downloads all required Python packages and Hugging Face model weights during setup.
- Validates generated attempts with ZXing and only exposes images that decode correctly as usable candidates.
- Generates QR matrices from URL/text payloads with high error correction by default.
- Embeds the QR into an image using luma-preserving halftone and soft-blend modes.

## Windows Quick Start

Requirements:

- Windows 10/11 x64
- NVIDIA GPU with current driver is strongly recommended for AI generation.
- CPU fallback is available after an explicit warning, but Stable Diffusion can be very slow without CUDA.
- Internet access for npm, PyTorch, uv, and Hugging Face downloads

```powershell
git clone https://github.com/hexafe/qr-code.git
cd qr-code
powershell -ExecutionPolicy Bypass -File .\setup.ps1
powershell -ExecutionPolicy Bypass -File .\launch.ps1
```

`setup.ps1` installs portable Node.js, installs `uv`, creates `.venv`, installs PyTorch, installs the diffusion backend, builds the webapp, and downloads Stable Diffusion + QR Code Monster weights into `.models\huggingface`. If CUDA is not available, setup continues and the webapp exposes a slow CPU fallback option.

`launch.ps1` starts:

- API: `http://127.0.0.1:7865`
- Webapp: `http://127.0.0.1:5173`

Use `doctor.ps1` to diagnose the local environment:

```powershell
powershell -ExecutionPolicy Bypass -File .\doctor.ps1
```

## Linux/Developer Quick Start

```bash
npm install
npm run dev
```

Then open the Vite URL printed by the dev server.

## Useful Commands

```bash
npm run build
npm run test
npm run typecheck
npm run ai:blueprints
npm run ai:prefetch
npm run ai:api
npm run ai:generate
```

CLI example after installing/building dependencies:

```bash
npm run build -w @qrart/core
npm run build -w @qrart/cli
node packages/cli/dist/index.js --input sample.png --output qr-art.png --payload https://example.com
```

## Project Layout

- `apps/web` - React editor, canvas preview, browser validation helpers.
- `ai/qr-diffusion` - Stable Diffusion QR generation backend and Windows runtime requirements.
- `scripts` - QR control generation, model prefetch, ZXing validation, and runtime helpers.
- `packages/core` - QR matrix generation, protected-module maps, embedding engine, scoring.
- `packages/cli` - PNG batch generator that reuses `@qrart/core`.
- `docs` - research, architecture, and implementation notes.
