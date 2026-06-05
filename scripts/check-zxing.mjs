import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  QRCodeReader,
  RGBLuminanceSource
} from "@zxing/library";

const file = process.argv[2];

if (!file) {
  console.error("Usage: node scripts/check-zxing.mjs <image.png>");
  process.exit(2);
}

try {
  const png = PNG.sync.read(readFileSync(file));
  const luminance = new Uint8ClampedArray(png.width * png.height);

  for (let index = 0; index < luminance.length; index += 1) {
    const offset = index * 4;
    luminance[index] = Math.round(
      (png.data[offset] ?? 0) * 0.2126 + (png.data[offset + 1] ?? 0) * 0.7152 + (png.data[offset + 2] ?? 0) * 0.0722
    );
  }

  const source = new RGBLuminanceSource(luminance, png.width, png.height);
  const bitmap = new BinaryBitmap(new HybridBinarizer(source));
  const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE]]]);
  const result = new QRCodeReader().decode(bitmap, hints);
  console.log(result.getText());
} catch (error) {
  console.error(error instanceof Error ? error.name || error.message : String(error));
  process.exit(1);
}
