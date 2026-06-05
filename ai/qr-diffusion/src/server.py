#!/usr/bin/env python3
from __future__ import annotations

import argparse
import base64
import binascii
import json
import os
import queue
import shutil
import subprocess
import sys
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from PIL import Image
from pydantic import BaseModel, Field


REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_CONFIG = REPO_ROOT / "ai" / "qr-diffusion" / "config" / "pieczarka-archive.json"
JOBS_DIR = REPO_ROOT / "outputs" / "ai-qr-jobs"
NODE = shutil.which("node") or "node"
PYTHON = sys.executable
CUDA_UNAVAILABLE_MESSAGE = "CUDA is not available. Enable slow CPU generation to continue."

READABILITY_PRESETS: dict[str, dict[str, Any]] = {
    "max_hidden": {
        "controlnet_conditioning_scale": 0.68,
        "control_guidance_start": 0.18,
        "control_guidance_end": 0.66,
        "strength": 0.84,
        "guidance_scale": 7.6,
        "attempt_multiplier": 4,
        "ip_adapter_scale": 0.42,
    },
    "balanced": {
        "controlnet_conditioning_scale": 0.86,
        "control_guidance_start": 0.1,
        "control_guidance_end": 0.8,
        "strength": 0.74,
        "guidance_scale": 7.2,
        "attempt_multiplier": 3,
        "ip_adapter_scale": 0.32,
    },
    "readable": {
        "controlnet_conditioning_scale": 1.15,
        "control_guidance_start": 0.0,
        "control_guidance_end": 0.95,
        "strength": 0.58,
        "guidance_scale": 6.8,
        "attempt_multiplier": 2,
        "ip_adapter_scale": 0.22,
    },
}


class JobRequest(BaseModel):
    payload: str = Field(default="ARCHIWUM", min_length=1, max_length=180)
    prompt: str | None = Field(default=None, max_length=5000)
    negative_prompt: str | None = Field(default=None, max_length=5000)
    preset: Literal["preview", "final"] = "preview"
    readability_mode: Literal["max_hidden", "balanced", "readable"] = "balanced"
    reference_mode: Literal["none", "integrate", "style"] = "none"
    reference_image_data_url: str | None = Field(default=None, max_length=16_000_000)
    num_candidates: int | None = Field(default=None, ge=1, le=24)
    seed: int | None = Field(default=None, ge=0, le=2_147_483_647)
    width: int | None = Field(default=None, ge=512, le=1536)
    height: int | None = Field(default=None, ge=512, le=1536)
    steps: int | None = Field(default=None, ge=8, le=80)
    guidance_scale: float | None = Field(default=None, ge=1.0, le=20.0)
    strength: float | None = Field(default=None, ge=0.15, le=0.95)
    controlnet_conditioning_scale: float | None = Field(default=None, ge=0.05, le=2.0)
    control_guidance_start: float | None = Field(default=None, ge=0.0, le=1.0)
    control_guidance_end: float | None = Field(default=None, ge=0.0, le=1.0)
    allow_cpu: bool = False


class JobRecord:
    def __init__(self, job_id: str, request: JobRequest, job_dir: Path) -> None:
        self.id = job_id
        self.request = request
        self.job_dir = job_dir
        self.status: Literal["queued", "running", "succeeded", "failed", "cancelled"] = "queued"
        self.created_at = datetime.now(timezone.utc).isoformat()
        self.updated_at = self.created_at
        self.progress = "queued"
        self.error: str | None = None
        self.results: list[dict[str, Any]] = []
        self.attempted_count = 0
        self.rejected_count = 0
        self.logs: list[str] = []
        self.process: subprocess.Popen[str] | None = None
        self.cancel_requested = False
        self.lock = threading.Lock()

    def update(self, **changes: Any) -> None:
        with self.lock:
            for key, value in changes.items():
                setattr(self, key, value)
            self.updated_at = datetime.now(timezone.utc).isoformat()

    def append_log(self, line: str) -> None:
        with self.lock:
            self.logs.append(line)
            self.logs = self.logs[-120:]
            self.updated_at = datetime.now(timezone.utc).isoformat()

    def record_candidate(self, result: dict[str, Any]) -> None:
        with self.lock:
            self.attempted_count += 1
            if result.get("ok") is True:
                file_name = result.get("file_name")
                if file_name:
                    result["url"] = f"/api/jobs/{self.id}/files/{file_name}"
                self.results.append(result)
            else:
                self.rejected_count += 1
            self.updated_at = datetime.now(timezone.utc).isoformat()

    def snapshot(self) -> dict[str, Any]:
        with self.lock:
            request = self.request.model_dump(exclude={"reference_image_data_url"})
            request["has_reference_image"] = self.request.reference_image_data_url is not None
            return {
                "id": self.id,
                "status": self.status,
                "created_at": self.created_at,
                "updated_at": self.updated_at,
                "progress": self.progress,
                "error": self.error,
                "request": request,
                "results": list(self.results),
                "attempted_count": self.attempted_count,
                "rejected_count": self.rejected_count,
                "logs": list(self.logs[-40:]),
            }


