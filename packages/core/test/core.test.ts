import { describe, expect, it } from "vitest";
import { buildProtectedModuleMap, createQrMatrix, embedQrArt } from "../src";

function gradient(width: number, height: number) {
  const data = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      data[offset] = Math.round((x / width) * 210 + 20);
      data[offset + 1] = Math.round((y / height) * 180 + 30);
      data[offset + 2] = 150;
      data[offset + 3] = 255;
    }
  }

  return { width, height, data };
}

describe("@qrart/core", () => {
  it("generates a high error correction QR matrix", () => {
    const matrix = createQrMatrix("https://example.com/qr-art");

    expect(matrix.size).toBeGreaterThanOrEqual(21);
    expect(matrix.version).toBeGreaterThanOrEqual(1);
    expect(matrix.errorCorrection).toBe("H");
    expect(matrix.modules.length).toBe(matrix.size * matrix.size);
    expect(matrix.protectedModules.length).toBe(matrix.size * matrix.size);
  });

  it("marks finder and timing modules as protected", () => {
    const map = buildProtectedModuleMap(21, 1);

    expect(map[0]).toBe(true);
    expect(map[6]).toBe(true);
    expect(map[6 * 21 + 13]).toBe(true);
    expect(map[13 * 21 + 6]).toBe(true);
  });

  it("embeds into an image and returns a readability estimate", () => {
    const image = gradient(600, 420);
    const result = embedQrArt(image, {
      payload: "https://example.com",
      region: { x: 150, y: 50, size: 320 },
      stealth: 0.45,
      contrastBoost: 0.45
    });

    expect(result.image.width).toBe(image.width);
    expect(result.image.height).toBe(image.height);
    expect(result.estimate.score).toBeGreaterThan(40);
    expect(result.estimate.modulePixelSize).toBeGreaterThan(4);
  });
});
