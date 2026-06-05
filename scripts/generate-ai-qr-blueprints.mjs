import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createQrMatrix } from "../packages/core/dist/index.js";

const require = createRequire(import.meta.url);
const { PNG } = require("pngjs");

const OUT_DIR = process.env.QRART_BLUEPRINT_OUT_DIR ?? "outputs/ai-qr-control";
const PAYLOAD = process.env.QRART_PAYLOAD ?? "ARCHIWUM";
const SIZE = Number(process.env.QRART_BLUEPRINT_SIZE ?? 1024);

function makePng(width, height, fill) {
  const png = new PNG({ width, height });
  for (let offset = 0; offset < png.data.length; offset += 4) {
    png.data[offset] = fill[0];
    png.data[offset + 1] = fill[1];
    png.data[offset + 2] = fill[2];
    png.data[offset + 3] = fill[3] ?? 255;
  }
  return png;
}

function setPixel(png, x, y, rgba) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const offset = (Math.floor(y) * png.width + Math.floor(x)) * 4;
  png.data[offset] = rgba[0];
  png.data[offset + 1] = rgba[1];
  png.data[offset + 2] = rgba[2];
  png.data[offset + 3] = rgba[3] ?? 255;
}

function fillRect(png, x, y, w, h, rgba) {
  const left = Math.max(0, Math.floor(x));
  const top = Math.max(0, Math.floor(y));
  const right = Math.min(png.width, Math.ceil(x + w));
  const bottom = Math.min(png.height, Math.ceil(y + h));
  for (let yy = top; yy < bottom; yy += 1) {
    for (let xx = left; xx < right; xx += 1) {
      setPixel(png, xx, yy, rgba);
    }
  }
}

