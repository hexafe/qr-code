import { clamp, luminance } from "./math.js";
import type { PixelRegion, QrMatrix, QrWarning, ReadabilityEstimate, RgbaImage } from "./types.js";

interface AverageBucket {
  total: number;
  count: number;
}

function add(bucket: AverageBucket, value: number): void {
  bucket.total += value;
  bucket.count += 1;
}

function mean(bucket: AverageBucket, fallback: number): number {
  return bucket.count > 0 ? bucket.total / bucket.count : fallback;
}

function sampleModuleLuma(image: RgbaImage, region: PixelRegion, totalModules: number, moduleX: number, moduleY: number): number {
  const moduleSize = region.size / totalModules;
  const startX = region.x + moduleX * moduleSize;
  const startY = region.y + moduleY * moduleSize;
  const inset = moduleSize * 0.25;
  const left = Math.max(0, Math.floor(startX + inset));
  const top = Math.max(0, Math.floor(startY + inset));
  const right = Math.min(image.width, Math.ceil(startX + moduleSize - inset));
  const bottom = Math.min(image.height, Math.ceil(startY + moduleSize - inset));
  let total = 0;
  let count = 0;

  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const offset = (y * image.width + x) * 4;
      total += luminance(image.data[offset] ?? 0, image.data[offset + 1] ?? 0, image.data[offset + 2] ?? 0);
      count += 1;
    }
  }

  return count > 0 ? total / count : 128;
}

export function estimateReadability(image: RgbaImage, matrix: QrMatrix, region: PixelRegion): ReadabilityEstimate {
  const totalModules = matrix.size + matrix.quietZoneModules * 2;
  const dark: AverageBucket = { total: 0, count: 0 };
  const light: AverageBucket = { total: 0, count: 0 };
  const protectedDark: AverageBucket = { total: 0, count: 0 };
  const protectedLight: AverageBucket = { total: 0, count: 0 };
  const quiet: AverageBucket = { total: 0, count: 0 };

  for (let y = 0; y < totalModules; y += 1) {
    for (let x = 0; x < totalModules; x += 1) {
      const matrixX = x - matrix.quietZoneModules;
      const matrixY = y - matrix.quietZoneModules;
      const luma = sampleModuleLuma(image, region, totalModules, x, y);

      if (matrixX < 0 || matrixY < 0 || matrixX >= matrix.size || matrixY >= matrix.size) {
        add(quiet, luma);
        continue;
      }

      const offset = matrixY * matrix.size + matrixX;
      const bucket = matrix.modules[offset] ? dark : light;
      add(bucket, luma);

      if (matrix.protectedModules[offset]) {
        add(matrix.modules[offset] ? protectedDark : protectedLight, luma);
      }
    }
  }

  const darkMean = mean(dark, 40);
  const lightMean = mean(light, 220);
  const protectedDarkMean = mean(protectedDark, darkMean);
  const protectedLightMean = mean(protectedLight, lightMean);
  const contrast = clamp((lightMean - darkMean) / 255);
  const protectedContrast = clamp((protectedLightMean - protectedDarkMean) / 255);
  const quietZoneLightness = clamp(mean(quiet, 255) / 255);
  const modulePixelSize = region.size / totalModules;
  const scaleScore = clamp((modulePixelSize - 2.5) / 5);
  const score = Math.round(
    100 * clamp(contrast * 0.52 + protectedContrast * 0.26 + quietZoneLightness * 0.12 + scaleScore * 0.1)
  );
  const warnings: QrWarning[] = [];

  if (matrix.version >= 12) {
    warnings.push({
      code: "PAYLOAD_DENSE",
      severity: "info",
      message: "Payload requires a dense QR symbol. Shorten the payload or use a redirect URL for subtler output."
    });
  }

  if (contrast < 0.34) {
    warnings.push({
      code: "LOW_CONTRAST",
      severity: contrast < 0.26 ? "error" : "warning",
      message: "Dark and light QR modules are too close in luminance for reliable scanning."
    });
  }

  if (protectedContrast < 0.45) {
    warnings.push({
      code: "PROTECTED_LOW_CONTRAST",
      severity: protectedContrast < 0.32 ? "error" : "warning",
      message: "Finder, timing, or alignment regions need stronger contrast."
    });
  }

  if (quietZoneLightness < 0.62) {
    warnings.push({
      code: "QUIET_ZONE_RISK",
      severity: quietZoneLightness < 0.52 ? "error" : "warning",
      message: "The quiet zone is visually busy or too dark. Move the QR region or reduce stealth."
    });
  }

  if (modulePixelSize < 4) {
    warnings.push({
      code: "MODULE_TOO_SMALL",
      severity: modulePixelSize < 3 ? "error" : "warning",
      message: "QR modules are small. Increase the QR region or export at a higher resolution."
    });
  }

  return {
    score,
    darkMean,
    lightMean,
    contrast,
    protectedContrast,
    quietZoneLightness,
    modulePixelSize,
    warnings
  };
}