jobs: dict[str, JobRecord] = {}
job_queue: queue.Queue[str] = queue.Queue()

app = FastAPI(title="QR Art Generator API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def load_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def read_text(path: str) -> str:
    return (REPO_ROOT / path).read_text(encoding="utf-8").strip()


def write_reference_image(job: JobRecord) -> Path | None:
    if not job.request.reference_image_data_url or job.request.reference_mode == "none":
        return None

    raw = job.request.reference_image_data_url
    if "," in raw and raw.startswith("data:"):
        raw = raw.split(",", 1)[1]

    try:
        data = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError) as error:
        raise RuntimeError("Reference image is not valid base64 data.") from error

    reference_path = job.job_dir / "reference.png"
    reference_path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = job.job_dir / "reference-upload"
    temp_path.write_bytes(data)

    try:
        image = Image.open(temp_path).convert("RGB")
        image.save(reference_path)
    finally:
        temp_path.unlink(missing_ok=True)

    return reference_path


def apply_preset(config: dict[str, Any], request: JobRequest) -> None:
    if request.preset == "preview":
        config.update({"width": 768, "height": 768, "num_candidates": 4, "steps": 24})
    else:
        config.update({"width": 1024, "height": 1024, "num_candidates": 12, "steps": 36})

    readability = READABILITY_PRESETS[request.readability_mode]
    config.update(
        {
            "controlnet_conditioning_scale": readability["controlnet_conditioning_scale"],
            "control_guidance_start": readability["control_guidance_start"],
            "control_guidance_end": readability["control_guidance_end"],
            "strength": readability["strength"],
            "guidance_scale": readability["guidance_scale"],
            "ip_adapter_scale": readability["ip_adapter_scale"],
        }
    )

    for key in [
        "seed",
        "width",
        "height",
        "steps",
        "guidance_scale",
        "strength",
        "controlnet_conditioning_scale",
        "control_guidance_start",
        "control_guidance_end",
    ]:
        value = getattr(request, key)
        if value is not None:
            config[key] = value

    target_passes = int(request.num_candidates or config["num_candidates"])
    attempt_multiplier = int(readability["attempt_multiplier"])
    config["target_passes"] = target_passes
    config["num_candidates"] = max(target_passes, target_passes * attempt_multiplier)
    config["payload"] = request.payload


