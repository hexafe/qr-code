export function imageDataFromPlain(image: { width: number; height: number; data: Uint8ClampedArray }): ImageData {
  return new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
}

export function createDemoImageData(width = 1200, height = 820): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const wave = Math.sin(x / 48) * 22 + Math.cos(y / 38) * 20;
      const radial = Math.hypot(x - width * 0.68, y - height * 0.42) / Math.max(width, height);
      const stripe = ((Math.floor((x + y * 0.35) / 58) % 2) * 18);

      data[offset] = Math.round(48 + x / width * 92 + wave + stripe);
      data[offset + 1] = Math.round(104 + y / height * 76 - wave * 0.25);
      data[offset + 2] = Math.round(138 + (1 - radial) * 92 - stripe * 0.35);
      data[offset + 3] = 255;
    }
  }

  return new ImageData(data, width, height);
}

export async function loadImageFile(file: File, maxEdge = 1600): Promise<ImageData> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!context) {
    throw new Error("Could not create image canvas.");
  }

  context.drawImage(bitmap, 0, 0, width, height);
  return context.getImageData(0, 0, width, height);
}

export function imageDataToDataUrl(image: ImageData): string {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Could not create image canvas.");
  }

  context.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}

export function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): void {
  const link = document.createElement("a");
  link.download = filename;
  link.href = canvas.toDataURL("image/png");
  link.click();
}
