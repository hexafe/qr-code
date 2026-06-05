import { useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Play,
  RefreshCw,
  ScanLine,
  Server,
  SlidersHorizontal,
  Upload,
  WandSparkles,
  XCircle
} from "lucide-react";
import type {
  EmbedMode,
  EmbedRequest,
  EmbedResult,
  ErrorCorrectionLevel,
  PixelRegion,
  QrWarning
} from "@qrart/core";
import { createDemoImageData, downloadCanvasPng, imageDataFromPlain, imageDataToDataUrl, loadImageFile } from "./lib/image";
import { decodeCanvas } from "./lib/decode";
import type { RenderWorkerRequest, RenderWorkerResponse } from "./workers/render.worker";

type RenderStatus = "idle" | "rendering" | "ready" | "error";
type AiPreset = "preview" | "final";
type AiReadabilityMode = "max_hidden" | "balanced" | "readable";
type ReferenceMode = "none" | "integrate" | "style";
type AiJobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

const API_BASE = import.meta.env.VITE_QRART_API_URL ?? "http://127.0.0.1:7865";
const CPU_FALLBACK_MESSAGE = "CUDA is not available. Enable slow CPU generation to continue.";
const AI_VISIBILITY_SETTINGS: Record<AiReadabilityMode, { strength: number; control: number; candidates: number }> = {
  max_hidden: { strength: 0.84, control: 0.68, candidates: 4 },
  balanced: { strength: 0.74, control: 0.86, candidates: 4 },
  readable: { strength: 0.58, control: 1.15, candidates: 4 }
};

interface DragState {
  offsetX: number;
  offsetY: number;
}

interface ApiHealth {
  cuda?: boolean;
  cuda_version?: string | null;
  device?: string | null;
  torch?: string;
  runtime_error?: string;
  cpu_fallback_available?: boolean;
  vram?: {
    free: number;
    total: number;
  };
}

interface AiDefaults {
  config: {
    payload: string;
    seed: number;
    guidance_scale: number;
    strength: number;
    controlnet_conditioning_scale: number;
    control_guidance_start: number;
    control_guidance_end: number;
  };
  prompt: string;
  negative_prompt: string;
}

interface AiCandidate {
  index: number;
  seed: number;
  file_name?: string;
  file?: string;
  url?: string;
  ok: boolean | null;
  decoded: string | null;
}

interface AiJob {
  id: string;
  status: AiJobStatus;
  progress: string;
  error: string | null;
  results: AiCandidate[];
  attempted_count: number;
  rejected_count: number;
  logs: string[];
}

function initialRegion(image: ImageData): PixelRegion {
  const size = Math.round(Math.min(image.width, image.height) * 0.54);
  return {
    x: Math.round((image.width - size) * 0.62),
    y: Math.round((image.height - size) * 0.32),
    size
  };
}

function clampRegion(region: PixelRegion, image: ImageData): PixelRegion {
  const size = Math.max(120, Math.min(region.size, Math.min(image.width, image.height)));
  return {
    x: Math.round(Math.max(0, Math.min(image.width - size, region.x))),
    y: Math.round(Math.max(0, Math.min(image.height - size, region.y))),
    size: Math.round(size)
  };
}

function scoreLabel(score: number): string {
  if (score >= 78) {
    return "Strong";
  }
  if (score >= 58) {
    return "Tunable";
  }
  return "Risky";
}

function warningTone(warning: QrWarning): string {
  if (warning.severity === "error") {
    return "danger";
  }
  if (warning.severity === "warning") {
    return "warn";
  }
  return "info";
}

function apiFileUrl(path: string): string {
  return path.startsWith("http") ? path : `${API_BASE}${path}`;
}

function jobTone(status: AiJobStatus): string {
  if (status === "succeeded") {
    return "success";
  }
  if (status === "failed" || status === "cancelled") {
    return "danger";
  }
  return "info";
}

