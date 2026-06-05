import qrcodegen from "nayuki-qr-code-generator";
import { buildProtectedModuleMap } from "./protection.js";
import type { ErrorCorrectionLevel, QrGenerationOptions, QrMatrix, RgbaImage, PixelRegion } from "./types.js";
import { luminance } from "./math.js";

const ECC_MAP = {
  L: qrcodegen.QrCode.Ecc.LOW,
  M: qrcodegen.QrCode.Ecc.MEDIUM,
  Q: qrcodegen.QrCode.Ecc.QUARTILE,
  H: qrcodegen.QrCode.Ecc.HIGH
} as const;

function assertMask(maskPattern: number | undefined): number | undefined {
  if (maskPattern === undefined) {
    return undefined;
  }

  if (!Number.isInteger(maskPattern) || maskPattern < 0 || maskPattern > 7) {
    throw new Error(`QR mask pattern must be an integer from 0 to 7. Received ${maskPattern}.`);
  }

  return maskPattern;
}

function qrcodeToMatrix(
  payload: string,
  errorCorrection: ErrorCorrectionLevel,
  minVersion: number,
  maxVersion: number,
  maskPattern: number | "auto"
): QrMatrix {
  const segments = qrcodegen.QrSegment.makeSegments(payload);
  const qr = qrcodegen.QrCode.encodeSegments(
    segments,
    ECC_MAP[errorCorrection],
    minVersion,
    maxVersion,
    maskPattern === "auto" ? -1 : maskPattern,
    false
  );
  const modules: boolean[] = [];

  for (let y = 0; y < qr.size; y += 1) {
    for (let x = 0; x < qr.size; x += 1) {
      modules.push(qr.getModule(x, y));
    }
  }

  const version = Math.round((qr.size - 17) / 4);

  return {
    payload,
    size: qr.size,
    version,
    errorCorrection,
    maskPattern,
    modules,
    protectedModules: buildProtectedModuleMap(qr.size, version),
    quietZoneModules: 4
  };
}

function scoreMatrixFit(matrix: QrMatrix, image: RgbaImage, region: PixelRegion, quietZoneModules: number): number {
  const totalModules = matrix.size + quietZoneModules * 2;
  const moduleSize = region.size / totalModules;
  let score = 0;
  let weight = 0;

  for (let my = 0; my < matrix.size; my += 1) {
    for (let mx = 0; mx < matrix.size; mx += 1) {
      const centerX = Math.floor(region.x + (mx + quietZoneModules + 0.5) * moduleSize);
      const centerY = Math.floor(region.y + (my + quietZoneModules + 0.5) * moduleSize);
      const pixelOffset = (Math.min(image.height - 1, centerY) * image.width + Math.min(image.width - 1, centerX)) * 4;
      const lum = luminance(image.data[pixelOffset] ?? 0, image.data[pixelOffset + 1] ?? 0, image.data[pixelOffset + 2] ?? 0);
      const dark = matrix.modules[my * matrix.size + mx] ?? false;
      const moduleWeight = matrix.protectedModules[my * matrix.size + mx] ? 2.4 : 1;
      score += moduleWeight * (dark ? 1 - lum / 255 : lum / 255);
      weight += moduleWeight;
    }
  }

  return weight > 0 ? score / weight : 0;
}

export function createQrMatrix(payload: string, options: QrGenerationOptions = {}): QrMatrix {
  const text = payload.trim();
  if (text.length === 0) {
    throw new Error("QR payload cannot be empty.");
  }

  const errorCorrection = options.errorCorrection ?? "H";
  const minVersion = Math.max(1, Math.min(40, options.minVersion ?? 1));
  const maxVersion = Math.max(minVersion, Math.min(40, options.maxVersion ?? 40));
  const quietZoneModules = Math.max(2, Math.round(options.quietZoneModules ?? 4));
  const maskPattern = assertMask(options.maskPattern);

  if (maskPattern !== undefined || !options.fitImage) {
    return {
      ...qrcodeToMatrix(text, errorCorrection, minVersion, maxVersion, maskPattern ?? "auto"),
      quietZoneModules
    };
  }

  let best: QrMatrix | undefined;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (let mask = 0; mask <= 7; mask += 1) {
    const candidate = qrcodeToMatrix(text, errorCorrection, minVersion, maxVersion, mask);
    const score = scoreMatrixFit(candidate, options.fitImage.image, options.fitImage.region, quietZoneModules);

    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  if (!best) {
    throw new Error("Could not generate QR matrix.");
  }

  return {
    ...best,
    quietZoneModules
  };
}
