#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path


BASE_ALLOW_PATTERNS = [
    "model_index.json",
    "scheduler/**",
    "tokenizer/**",
    "text_encoder/*.json",
    "text_encoder/*.safetensors",
    "text_encoder/**/*.json",
    "text_encoder/**/*.safetensors",
    "unet/*.json",
    "unet/*.safetensors",
    "unet/**/*.json",
    "unet/**/*.safetensors",
    "vae/*.json",
    "vae/*.safetensors",
    "vae/**/*.json",
    "vae/**/*.safetensors",
]

BASE_BIN_PATTERNS = [
    "text_encoder/*.bin",
    "text_encoder/**/*.bin",
    "unet/*.bin",
    "unet/**/*.bin",
    "vae/*.bin",
    "vae/**/*.bin",
]


def load_config(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def main() -> None:
    parser = argparse.ArgumentParser(description="Download model snapshots needed by the QR ControlNet pipeline.")
    parser.add_argument("--config", default="ai/qr-diffusion/config/pieczarka-archive.json")
    parser.add_argument("--full", action="store_true", help="Download full model snapshots instead of only Diffusers safetensors assets.")
    parser.add_argument("--include-bin", action="store_true", help="Also download PyTorch .bin weights as a fallback.")
    args = parser.parse_args()

    repo_root = Path.cwd()
    os.environ.setdefault("HF_HOME", str(repo_root / ".models" / "huggingface"))

    try:
        from huggingface_hub import snapshot_download
    except Exception as error:  # pragma: no cover - runtime availability check
        print("Missing huggingface_hub. Install ai/qr-diffusion/requirements.txt first.", file=sys.stderr)
        print(f"Import error: {error}", file=sys.stderr)
        raise SystemExit(2)

    config = load_config(repo_root / args.config)
    base_patterns = BASE_ALLOW_PATTERNS + BASE_BIN_PATTERNS if args.include_bin else BASE_ALLOW_PATTERNS
    downloads = [
        {
            "name": "base",
            "repo_id": config["base_model"],
            "allow_patterns": None if args.full else base_patterns,
        },
        {
            "name": "controlnet",
            "repo_id": config["controlnet_model"],
            "allow_patterns": None
            if args.full or not config.get("controlnet_subfolder")
            else [
                f"{config['controlnet_subfolder']}/config.json",
                f"{config['controlnet_subfolder']}/*.safetensors",
            ],
        },
    ]
    if config.get("ip_adapter_model"):
        subfolder = config.get("ip_adapter_subfolder", "models")
        weight_name = config.get("ip_adapter_weight_name", "ip-adapter_sd15.bin")
        downloads.append(
            {
                "name": "ip_adapter",
                "repo_id": config["ip_adapter_model"],
                "allow_patterns": None
                if args.full
                else [
                    f"{subfolder}/{weight_name}",
                    f"{subfolder}/image_encoder/**",
                ],
            }
        )

    for item in downloads:
        print(f"Downloading {item['name']} model: {item['repo_id']}", flush=True)
        local_path = snapshot_download(
            repo_id=item["repo_id"],
            allow_patterns=item["allow_patterns"],
            local_files_only=False,
        )
        print(f"{item['name']} cached at {local_path}", flush=True)


if __name__ == "__main__":
    main()
