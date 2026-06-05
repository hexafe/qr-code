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
  "readability_mode": "balanced",
  "reference_mode": "style",
  "reference_image_data_url": "data:image/png;base64,...",
  "num_candidates": 4,
  "seed": 421337,
  "strength": 0.74,
  "controlnet_conditioning_scale": 0.82,
  "allow_cpu": false,
  "prompt": "pixel art mushroom village...",
  "negative_prompt": "signboard, plaque, poster..."
}
```

Preset defaults:

- `preview`: 768x768, 4 candidates, 24 steps.
- `final`: 1024x1024, 12 candidates, 36 steps.

QR visibility modes:

- `max_hidden`: lower QR ControlNet weight, more denoising, more internal attempts.
- `balanced`: default tradeoff between visual blending and decoder reliability.
- `readable`: stronger QR ControlNet weight and lower denoising for easier scanning.

Reference modes:

- `style`: uploaded image is passed through IP-Adapter as image/style guidance while the QR scene is generated.
- `integrate`: uploaded image is used as the img2img init image and the QR structure is blended into it.
- `none`: ignore uploaded image and use the generated Pieczargotchi scene init image.

The backend runs one Stable Diffusion job at a time. It may generate more internal attempts than requested candidates. Every PNG is validated with ZXing, and only candidates that decode to the requested payload are returned in `results`. Rejected images are counted in `rejected_count` but are not shown as usable candidates.

Runtime behavior:

- If CUDA is available, jobs run on CUDA automatically.
- If CUDA is not available and `allow_cpu` is `false`, `POST /api/jobs` returns `409` with `CUDA is not available. Enable slow CPU generation to continue.`
- If CUDA is not available and `allow_cpu` is `true`, the backend starts the same validation workflow on CPU. This is a fallback path and can be very slow.