function hash(x, y, seed = 1) {
  let n = x * 374761393 + y * 668265263 + seed * 2147483647;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function drawQrControl({ grayLight = true } = {}) {
  const matrix = createQrMatrix(PAYLOAD, { errorCorrection: "H", quietZoneModules: 4 });
  const totalModules = matrix.size + matrix.quietZoneModules * 2;
  const moduleSize = Number(process.env.QRART_CONTROL_MODULE_SIZE ?? 16);
  const qrSize = moduleSize * totalModules;
  const origin = Math.floor((SIZE - qrSize) / 2);
  const light = grayLight ? [128, 128, 128, 255] : [255, 255, 255, 255];
  const png = makePng(SIZE, SIZE, [128, 128, 128, 255]);

  for (let y = 0; y < totalModules; y += 1) {
    for (let x = 0; x < totalModules; x += 1) {
      const qx = x - matrix.quietZoneModules;
      const qy = y - matrix.quietZoneModules;
      const dark = qx >= 0 && qy >= 0 && qx < matrix.size && qy < matrix.size && matrix.modules[qy * matrix.size + qx];
      fillRect(png, origin + x * moduleSize, origin + y * moduleSize, moduleSize, moduleSize, dark ? [0, 0, 0, 255] : light);
    }
  }

  return { png, matrix, moduleSize, origin };
}

function drawVillageInit(qr) {
  const png = makePng(SIZE, SIZE, [28, 48, 52, 255]);

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const sky = y / SIZE;
      const n = hash(Math.floor(x / 16), Math.floor(y / 16), 11);
      setPixel(png, x, y, [
        Math.round(30 + sky * 42 + n * 10),
        Math.round(55 + sky * 45 + n * 14),
        Math.round(68 + sky * 24 + n * 8),
        255
      ]);
    }
  }

  for (let i = 0; i < 34; i += 1) {
    const x = Math.floor(hash(i, 3, 17) * SIZE);
    const y = Math.floor(190 + hash(i, 5, 19) * 360);
    const h = Math.floor(120 + hash(i, 7, 23) * 310);
    fillRect(png, x, y - h, 18 + hash(i, 11, 29) * 24, h, [27, 83, 51, 255]);
    fillRect(png, x - 18, y - h, 72, 32, [44, 119, 62, 255]);
  }

  fillRect(png, 0, SIZE * 0.65, SIZE, SIZE * 0.35, [46, 118, 52, 255]);
  for (let i = 0; i < 1400; i += 1) {
    const x = Math.floor(hash(i, 13, 31) * SIZE);
    const y = Math.floor(SIZE * 0.62 + hash(i, 17, 37) * SIZE * 0.34);
    const h = 8 + Math.floor(hash(i, 19, 41) * 36);
    const color = hash(i, 23, 43) > 0.5 ? [90, 170, 62, 255] : [30, 112, 50, 255];
    fillRect(png, x, y - h, 4, h, color);
  }

  // Arrange village structures using the QR module grid so diffusion has scene-native carriers.
  const matrix = qr.matrix;
  const totalModules = matrix.size + matrix.quietZoneModules * 2;
  for (let y = 0; y < totalModules; y += 1) {
    for (let x = 0; x < totalModules; x += 1) {
      const qx = x - matrix.quietZoneModules;
      const qy = y - matrix.quietZoneModules;
      const dark = qx >= 0 && qy >= 0 && qx < matrix.size && qy < matrix.size && matrix.modules[qy * matrix.size + qx];
      const px = qr.origin + x * qr.moduleSize;
      const py = qr.origin + y * qr.moduleSize;
      const jitter = hash(x, y, 47);

      if (dark) {
        const color = jitter > 0.58 ? [33, 78, 48, 255] : [42, 91, 54, 255];
        fillRect(png, px + 3, py + 3, qr.moduleSize - 6, qr.moduleSize - 6, color);
      } else if (hash(x, y, 53) > 0.62) {
        fillRect(png, px + 7, py + 7, qr.moduleSize - 14, qr.moduleSize - 14, [132, 181, 104, 255]);
      }
    }
  }

  // Mushroom houses, wells, waterfall, and bridge motifs reduce the chance of a pasted QR look.
  for (const house of [
    [156, 580, 122],
    [690, 614, 96],
    [786, 446, 112],
    [540, 708, 86],
    [322, 672, 100]
  ]) {
    const [x, y, s] = house;
    fillRect(png, x + s * 0.28, y, s * 0.44, s * 0.62, [225, 181, 126, 255]);
    fillRect(png, x, y - s * 0.28, s, s * 0.38, [232, 214, 142, 255]);
    fillRect(png, x + s * 0.2, y - s * 0.18, s * 0.18, s * 0.14, [244, 236, 187, 255]);
    fillRect(png, x + s * 0.48, y + s * 0.2, s * 0.16, s * 0.16, [54, 65, 51, 255]);
  }

  fillRect(png, 94, 152, 142, 416, [74, 134, 139, 255]);
  for (let i = 0; i < 42; i += 1) {
    fillRect(png, 104 + hash(i, 71, 61) * 116, 154 + i * 9, 16, 28, [154, 215, 198, 255]);
  }
  fillRect(png, 226, 556, 220, 34, [102, 80, 54, 255]);

  return png;
}

mkdirSync(OUT_DIR, { recursive: true });

const qr = drawQrControl({ grayLight: true });
const highContrastQr = drawQrControl({ grayLight: false });
const init = drawVillageInit(qr);
writeFileSync(`${OUT_DIR}/archiwum-qr-control-gray.png`, PNG.sync.write(qr.png));
writeFileSync(`${OUT_DIR}/archiwum-qr-control.png`, PNG.sync.write(highContrastQr.png));
writeFileSync(`${OUT_DIR}/pieczarka-village-init.png`, PNG.sync.write(init));
writeFileSync(
  `${OUT_DIR}/blueprint.json`,
  JSON.stringify(
    {
      payload: PAYLOAD,
      size: SIZE,
      qrVersion: qr.matrix.version,
      qrMask: qr.matrix.maskPattern,
      moduleSize: qr.moduleSize,
      controlImage: `${OUT_DIR}/archiwum-qr-control-gray.png`,
      highContrastControlImage: `${OUT_DIR}/archiwum-qr-control.png`,
      initImage: `${OUT_DIR}/pieczarka-village-init.png`
    },
    null,
    2
  )
);

console.log(
  JSON.stringify(
    {
      payload: PAYLOAD,
      controlImage: `${OUT_DIR}/archiwum-qr-control-gray.png`,
      highContrastControlImage: `${OUT_DIR}/archiwum-qr-control.png`,
      initImage: `${OUT_DIR}/pieczarka-village-init.png`,
      qrVersion: qr.matrix.version,
      qrMask: qr.matrix.maskPattern
    },
    null,
    2
  )
);
