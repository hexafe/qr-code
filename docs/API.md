# Local API

The Windows launcher starts the API on `http://127.0.0.1:7865` by default.

## Endpoints

- `GET /api/health` - reports Python, torch, CUDA, GPU, VRAM, Node, and model cache location.
- `GET /api/defaults` - returns the default generation config and prompt files.
- `POST /api/jobs` - queues one AI QR generation job.
- `GET /api/jobs/{id}` - returns current job state, logs, and candidate metadata.
- `GET /api/jobs/{id}/events` - server-sent progress stream.
- `POST /api/jobs/{id}/cancel` - cancels a queued or running job.
- `GET /api/jobs/{id}/files/{file_name}` - downloads a generated candidate PNG.

## Job Request

```json
{
  "payload": "ARCHIWUM",
  "preset": "preview",
  "num_candidates": 4,
  "seed": 421337,
  "strength": 0.74,
  "controlnet_conditioning_scale": 0.82,
  "prompt": "pixel art mushroom village...",
  "negative_prompt": "signboard, plaque, poster..."
}
```

Preset defaults:

- `preview`: 768x768, 4 candidates, 24 steps.
- `final`: 1024x1024, 12 candidates, 36 steps.

The backend runs one Stable Diffusion job at a time. Each candidate is validated with ZXing; the web UI marks candidates that decode to the requested payload.
