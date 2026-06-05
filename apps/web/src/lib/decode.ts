interface BarcodeDetectorResult {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<BarcodeDetectorResult[]>;
}

interface BarcodeDetectorConstructor {
  new (options: { formats: string[] }): BarcodeDetectorLike;
}

declare global {
  interface Window {
    BarcodeDetector?: BarcodeDetectorConstructor;
  }
}

function textFromResult(result: unknown): string | null {
  if (!result || typeof result !== "object") {
    return null;
  }

  const record = result as { text?: unknown; getText?: unknown };

  if (typeof record.text === "string") {
    return record.text;
  }

  if (typeof record.getText === "function") {
    const value = record.getText();
    return typeof value === "string" ? value : null;
  }

  return null;
}

export async function decodeCanvas(canvas: HTMLCanvasElement): Promise<{ source: string; text: string } | null> {
  if (window.BarcodeDetector) {
    try {
      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      const results = await detector.detect(canvas);
      const text = results[0]?.rawValue;

      if (text) {
        return { source: "BarcodeDetector", text };
      }
    } catch {
      // Some browsers expose BarcodeDetector but do not enable QR detection.
    }
  }

  try {
    const module = await import("@zxing/browser");
    const Reader = (module as { BrowserQRCodeReader?: new () => unknown }).BrowserQRCodeReader;

    if (!Reader) {
      return null;
    }

    const reader = new Reader() as {
      decodeFromCanvas?: (canvas: HTMLCanvasElement) => unknown;
    };
    const raw = typeof reader.decodeFromCanvas === "function" ? reader.decodeFromCanvas(canvas) : null;
    const text = textFromResult(raw);

    return text ? { source: "ZXing", text } : null;
  } catch {
    return null;
  }
}