def run_blueprints(job: JobRecord, config: dict[str, Any]) -> None:
    control_dir = job.job_dir / "control"
    env = os.environ.copy()
    env["QRART_PAYLOAD"] = job.request.payload
    env["QRART_BLUEPRINT_SIZE"] = str(config["width"])
    env["QRART_BLUEPRINT_OUT_DIR"] = str(control_dir.relative_to(REPO_ROOT)).replace("\\", "/")

    job.update(progress="building QR control images")
    result = subprocess.run(
        [NODE, "scripts/generate-ai-qr-blueprints.mjs"],
        cwd=REPO_ROOT,
        env=env,
        check=False,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    job.append_log(result.stdout.strip())

    if result.returncode != 0:
        raise RuntimeError("QR control blueprint generation failed.")

    blueprint = load_json(control_dir / "blueprint.json")
    config["control_image"] = blueprint["controlImage"]
    config["init_image"] = blueprint["initImage"]


def prepare_job_config(job: JobRecord) -> Path:
    config = load_json(DEFAULT_CONFIG)
    apply_preset(config, job.request)
    reference_path = write_reference_image(job)

    output_dir = job.job_dir / "candidates"
    config["output_dir"] = str(output_dir.relative_to(REPO_ROOT)).replace("\\", "/")

    prompt_file = job.job_dir / "prompt.txt"
    negative_file = job.job_dir / "negative.txt"
    prompt_file.write_text(job.request.prompt or read_text(config["prompt_file"]), encoding="utf-8")
    negative_file.write_text(job.request.negative_prompt or read_text(config["negative_prompt_file"]), encoding="utf-8")
    config["prompt_file"] = str(prompt_file.relative_to(REPO_ROOT)).replace("\\", "/")
    config["negative_prompt_file"] = str(negative_file.relative_to(REPO_ROOT)).replace("\\", "/")

    run_blueprints(job, config)
    if reference_path and job.request.reference_mode == "integrate":
        config["init_image"] = str(reference_path.relative_to(REPO_ROOT)).replace("\\", "/")
    elif reference_path and job.request.reference_mode == "style":
        config["ip_adapter_image"] = str(reference_path.relative_to(REPO_ROOT)).replace("\\", "/")

    config_path = job.job_dir / "config.json"
    write_json(config_path, config)
    return config_path


def run_generation(job: JobRecord, config_path: Path) -> None:
    args = [
        PYTHON,
        str(REPO_ROOT / "ai" / "qr-diffusion" / "src" / "generate.py"),
        "--config",
        str(config_path.relative_to(REPO_ROOT)).replace("\\", "/"),
        "--validate",
    ]
    if job.request.allow_cpu:
        args.append("--allow-cpu")

    env = os.environ.copy()
    env.setdefault("HF_HOME", str(REPO_ROOT / ".models" / "huggingface"))

    creationflags = subprocess.CREATE_NEW_PROCESS_GROUP if sys.platform == "win32" else 0
    job.update(progress="generating candidates")
    process = subprocess.Popen(
        args,
        cwd=REPO_ROOT,
        env=env,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        bufsize=1,
        creationflags=creationflags,
    )
    job.update(process=process)

    assert process.stdout is not None
    for raw_line in process.stdout:
        line = raw_line.strip()
        if not line:
            continue

        if job.cancel_requested:
            process.terminate()
            break

        try:
            result = json.loads(line)
        except json.JSONDecodeError:
            job.append_log(line)
            continue

        job.record_candidate(result)
        job.update(progress=f"{len(job.results)} readable / {job.attempted_count} tested")

    code = process.wait()
    job.update(process=None)

    if job.cancel_requested:
        job.update(status="cancelled", progress="cancelled")
        return

    if code != 0:
        raise RuntimeError(f"Generation failed with exit code {code}.")

    if not job.results:
        raise RuntimeError("No generated image passed QR readability validation.")

    target = int(job.request.num_candidates or 0)
    progress = "done" if not target or len(job.results) >= target else f"done with {len(job.results)} readable candidates"
    job.update(status="succeeded", progress=progress)


def worker_loop() -> None:
    while True:
        job_id = job_queue.get()
        job = jobs[job_id]

        try:
            if job.cancel_requested:
                job.update(status="cancelled", progress="cancelled before start")
                continue

            job.update(status="running", progress="preparing job")
            job.job_dir.mkdir(parents=True, exist_ok=True)
            config_path = prepare_job_config(job)
            run_generation(job, config_path)
        except Exception as error:
            if job.cancel_requested:
                job.update(status="cancelled", progress="cancelled")
            else:
                job.append_log(str(error))
                job.update(status="failed", progress="failed", error=str(error))
        finally:
            job_queue.task_done()


threading.Thread(target=worker_loop, daemon=True).start()


def probe_torch(timeout_seconds: int = 12) -> dict[str, Any]:
    script = """
import json
import torch

payload = {
    "torch": torch.__version__,
    "cuda": torch.cuda.is_available(),
    "cuda_version": torch.version.cuda,
    "device": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None,
}
if torch.cuda.is_available():
    free, total = torch.cuda.mem_get_info()
    payload["vram"] = {"free": free, "total": total}
print(json.dumps(payload))
"""
    process = subprocess.Popen(
        [PYTHON, "-c", script],
        cwd=REPO_ROOT,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )

    try:
        stdout, stderr = process.communicate(timeout=timeout_seconds)
    except subprocess.TimeoutExpired:
        process.kill()
        return {"cuda": False, "runtime_error": f"torch probe timed out after {timeout_seconds}s"}

    if process.returncode != 0:
        return {"cuda": False, "runtime_error": stderr.strip() or "torch probe failed"}

    return json.loads(stdout)


@app.get("/api/health")
def health() -> dict[str, Any]:
    status: dict[str, Any] = {
        "ok": True,
        "repo_root": str(REPO_ROOT),
        "python": sys.version,
        "node": NODE,
        "hf_home": os.environ.get("HF_HOME", str(REPO_ROOT / ".models" / "huggingface")),
    }
    status.update(probe_torch())
    status["cpu_fallback_available"] = status.get("cuda") is False and not status.get("runtime_error")
    return status


@app.get("/api/defaults")
def defaults() -> dict[str, Any]:
    config = load_json(DEFAULT_CONFIG)
    return {
        "config": config,
        "prompt": read_text(config["prompt_file"]),
        "negative_prompt": read_text(config["negative_prompt_file"]),
        "presets": {
            "preview": {"width": 768, "height": 768, "num_candidates": 4, "steps": 24},
            "final": {"width": 1024, "height": 1024, "num_candidates": 12, "steps": 36},
        },
        "readability_modes": READABILITY_PRESETS,
    }


@app.post("/api/jobs")
def create_job(request: JobRequest) -> dict[str, Any]:
    runtime = probe_torch()
    if not request.allow_cpu and runtime.get("cuda") is not True:
        detail = CUDA_UNAVAILABLE_MESSAGE
        if runtime.get("runtime_error"):
            detail = f"{detail} Runtime probe failed: {runtime['runtime_error']}"
        raise HTTPException(status_code=409, detail=detail)

    job_id = f"{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:8]}"
    job = JobRecord(job_id=job_id, request=request, job_dir=JOBS_DIR / job_id)
    jobs[job_id] = job
    job_queue.put(job_id)
    return job.snapshot()


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str) -> dict[str, Any]:
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job.snapshot()