function vramLabel(health: ApiHealth | null): string {
  if (!health?.vram) {
    return "VRAM unknown";
  }

  const free = health.vram.free / 1024 / 1024 / 1024;
  const total = health.vram.total / 1024 / 1024 / 1024;
  return `${free.toFixed(1)} GB free / ${total.toFixed(1)} GB`;
}

async function readApiError(response: Response): Promise<string> {
  try {
    const body = await response.json();
    if (typeof body.detail === "string") {
      return body.detail;
    }
  } catch {
    // Fall through to the generic status message.
  }

  return `Request failed: ${response.status}`;
}

function drawPreview(
  canvas: HTMLCanvasElement,
  image: ImageData,
  region: PixelRegion,
  result: EmbedResult | null,
  showHeatmap: boolean
): void {
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");

  if (!context) {
    return;
  }

  context.putImageData(image, 0, 0);

  if (result && showHeatmap) {
    const { matrix } = result;
    const totalModules = matrix.size + matrix.quietZoneModules * 2;
    const moduleSize = region.size / totalModules;

    for (let y = 0; y < matrix.size; y += 1) {
      for (let x = 0; x < matrix.size; x += 1) {
        const offset = y * matrix.size + x;
        const isDark = matrix.modules[offset];
        const isProtected = matrix.protectedModules[offset];

        if (!isProtected && !isDark) {
          continue;
        }

        context.fillStyle = isProtected ? "rgba(255, 98, 74, 0.32)" : "rgba(18, 156, 128, 0.16)";
        context.fillRect(
          region.x + (x + matrix.quietZoneModules) * moduleSize,
          region.y + (y + matrix.quietZoneModules) * moduleSize,
          Math.max(1, moduleSize),
          Math.max(1, moduleSize)
        );
      }
    }
  }

  context.save();
  context.strokeStyle = result && result.estimate.score >= 70 ? "#25a67a" : "#f18f3b";
  context.lineWidth = Math.max(3, image.width / 320);
  context.setLineDash([Math.max(10, image.width / 80), Math.max(8, image.width / 120)]);
  context.strokeRect(region.x, region.y, region.size, region.size);
  context.restore();
}

function pointFromCanvas(canvas: HTMLCanvasElement, event: PointerEvent<HTMLCanvasElement>) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * canvas.width,
    y: ((event.clientY - rect.top) / rect.height) * canvas.height
  };
}

