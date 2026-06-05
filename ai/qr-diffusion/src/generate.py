#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import os
import random
import subprocess
import sys
from pathlib import Path

from PIL import Image


def fail_missing_runtime(error: BaseException) -> None:
    print("Missing local diffusion runtime.", file=sys.stderr)
    print("Install it on a GPU-capable machine with:", file=sys.stderr)
    print("  uv python install 3.12", file=sys.stderr)
    print("  UV_CACHE_DIR=/tmp/uv-cache uv venv .venv --python 3.12", file=sys.stderr)
    print("  UV_CACHE_DIR=/tmp/uv-cache uv pip install -r ai/qr-diffusion/requirements.txt --python .venv/bin/python", file=sys.stderr)
    print("  npm run ai:prefetch", file=sys.stderr)
    print("", file=sys.stderr)
    print(f"Import error: {error}", file=sys.stderr)
    raise SystemExit(2)


try:
    import torch
    from diffusers import ControlNetModel, DPMSolverMultistepScheduler, StableDiffusionControlNetImg2ImgPipeline
except Exception as error:  # pragma: no cover - runtime availability check
    fail_missing_runtime(error)


def read_text(path: str) -> str:
    return Path(path).read_text(encoding="utf-8").strip()


def load_config(path: str) -> dict:
    with open(path, "r", encoding="utf-8") as handle:
        return json.load(handle)


def validate_png(repo_root: Path, file_path: Path, expected: str) -> tuple[bool, str]:
    result = subprocess.run(
        ["node", "scripts/check-zxing.mjs", str(file_path)],
        cwd=repo_root,
        check=False,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )

    if result.returncode == 0:
        decoded = result.stdout.strip()
        return decoded == expected, decoded

    return False, result.stderr.strip()


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate QR art candidates with Hugging Face Diffusers and QR ControlNet.")
    parser.add_argument("--config", default="ai/qr-diffusion/config/pieczarka-archive.json")
    parser.add_argument("--device", default=None)
    parser.add_argument("--allow-cpu", action="store_true", help="Allow very slow CPU generation when no CUDA GPU is available.")
    parser.add_argument("--validate", action="store_true", help="Run ZXing validation after each candidate.")
    args = parser.parse_args()

    repo_root = Path.cwd()
    config = load_config(args.config)
    output_dir = repo_root / config["output_dir"]
    output_dir.mkdir(parents=True, exist_ok=True)

    device = args.device or ("cuda" if torch.cuda.is_available() else "cpu")
    if device == "cpu" and not args.allow_cpu:
        print("No CUDA device detected. Full QR diffusion generation is GPU-oriented.", file=sys.stderr)
        print("Run on a CUDA machine, or pass --allow-cpu for a very slow local smoke run.", file=sys.stderr)
        raise SystemExit(3)

    dtype = torch.float16 if device == "cuda" else torch.float32

    controlnet_kwargs = {
        "torch_dtype": dtype,
        "use_safetensors": True,
    }
    if config.get("controlnet_subfolder"):
        controlnet_kwargs["subfolder"] = config["controlnet_subfolder"]

    controlnet = ControlNetModel.from_pretrained(config["controlnet_model"], **controlnet_kwargs)
    pipe = StableDiffusionControlNetImg2ImgPipeline.from_pretrained(
        config["base_model"],
        controlnet=controlnet,
        torch_dtype=dtype,
        use_safetensors=True,
        safety_checker=None,
        requires_safety_checker=False,
    )
    pipe.scheduler = DPMSolverMultistepScheduler.from_config(pipe.scheduler.config)
    pipe = pipe.to(device)

    if device == "cuda":
        pipe.enable_attention_slicing()
        try:
            pipe.enable_xformers_memory_efficient_attention()
        except Exception:
            pass

    control_image = Image.open(repo_root / config["control_image"]).convert("RGB").resize((config["width"], config["height"]))
    init_image = Image.open(repo_root / config["init_image"]).convert("RGB").resize((config["width"], config["height"]))
    ip_adapter_image = None
    if config.get("ip_adapter_image"):
        pipe.load_ip_adapter(
            config["ip_adapter_model"],
            subfolder=config.get("ip_adapter_subfolder", "models"),
            weight_name=config.get("ip_adapter_weight_name", "ip-adapter_sd15.bin"),
        )
        pipe.set_ip_adapter_scale(float(config.get("ip_adapter_scale", 0.32)))
        ip_adapter_image = Image.open(repo_root / config["ip_adapter_image"]).convert("RGB")

    prompt = read_text(config["prompt_file"])
    negative_prompt = read_text(config["negative_prompt_file"])
    base_seed = int(config["seed"])
    target_passes = int(config.get("target_passes", config["num_candidates"]))
    passed_results = 0
    random.seed(base_seed)

    results = []
    for index in range(int(config["num_candidates"])):
        seed = base_seed + index * 9973
        generator = torch.Generator(device=device).manual_seed(seed)
        pipe_kwargs = {
            "prompt": prompt,
            "negative_prompt": negative_prompt,
            "image": init_image,
            "control_image": control_image,
            "num_inference_steps": int(config["steps"]),
            "guidance_scale": float(config["guidance_scale"]),
            "strength": float(config["strength"]),
            "controlnet_conditioning_scale": float(config["controlnet_conditioning_scale"]),
            "control_guidance_start": float(config["control_guidance_start"]),
            "control_guidance_end": float(config["control_guidance_end"]),
            "generator": generator,
        }
        if ip_adapter_image is not None:
            pipe_kwargs["ip_adapter_image"] = ip_adapter_image

        image = pipe(**pipe_kwargs).images[0]

        file_path = output_dir / f"pieczarka-archiwum-{index:03d}-seed-{seed}.png"
        image.save(file_path)

        validation = {"ok": None, "decoded": None}
        if args.validate:
            ok, decoded = validate_png(repo_root, file_path, config["payload"])
            validation = {"ok": ok, "decoded": decoded}

        result = {
            "index": index,
            "seed": seed,
            "file": str(file_path.relative_to(repo_root)),
            "file_name": file_path.name,
            **validation,
        }
        results.append(result)
        print(json.dumps(result, ensure_ascii=False), flush=True)

        if validation["ok"] is True:
            passed_results += 1
            if target_passes > 0 and passed_results >= target_passes:
                break

    manifest = {
        "config": config,
        "device": device,
        "results": results,
        "passed_results": passed_results,
    }
    (output_dir / "generation-manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