@app.get("/api/jobs/{job_id}/events")
async def job_events(job_id: str) -> StreamingResponse:
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    async def stream():
        import asyncio

        last_payload = ""
        while True:
            snapshot = job.snapshot()
            payload = json.dumps(snapshot, ensure_ascii=False)
            if payload != last_payload:
                yield f"data: {payload}\n\n"
                last_payload = payload

            if snapshot["status"] in {"succeeded", "failed", "cancelled"}:
                break

            await asyncio.sleep(0.75)

    return StreamingResponse(stream(), media_type="text/event-stream")


@app.post("/api/jobs/{job_id}/cancel")
def cancel_job(job_id: str) -> dict[str, Any]:
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    job.cancel_requested = True
    if job.process and job.process.poll() is None:
        job.process.terminate()
    elif job.status == "queued":
        job.update(status="cancelled", progress="cancelled")

    return job.snapshot()


@app.get("/api/jobs/{job_id}/files/{file_name}")
def job_file(job_id: str, file_name: str) -> FileResponse:
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    if Path(file_name).name != file_name:
        raise HTTPException(status_code=400, detail="Invalid file name")

    candidate = job.job_dir / "candidates" / file_name
    if not candidate.exists():
        raise HTTPException(status_code=404, detail="File not found")

    return FileResponse(candidate)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the local QR Art Generator API.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=7865)
    args = parser.parse_args()

    import uvicorn

    uvicorn.run(app, host=args.host, port=args.port)


if __name__ == "__main__":
    main()
