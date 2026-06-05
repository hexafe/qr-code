#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { embedQrArt, type EmbedMode, type ErrorCorrectionLevel, type RgbaImage } from "@qrart/core";

const require = createRequire(import.meta.url);
const { PNG } = require("pngjs") as typeof import("pngjs");

interface CliOptions {
  input: string;
  output: string;
  payload: string;
  mode: EmbedMode;
  errorCorrection: ErrorCorrectionLevel;
  stealth: number;
  contrastBoost: number;
  sizeRatio: number;
  xRatio: number;
  yRatio: number;
}

function usage(): string {
  return [
    "Usage:",
    "  qrart --input image.png --output qr-art.png --payload https://example.com",
    "",
    "Options:",
    "  --mode stealth-halftone|soft-luma-blend",
    "  --ecc H|Q|M|L",
    "  --stealth 0..1",
    "  --contrast 0..1",
    "  --size 0.28..0.9",
    "  --x 0..1",
    "  --y 0..1"
  ].join("\n");
}

function readArgs(argv: string[]): CliOptions {
  const args = new Map<string, string>();

  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];

    if (!key?.startsWith("--") || value === undefined) {
      throw new Error(usage());
    }

    args.set(key.slice(2), value);
  }

  const input = args.get("input");
  const output = args.get("output");
  const payload = args.get("payload");

  if (!input || !output || !payload) {
    throw new Error(usage());
  }

  return {
    input,
    output,
    payload,
    mode: (args.get("mode") ?? "stealth-halftone") as EmbedMode,
    errorCorrection: (args.get("ecc") ?? "H") as ErrorCorrectionLevel,
    stealth: Number(args.get("stealth") ?? 0.52),
    contrastBoost: Number(args.get("contrast") ?? 0.48),
    sizeRatio: Number(args.get("size") ?? 0.54),
    xRatio: Number(args.get("x") ?? 0.62),
    yRatio: Number(args.get("y") ?? 0.32)
  };
}

function pngToImage(png: InstanceType<typeof PNG>): RgbaImage {
  return {
    width: png.width,
    height: png.height,
    data: new Uint8ClampedArray(png.data)
  };
}

function imageToPng(image: RgbaImage): InstanceType<typeof PNG> {
  const png = new PNG({ width: image.width, height: image.height });
  png.data = Buffer.from(image.data);
  return png;
}

function main(): void {
  const options = readArgs(process.argv.slice(2));
  const png = PNG.sync.read(readFileSync(options.input)) as InstanceType<typeof PNG>;
  const image = pngToImage(png);
  const minEdge = Math.min(image.width, image.height);
  const size = Math.round(minEdge * Math.max(0.28, Math.min(0.9, options.sizeRatio)));
  const result = embedQrArt(image, {
    payload: options.payload,
    region: {
      x: Math.round((image.width - size) * Math.max(0, Math.min(1, options.xRatio))),
      y: Math.round((image.height - size) * Math.max(0, Math.min(1, options.yRatio))),
      size
    },
    mode: options.mode,
    errorCorrection: options.errorCorrection,
    stealth: options.stealth,
    contrastBoost: options.contrastBoost,
    quietZoneModules: 4
  });

  writeFileSync(options.output, PNG.sync.write(imageToPng(result.image)));

  console.log(
    JSON.stringify(
      {
        output: options.output,
        score: result.estimate.score,
        version: result.matrix.version,
        mask: result.matrix.maskPattern,
        modulePixelSize: Number(result.estimate.modulePixelSize.toFixed(2)),
        warnings: result.estimate.warnings
      },
      null,
      2
    )
  );
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