export default function App() {
  const [baseImage, setBaseImage] = useState<ImageData>(() => createDemoImageData());
  const [region, setRegion] = useState<PixelRegion>(() => initialRegion(createDemoImageData()));
  const [payload, setPayload] = useState("ARCHIWUM");
  const [mode, setMode] = useState<EmbedMode>("stealth-halftone");
  const [errorCorrection, setErrorCorrection] = useState<ErrorCorrectionLevel>("H");
  const [stealth, setStealth] = useState(0.52);
  const [contrastBoost, setContrastBoost] = useState(0.48);
  const [aiPreset, setAiPreset] = useState<AiPreset>("preview");
  const [aiReadabilityMode, setAiReadabilityMode] = useState<AiReadabilityMode>("balanced");
  const [referenceMode, setReferenceMode] = useState<ReferenceMode>("style");
  const [referenceImageDataUrl, setReferenceImageDataUrl] = useState<string | null>(null);
  const [referenceImageName, setReferenceImageName] = useState<string | null>(null);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiNegativePrompt, setAiNegativePrompt] = useState("");
  const [aiCandidates, setAiCandidates] = useState(4);
  const [aiSeed, setAiSeed] = useState(421337);
  const [aiStrength, setAiStrength] = useState(0.74);
  const [aiControlScale, setAiControlScale] = useState(0.86);
  const [aiHealth, setAiHealth] = useState<ApiHealth | null>(null);
  const [aiApiError, setAiApiError] = useState<string | null>(null);
  const [allowCpuGeneration, setAllowCpuGeneration] = useState(false);
  const [aiJob, setAiJob] = useState<AiJob | null>(null);
  const [showBefore, setShowBefore] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [renderStatus, setRenderStatus] = useState<RenderStatus>("idle");
  const [renderError, setRenderError] = useState<string | null>(null);
  const [result, setResult] = useState<EmbedResult | null>(null);
  const [decodeStatus, setDecodeStatus] = useState<string>("Not scanned");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const requestIdRef = useRef(0);
  const dragRef = useRef<DragState | null>(null);

  const renderedImage = useMemo(() => {
    if (showBefore || !result) {
      return baseImage;
    }

    return imageDataFromPlain(result.image);
  }, [baseImage, result, showBefore]);

  useEffect(() => {
    const worker = new Worker(new URL("./workers/render.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<RenderWorkerResponse>) => {
      if (event.data.id !== requestIdRef.current) {
        return;
      }

      if (event.data.error || !event.data.result) {
        setRenderStatus("error");
        setRenderError(event.data.error ?? "Render failed.");
        setResult(null);
        return;
      }

      setResult(event.data.result);
      setRenderError(null);
      setRenderStatus("ready");
      setDecodeStatus("Not scanned");
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    void loadAiDefaults();
    void refreshAiHealth();

    return () => {
      eventSourceRef.current?.close();
      eventSourceRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (aiHealth?.cuda === false) {
      const defaults = AI_VISIBILITY_SETTINGS.readable;
      setAiPreset("preview");
      setAiReadabilityMode("readable");
      setAiCandidates(2);
      setAiStrength(defaults.strength);
      setAiControlScale(defaults.control);
    }

    if (aiHealth?.cuda === true) {
      setAllowCpuGeneration(false);
    }
  }, [aiHealth?.cuda]);

  useEffect(() => {
    const worker = workerRef.current;

    if (!worker || payload.trim().length === 0) {
      return;
    }

    setRenderStatus("rendering");
    const timer = window.setTimeout(() => {
      const id = requestIdRef.current + 1;
      requestIdRef.current = id;
      const imageCopy = new Uint8ClampedArray(baseImage.data);
      const request: EmbedRequest = {
        payload,
        region: clampRegion(region, baseImage),
        mode,
        errorCorrection,
        stealth,
        contrastBoost,
        quietZoneModules: 4
      };
      const message: RenderWorkerRequest = {
        id,
        image: {
          width: baseImage.width,
          height: baseImage.height,
          data: imageCopy
        },
        request
      };

      worker.postMessage(message, [imageCopy.buffer as ArrayBuffer]);
    }, 120);

    return () => {
      window.clearTimeout(timer);
    };
  }, [baseImage, contrastBoost, errorCorrection, mode, payload, region, stealth]);

  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas) {
      return;
    }

    drawPreview(canvas, renderedImage, region, result, showHeatmap && !showBefore);
  }, [region, renderedImage, result, showBefore, showHeatmap]);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    const image = await loadImageFile(file);
    setBaseImage(image);
    setReferenceImageDataUrl(imageDataToDataUrl(image));
    setReferenceImageName(file.name);
    setRegion(initialRegion(image));
    setResult(null);
    setDecodeStatus("Not scanned");
  }

  function updateRegionSize(nextRatio: number): void {
    const nextSize = Math.round(Math.min(baseImage.width, baseImage.height) * nextRatio);
    const centerX = region.x + region.size / 2;
    const centerY = region.y + region.size / 2;
    setRegion(clampRegion({ x: centerX - nextSize / 2, y: centerY - nextSize / 2, size: nextSize }, baseImage));
  }

  function updateAiReadabilityMode(nextMode: AiReadabilityMode): void {
    if (aiHealth?.cuda === false && nextMode === "max_hidden") {
      nextMode = "readable";
    }

    const defaults = AI_VISIBILITY_SETTINGS[nextMode];
    setAiReadabilityMode(nextMode);
    setAiStrength(defaults.strength);
    setAiControlScale(defaults.control);
    setAiCandidates(defaults.candidates);
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>): void {
    const canvas = canvasRef.current;

    if (!canvas) {
      return;
    }

    const point = pointFromCanvas(canvas, event);
    const inside =
      point.x >= region.x &&
      point.x <= region.x + region.size &&
      point.y >= region.y &&
      point.y <= region.y + region.size;

    if (inside) {
      dragRef.current = {
        offsetX: point.x - region.x,
        offsetY: point.y - region.y
      };
    } else {
      dragRef.current = {
        offsetX: region.size / 2,
        offsetY: region.size / 2
      };
      setRegion(clampRegion({ x: point.x - region.size / 2, y: point.y - region.size / 2, size: region.size }, baseImage));
    }

    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>): void {
    const canvas = canvasRef.current;
    const drag = dragRef.current;

    if (!canvas || !drag) {
      return;
    }

    const point = pointFromCanvas(canvas, event);
    setRegion(clampRegion({ x: point.x - drag.offsetX, y: point.y - drag.offsetY, size: region.size }, baseImage));
  }

  function handlePointerUp(event: PointerEvent<HTMLCanvasElement>): void {
    dragRef.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
  }

  async function handleDecode(): Promise<void> {
    const canvas = canvasRef.current;

    if (!canvas || !result || showBefore) {
      return;
    }

    setDecodeStatus("Scanning...");
    const decoded = await decodeCanvas(canvas);
    setDecodeStatus(decoded ? `${decoded.source}: ${decoded.text}` : "No decoder result. Use score and phone test before release.");
  }

  function handleDownload(): void {
    const canvas = canvasRef.current;

    if (!canvas) {
      return;
    }

    const suffix = result?.estimate.score ? `score-${result.estimate.score}` : "draft";
    downloadCanvasPng(canvas, `qr-art-${suffix}.png`);
  }

  async function loadAiDefaults(): Promise<void> {
    try {
      const response = await fetch(`${API_BASE}/api/defaults`);
      if (!response.ok) {
        throw new Error(`Defaults request failed: ${response.status}`);
      }

      const defaults = (await response.json()) as AiDefaults;
      setPayload(defaults.config.payload || "ARCHIWUM");
      setAiPrompt(defaults.prompt);
      setAiNegativePrompt(defaults.negative_prompt);
      setAiSeed(defaults.config.seed);
      setAiStrength(defaults.config.strength);
      setAiControlScale(defaults.config.controlnet_conditioning_scale);
      setAiApiError(null);
    } catch (error) {
      setAiApiError(error instanceof Error ? error.message : "AI API is not available.");
    }
  }

  async function fetchAiHealth(): Promise<ApiHealth> {
    const response = await fetch(`${API_BASE}/api/health`);
    if (!response.ok) {
      throw new Error(`Health request failed: ${response.status}`);
    }

    return (await response.json()) as ApiHealth;
  }

  async function refreshAiHealth(): Promise<void> {
    try {
      const health = await fetchAiHealth();
      setAiHealth(health);
      setAiApiError(null);
    } catch (error) {
      setAiHealth(null);
      setAiApiError(error instanceof Error ? error.message : "AI API is not available.");
    }
  }

  async function startAiJob(): Promise<void> {
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
    setAiApiError(null);

    try {
      const runtime = await fetchAiHealth();
      setAiHealth(runtime);
      const cudaReady = runtime.cuda === true;
      const cpuFallbackReady = runtime.cuda === false && runtime.cpu_fallback_available !== false && !runtime.runtime_error;

      if (!cudaReady && (!cpuFallbackReady || !allowCpuGeneration)) {
        setAiApiError(runtime.runtime_error || CPU_FALLBACK_MESSAGE);
        return;
      }

      const requestPreset = cudaReady ? aiPreset : "preview";
      const requestReadability = cudaReady || aiReadabilityMode !== "max_hidden" ? aiReadabilityMode : "readable";
      const requestCandidates = cudaReady ? aiCandidates : Math.min(aiCandidates, 4);
      const response = await fetch(`${API_BASE}/api/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payload,
          prompt: aiPrompt,
          negative_prompt: aiNegativePrompt,
          preset: requestPreset,
          readability_mode: requestReadability,
          reference_mode: referenceImageDataUrl ? referenceMode : "none",
          reference_image_data_url: referenceImageDataUrl,
          num_candidates: requestCandidates,
          seed: aiSeed,
          strength: aiStrength,
          controlnet_conditioning_scale: aiControlScale,
          allow_cpu: !cudaReady && allowCpuGeneration
        })
      });

      if (!response.ok) {
        throw new Error(await readApiError(response));
      }

      const job = (await response.json()) as AiJob;
      setAiJob(job);
      const events = new EventSource(`${API_BASE}/api/jobs/${job.id}/events`);
      eventSourceRef.current = events;
      events.onmessage = (event) => {
        setAiJob(JSON.parse(event.data) as AiJob);
      };
      events.onerror = () => {
        events.close();
        eventSourceRef.current = null;
      };
    } catch (error) {
      setAiApiError(error instanceof Error ? error.message : "Could not start AI job.");
    }
  }

  async function cancelAiJob(): Promise<void> {
    if (!aiJob) {
      return;
    }

    await fetch(`${API_BASE}/api/jobs/${aiJob.id}/cancel`, { method: "POST" });
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
    const response = await fetch(`${API_BASE}/api/jobs/${aiJob.id}`);
    if (response.ok) {
      setAiJob((await response.json()) as AiJob);
    }
  }

  const score = result?.estimate.score ?? 0;
  const sizeRatio = region.size / Math.min(baseImage.width, baseImage.height);
  const aiBusy = aiJob?.status === "queued" || aiJob?.status === "running";
  const aiGoodCandidates = aiJob?.results.length ?? 0;
  const cudaReady = aiHealth?.cuda === true;
  const backendOnline = aiHealth !== null;
  const cpuFallbackAvailable = aiHealth?.cuda === false && aiHealth.cpu_fallback_available !== false && !aiHealth.runtime_error;
  const canStartAi = Boolean(payload.trim()) && !aiBusy && (cudaReady || (cpuFallbackAvailable && allowCpuGeneration));
  const healthTone = !backendOnline ? "offline" : cudaReady ? "ready" : cpuFallbackAvailable ? "warn" : "offline";
  const healthTitle = !backendOnline ? "AI backend offline" : cudaReady ? aiHealth.device ?? "CUDA ready" : "No CUDA detected";
  const healthSubtitle = !backendOnline
    ? aiApiError ?? "Run launch.ps1"
    : cudaReady
      ? vramLabel(aiHealth)
      : aiHealth.runtime_error ?? "Slow CPU fallback is available.";
  const generateButtonText = aiBusy
    ? "Generating"
    : !backendOnline
      ? "AI unavailable"
      : cudaReady
        ? "Generate AI"
        : allowCpuGeneration
          ? "Generate on CPU"
          : "Enable CPU fallback";
  const generateButtonTitle = !backendOnline
    ? "Start the AI backend first"
    : cudaReady
      ? "Generate AI QR candidates"
      : "CPU generation is slow and must be enabled first";

  return (
    <main className="app-shell">
      <section className="tool-panel controls-panel" aria-label="QR controls">
        <div className="brand-row">
          <WandSparkles aria-hidden="true" />
          <div>
            <h1>QR Art Generator</h1>
            <p>Hide a scanner-readable QR inside image texture.</p>
          </div>
        </div>

        <label className="upload-button">
          <Upload size={18} aria-hidden="true" />
          <span>Upload image</span>
          <input type="file" accept="image/*" onChange={handleFileChange} />
        </label>

        <label className="field">
          <span>Payload</span>
          <textarea value={payload} onChange={(event) => setPayload(event.target.value)} rows={4} />
        </label>

        <div className="field-grid">
          <label className="field">
            <span>Mode</span>
            <select value={mode} onChange={(event) => setMode(event.target.value as EmbedMode)}>
              <option value="stealth-halftone">Stealth halftone</option>
              <option value="soft-luma-blend">Soft luma blend</option>
            </select>
          </label>

          <label className="field">
            <span>Error correction</span>
            <select value={errorCorrection} onChange={(event) => setErrorCorrection(event.target.value as ErrorCorrectionLevel)}>
              <option value="H">H</option>
              <option value="Q">Q</option>
              <option value="M">M</option>
              <option value="L">L</option>
            </select>
          </label>
        </div>

        <label className="range-field">
          <span>
            <SlidersHorizontal size={16} aria-hidden="true" />
            Stealth
          </span>
          <input min="0" max="1" step="0.01" type="range" value={stealth} onChange={(event) => setStealth(Number(event.target.value))} />
          <strong>{Math.round(stealth * 100)}%</strong>
        </label>

        <label className="range-field">
          <span>Contrast guard</span>
          <input
            min="0"
            max="1"
            step="0.01"
            type="range"
            value={contrastBoost}
            onChange={(event) => setContrastBoost(Number(event.target.value))}
          />
          <strong>{Math.round(contrastBoost * 100)}%</strong>
        </label>

        <label className="range-field">
          <span>QR area</span>
          <input min="0.28" max="0.84" step="0.01" type="range" value={sizeRatio} onChange={(event) => updateRegionSize(Number(event.target.value))} />
          <strong>{Math.round(sizeRatio * 100)}%</strong>
        </label>

        <div className="section-divider">
          <span>AI QR Studio</span>
        </div>

        <div className={`ai-health ${healthTone}`}>
          <Server size={17} aria-hidden="true" />
          <div>
            <strong>{healthTitle}</strong>
            <span>{healthSubtitle}</span>
          </div>
          <button type="button" className="mini-icon-button" onClick={refreshAiHealth} title="Refresh AI backend status">
            <RefreshCw size={15} aria-hidden="true" />
          </button>
        </div>

        {backendOnline && !cudaReady ? (
          <div className={`warning ${cpuFallbackAvailable ? "warn" : "danger"} cpu-fallback-warning`}>
            {cpuFallbackAvailable ? <Cpu size={17} aria-hidden="true" /> : <AlertTriangle size={17} aria-hidden="true" />}
            <div>
              <strong>{cpuFallbackAvailable ? "CPU fallback available" : "AI runtime is not ready"}</strong>
              <p>
                {cpuFallbackAvailable
                  ? "Stable Diffusion can run without CUDA, but it may take a very long time. Preview settings are used by default."
                  : aiHealth.runtime_error ?? "Install the AI runtime before generating candidates."}
              </p>
              {cpuFallbackAvailable ? (
                <label className="checkbox-line">
                  <input type="checkbox" checked={allowCpuGeneration} onChange={(event) => setAllowCpuGeneration(event.target.checked)} />
                  <span>Allow slow CPU generation</span>
                </label>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="field-grid">
          <label className="field">
            <span>AI preset</span>
            <select value={aiPreset} onChange={(event) => setAiPreset(event.target.value as AiPreset)}>
              <option value="preview">Preview</option>
              <option value="final" disabled={!cudaReady}>
                Final
              </option>
            </select>
          </label>

          <label className="field">
            <span>Candidates</span>
            <select value={aiCandidates} onChange={(event) => setAiCandidates(Number(event.target.value))}>
              <option value={2}>2</option>
              <option value={4}>4</option>
              <option value={8} disabled={!cudaReady}>
                8
              </option>
              <option value={12} disabled={!cudaReady}>
                12
              </option>
            </select>
          </label>
        </div>

        <div className="field-grid">
          <label className="field">
            <span>QR visibility</span>
            <select value={aiReadabilityMode} onChange={(event) => updateAiReadabilityMode(event.target.value as AiReadabilityMode)}>
              <option value="max_hidden" disabled={!cudaReady}>
                Max hidden
              </option>
              <option value="balanced">Balanced</option>
              <option value="readable">Readable QR</option>
            </select>
          </label>

          <label className="field">
            <span>Reference</span>
            <select value={referenceMode} onChange={(event) => setReferenceMode(event.target.value as ReferenceMode)}>
              <option value="style">Style guide</option>
              <option value="integrate">Integrate image</option>
              <option value="none">Ignore image</option>
            </select>
          </label>
        </div>

        {referenceImageName ? (
          <div className="reference-chip">
            <ImagePlus size={16} aria-hidden="true" />
            <span>{referenceImageName}</span>
            <button
              type="button"
              className="mini-icon-button"
              onClick={() => {
                setReferenceImageDataUrl(null);
                setReferenceImageName(null);
              }}
              title="Clear AI reference image"
            >
              <XCircle size={15} aria-hidden="true" />
            </button>
          </div>
        ) : null}

        <label className="field">
          <span>AI prompt</span>
          <textarea value={aiPrompt} onChange={(event) => setAiPrompt(event.target.value)} rows={5} />
        </label>

        <div className="field-grid">
          <label className="field">
            <span>Seed</span>
            <input type="number" value={aiSeed} onChange={(event) => setAiSeed(Number(event.target.value))} />
          </label>

          <label className="field">
            <span>Control</span>
            <input
              type="number"
              min="0.05"
              max="2"
              step="0.01"
              value={aiControlScale}
              onChange={(event) => setAiControlScale(Number(event.target.value))}
            />
          </label>
        </div>

        <label className="range-field">
          <span>Img2img strength</span>
          <input min="0.15" max="0.95" step="0.01" type="range" value={aiStrength} onChange={(event) => setAiStrength(Number(event.target.value))} />
          <strong>{aiStrength.toFixed(2)}</strong>
        </label>

        <div className="button-row">
          <button type="button" className="icon-button primary" onClick={startAiJob} disabled={!canStartAi} title={generateButtonTitle}>
            {aiBusy ? <Loader2 size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
            <span>{generateButtonText}</span>
          </button>
          <button type="button" className="icon-button" onClick={cancelAiJob} disabled={!aiBusy} title="Cancel AI job">
            <XCircle size={18} aria-hidden="true" />
            <span>Cancel</span>
          </button>
        </div>
      </section>

      <section className="canvas-section" aria-label="Image preview">
        <div className="preview-toolbar">
          <button type="button" className="icon-button" onClick={() => setShowBefore((value) => !value)} title="Toggle before and after">
            {showBefore ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            <span>{showBefore ? "Before" : "After"}</span>
          </button>
          <button type="button" className="icon-button" onClick={() => setShowHeatmap((value) => !value)} title="Toggle QR structure overlay">
            <ImagePlus size={18} aria-hidden="true" />
            <span>{showHeatmap ? "Heatmap on" : "Heatmap off"}</span>
          </button>
          <button type="button" className="icon-button" onClick={handleDecode} disabled={!result || showBefore} title="Run browser decoder">
            <ScanLine size={18} aria-hidden="true" />
            <span>Scan</span>
          </button>
          <button type="button" className="icon-button primary" onClick={handleDownload} title="Export PNG">
            <Download size={18} aria-hidden="true" />
            <span>Export</span>
          </button>
        </div>

        <div className="canvas-frame">
          <canvas ref={canvasRef} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} />
          {renderStatus === "rendering" ? (
            <div className="render-badge">
              <Loader2 size={16} aria-hidden="true" />
              Rendering
            </div>
          ) : null}
        </div>
      </section>

      <section className="tool-panel status-panel" aria-label="Validation">
        <div className={`score-card score-${scoreLabel(score).toLowerCase()}`}>
          <div>
            <span>Readability</span>
            <strong>{result ? scoreLabel(score) : "Waiting"}</strong>
          </div>
          <b>{result ? score : "--"}</b>
        </div>

        {renderStatus === "error" ? (
          <div className="warning danger">
            <AlertTriangle size={17} aria-hidden="true" />
            {renderError}
          </div>
        ) : null}

        {result ? (
          <div className="metrics">
            <div>
              <span>Version</span>
              <strong>{result.matrix.version}</strong>
            </div>
            <div>
              <span>Mask</span>
              <strong>{result.matrix.maskPattern}</strong>
            </div>
            <div>
              <span>Module px</span>
              <strong>{result.estimate.modulePixelSize.toFixed(1)}</strong>
            </div>
            <div>
              <span>Contrast</span>
              <strong>{Math.round(result.estimate.contrast * 100)}%</strong>
            </div>
          </div>
        ) : null}

        <div className="decode-result">
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>{decodeStatus}</span>
        </div>

        <div className="warning-list">
          {result?.estimate.warnings.length ? (
            result.estimate.warnings.map((warning) => (
              <div className={`warning ${warningTone(warning)}`} key={`${warning.code}-${warning.message}`}>
                <AlertTriangle size={17} aria-hidden="true" />
                {warning.message}
              </div>
            ))
          ) : (
            <div className="warning info">
              <CheckCircle2 size={17} aria-hidden="true" />
              No estimator warnings.
            </div>
          )}
        </div>

        <div className="section-divider">
          <span>AI job</span>
        </div>

        {aiApiError ? (
          <div className="warning danger">
            <AlertTriangle size={17} aria-hidden="true" />
            {aiApiError}
          </div>
        ) : null}

        {aiJob ? (
          <div className="ai-job-stack">
            <div className={`warning ${jobTone(aiJob.status)}`}>
              {aiBusy ? <Loader2 size={17} aria-hidden="true" /> : <CheckCircle2 size={17} aria-hidden="true" />}
              <span>
                {aiJob.status}: {aiJob.progress}
              </span>
            </div>
            <div className="metrics">
              <div>
                <span>Job</span>
                <strong>{aiJob.id.slice(-8)}</strong>
              </div>
              <div>
                <span>Readable</span>
                <strong>
                  {aiGoodCandidates}/{aiCandidates}
                </strong>
              </div>
              <div>
                <span>Tested</span>
                <strong>{aiJob.attempted_count}</strong>
              </div>
              <div>
                <span>Rejected</span>
                <strong>{aiJob.rejected_count}</strong>
              </div>
            </div>
            {aiJob.error ? (
              <div className="warning danger">
                <AlertTriangle size={17} aria-hidden="true" />
                {aiJob.error}
              </div>
            ) : null}
            {aiJob.results.length ? (
              <div className="candidate-grid">
                {aiJob.results.map((candidate) => (
                  <a
                    className={`candidate-card ${candidate.ok ? "decoded" : "missed"}`}
                    href={candidate.url ? apiFileUrl(candidate.url) : undefined}
                    key={`${candidate.index}-${candidate.seed}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {candidate.url ? <img src={apiFileUrl(candidate.url)} alt={`AI QR candidate ${candidate.index + 1}`} /> : null}
                    <span>Decoded {candidate.decoded}</span>
                  </a>
                ))}
              </div>
            ) : null}
            {aiJob.logs.length ? (
              <details className="job-log">
                <summary>Runtime log</summary>
                <pre>{aiJob.logs.join("\n")}</pre>
              </details>
            ) : null}
          </div>
        ) : (
          <div className="warning info">
            <Server size={17} aria-hidden="true" />
            No AI job started.
          </div>
        )}
      </section>
    </main>
  );
}
