# AI QR Art Pipeline

## Goal

Generate a QR image that decodes to `ARCHIWUM` while visually reading as a natural Pieczargotchi pixel-art scene. The QR must be a composition guide for the whole image, not a pasted panel or wall plaque.

## Research-Driven Approach

- Use a short payload. QR art workflows have a much higher success rate with simple QR versions because the control pattern is less dense.
- Use high error correction and a clean QR control image for the model input.
- Use a QR-specific ControlNet model so the QR pattern influences the generated composition.
- Make the prompt contain objects that naturally match QR structure: windows, roofs, stones, paths, tree gaps, bridges, waterfall highlights, and moss tiles.
- Generate multiple candidates and validate every final PNG with a decoder. Do not accept a visually nice image unless it decodes.

## Model Stack

- ControlNet: `monster-labs/control_v1p_sd15_qrcode_monster`, subfolder `v2`
- Image reference adapter: `h94/IP-Adapter`, `models/ip-adapter_sd15.bin`
- Base model default: `stable-diffusion-v1-5/stable-diffusion-v1-5`
- Runtime: Hugging Face Diffusers, `StableDiffusionControlNetImg2ImgPipeline`, optional IP-Adapter image prompt
- Validation: local ZXing check via `scripts/check-zxing.mjs`

The default config is `ai/qr-diffusion/config/pieczarka-archive.json`.

## Runbook

### Windows

1. Install the full local runtime:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\setup.ps1
   ```

2. Launch the webapp and API:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\launch.ps1
   ```

3. Diagnose environment issues:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\doctor.ps1
   ```

### Manual

1. Generate deterministic QR control and init images:
   ```bash
   node scripts/generate-ai-qr-blueprints.mjs
   ```

2. Install the local diffusion runtime on a GPU machine:
   ```bash
   uv python install 3.12
   UV_CACHE_DIR=/tmp/uv-cache uv venv .venv --python 3.12
   UV_CACHE_DIR=/tmp/uv-cache uv pip install -r ai/qr-diffusion/requirements.txt --python .venv/bin/python
   npm run ai:prefetch
   ```

3. Generate candidates:
   ```bash
   npm run ai:generate
   ```
   This command uses CUDA automatically when available and fails fast when CUDA is unavailable. CPU generation is available by passing `--allow-cpu` directly to `ai/qr-diffusion/src/generate.py`, but the webapp requires an explicit slow CPU fallback confirmation before sending CPU jobs.

4. Validate candidates:
   ```bash
   node scripts/validate-ai-qr-candidates.mjs outputs/ai-qr-candidates ARCHIWUM
   ```

## Tuning Rules

- User-facing modes map to QR Code Monster guidance tradeoffs:
  - `max_hidden`: lower ControlNet scale and more attempts; visually subtle but rejects more outputs.
  - `balanced`: default guidance and denoising.
  - `readable`: higher ControlNet scale and lower denoising; more visible QR structure but higher scan rate.
- If an input image should remain recognizable, use `reference_mode=integrate`.
- If an input image should only guide color/style/composition, use `reference_mode=style`; this loads IP-Adapter and keeps the QR scene layout controlled by QR Code Monster.
- Every candidate must pass decoder validation. Non-decoding outputs are internal rejects, not user candidates.
- If QR is too obvious: lower `controlnet_conditioning_scale`, increase `control_guidance_start`, lower `control_guidance_end`, and use more natural scene structures in the prompt.
- If QR does not decode: raise `controlnet_conditioning_scale`, lower `strength`, use fewer distractor prompt elements, and generate more candidates.
- If the output looks like a QR on a sign: add `signboard`, `plaque`, `poster`, and `flat rectangular panel` to the negative prompt.
- If finders are too visible: add more square natural motifs in the whole scene, not around only one area.
- For QR Code Monster v2, use the black-on-gray control image `outputs/ai-qr-control/archiwum-qr-control-gray.png`; this avoids conditioning the model toward a pasted white QR panel. Keep `archiwum-qr-control.png` only as a high-contrast fallback if candidates stop decoding.
