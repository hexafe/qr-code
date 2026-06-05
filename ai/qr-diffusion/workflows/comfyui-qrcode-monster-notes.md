# ComfyUI QR Code Monster Workflow Notes

Use this when a GUI workflow is easier than the Diffusers script.

## Required Nodes

- Checkpoint loader: SD 1.5-compatible base model.
- ControlNet loader: `monster-labs/control_v1p_sd15_qrcode_monster`.
- Load Image: `outputs/ai-qr-control/archiwum-qr-control.png`.
- Optional Load Image / img2img source: `outputs/ai-qr-control/pieczarka-village-init.png`.
- KSampler with 30-42 steps, CFG 6.5-8.0.
- ControlNet Apply with strength around `0.75-0.95`, start around `0.1`, end around `0.75`.
- Save Image into `outputs/ai-qr-candidates`.

## Prompt

Use `ai/qr-diffusion/prompts/pieczarka-village.txt`.

## Negative Prompt

Use `ai/qr-diffusion/prompts/negative.txt`.

## Acceptance Gate

After saving candidates:

```bash
node scripts/validate-ai-qr-candidates.mjs outputs/ai-qr-candidates ARCHIWUM
```

Only images that decode to `ARCHIWUM` are accepted.
