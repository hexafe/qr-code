import { createQrMatrix } from "./qr.js";
import { estimateReadability } from "./scoring.js";
import { clamp, normalizeRegion, normalizeUnit, setPixelLuminance } from "./math.js";
import type { EmbedMode, EmbedRequest, EmbedResult, MutableRgbaImage, QrGenerationOptions, RgbaImage } from "./types.js";

const BAYER_4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5
] as const;

type MutableGenerationOptions = {
  -readonly [Key in keyof QrGenerationOptions]: QrGenerationOptions[Key];
};

function bayer(x: number, y: number): number {
  return ((BAYER_4[(y % 4) * 4 + (x % 4)] ?? 0) + 0.5) / 16;
}

function moduleTarget(isDark: boolean, contrastBoost: number): number {
  return isDark ? 22 - contrastBoost * 12 : 238 + contrastBoost * 14;
}

function alphaForModule(mode: EmbedMode, isProtected: boolean, centerDistance: number, stealth: number, contrastBoost: number): number {
  const reliability = 1 - stealth;
  const centerRadius = isProtected ? 0.84 : 0.42 + reliability * 0.18;
  const inCenter = centerDistance <= centerRadius;
  const base =
    mode === "soft-luma-blend"
      ? isProtected
        ? 0.52 + reliability * 0.22
        : 0.24 + reliability * 0.38
      : isProtected
        ? 0.78 + reliability * 0.18
        : 0.42 + reliability * 0.46;
  const edge =
    mode === "soft-luma-blend"
      ? isProtected
        ? 0.22 + reliability * 0.12
        : 0.06 + reliability * 0.14
      : isProtected
        ? 0.36 + reliability * 0.16
        : 0.12 + reliability * 0.2;

  return clamp((inCenter ? base : edge) + contrastBoost * 0.1);
}

export function embedQrArt(source: RgbaImage, request: EmbedRequest): EmbedResult {
  const region = normalizeRegion(request.region, source.width, source.height);
  const mode = request.mode ?? "stealth-halftone";
  const stealth = normalizeUnit(request.stealth, 0.62);
  const contrastBoost = normalizeUnit(request.contrastBoost, 0.3);
  const generationOptions: MutableGenerationOptions = {
    errorCorrection: request.errorCorrection ?? "H",
    quietZoneModules: request.quietZoneModules ?? 4,
    fitImage: {
      image: source,
      region
    }
  };

  if (request.minVersion !== undefined) {
    generationOptions.minVersion = request.minVersion;
  }

  if (request.maxVersion !== undefined) {
    generationOptions.maxVersion = request.maxVersion;
  }

  if (request.maskPattern !== undefined) {
    generationOptions.maskPattern = request.maskPattern;
  }

  const matrix = createQrMatrix(request.payload, generationOptions);
  const output: MutableRgbaImage = {
    width: source.width,
    height: source.height,
    data: new Uint8ClampedArray(source.data)
  };
  const totalModules = matrix.size + matrix.quietZoneModules * 2;
  const moduleSize = region.size / totalModules;
  const left = Math.max(0, Math.floor(region.x));
  const top = Math.max(0, Math.floor(region.y));
  const right = Math.min(output.width, Math.ceil(region.x + region.size));
  const bottom = Math.min(output.height, Math.ceil(region.y + region.size));
  const reliability = 1 - stealth;

  for (let py = top; py < bottom; py += 1) {
    for (let px = left; px < right; px += 1) {
      const relX = (px - region.x) / moduleSize;
      const relY = (py - region.y) / moduleSize;
      const moduleX = Math.floor(relX);
      const moduleY = Math.floor(relY);
      const qrX = moduleX - matrix.quietZoneModules;
      const qrY = moduleY - matrix.quietZoneModules;
      const offset = (py * output.width + px) * 4;

      if (qrX < 0 || qrY < 0 || qrX >= matrix.size || qrY >= matrix.size) {
        const quietAlpha = 0.2 + reliability * 0.2 + contrastBoost * 0.08;
        setPixelLuminance(output.data, offset, 245, quietAlpha);
        continue;
      }

      const moduleOffset = qrY * matrix.size + qrX;
      const isDark = matrix.modules[moduleOffset] ?? false;
      const isProtected = matrix.protectedModules[moduleOffset] ?? false;
      const localX = relX - moduleX;
      const localY = relY - moduleY;
      const centerDistance = Math.max(Math.abs(localX - 0.5), Math.abs(localY - 0.5)) * 2;
      const dither = mode === "stealth-halftone" ? 0.62 + bayer(px, py) * 0.38 : 1;
      const alpha = alphaForModule(mode, isProtected, centerDistance, stealth, contrastBoost) * dither;

      setPixelLuminance(output.data, offset, moduleTarget(isDark, contrastBoost), alpha);
    }
  }

  const estimate = estimateReadability(output, matrix, region);

  return {
    image: output,
    matrix,
    region,
    estimate
  };
}
