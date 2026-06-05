export function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

export function clampByte(value: number): number {
  return Math.round(Math.min(255, Math.max(0, value)));
}

export function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

export function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function setPixelLuminance(data: Uint8ClampedArray, offset: number, target: number, alpha: number): void {
  const current = luminance(data[offset] ?? 0, data[offset + 1] ?? 0, data[offset + 2] ?? 0);
  const next = lerp(current, target, clamp(alpha));
  const delta = next - current;
  data[offset] = clampByte((data[offset] ?? 0) + delta);
  data[offset + 1] = clampByte((data[offset + 1] ?? 0) + delta);
  data[offset + 2] = clampByte((data[offset + 2] ?? 0) + delta);
}

export function normalizeUnit(value: number | undefined, fallback: number): number {
  return clamp(Number.isFinite(value) ? Number(value) : fallback);
}

export function normalizeRegion(region: { x: number; y: number; size: number }, width: number, height: number) {
  const maxSize = Math.max(1, Math.min(width, height));
  const size = Math.max(1, Math.min(region.size, maxSize));
  const x = clamp(region.x, 0, Math.max(0, width - size));
  const y = clamp(region.y, 0, Math.max(0, height - size));
  return { x, y, size };
}
