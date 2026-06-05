import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createQrMatrix, estimateReadability } from "../packages/core/dist/index.js";

const require = createRequire(import.meta.url);
const { PNG } = require("pngjs");

const OUT_DIR = new URL("../outputs/", import.meta.url);
const PAYLOAD = process.env.QRART_PAYLOAD ?? "ARCHIWUM";
const MODE = process.env.QRART_MODE ?? "soft-luma-blend";
const WIDTH = 1280;
const HEIGHT = 720;
const SCALE = 4;
const LOW_W = WIDTH / SCALE;
const LOW_H = HEIGHT / SCALE;

const PIE = "/home/hexaf/Projects/pieczargotchi";

function readPng(path) {
  return PNG.sync.read(readFileSync(path));
}

function makePng(width, height, fill = [0, 0, 0, 255]) {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = fill[0];
    png.data[i + 1] = fill[1];
    png.data[i + 2] = fill[2];
    png.data[i + 3] = fill[3];
  }
  return png;
}

function hash(x, y, seed = 1) {
  let n = x * 374761393 + y * 668265263 + seed * 2147483647;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function setPixel(png, x, y, rgba) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const i = (Math.floor(y) * png.width + Math.floor(x)) * 4;
  png.data[i] = rgba[0];
  png.data[i + 1] = rgba[1];
  png.data[i + 2] = rgba[2];
  png.data[i + 3] = rgba[3] ?? 255;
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

function fillCircle(png, cx, cy, radius, rgba) {
  const rr = radius * radius;
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y += 1) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= rr) {
        setPixel(png, x, y, rgba);
      }
    }
  }
}

function blendPixel(png, x, y, rgba, alpha) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height || alpha <= 0) return;
  const i = (Math.floor(y) * png.width + Math.floor(x)) * 4;
  const inv = 1 - alpha;
  png.data[i] = Math.round(rgba[0] * alpha + png.data[i] * inv);
  png.data[i + 1] = Math.round(rgba[1] * alpha + png.data[i + 1] * inv);
  png.data[i + 2] = Math.round(rgba[2] * alpha + png.data[i + 2] * inv);
  png.data[i + 3] = 255;
}

function blendRect(png, x, y, w, h, rgba, alpha) {
  const left = Math.max(0, Math.floor(x));
  const top = Math.max(0, Math.floor(y));
  const right = Math.min(png.width, Math.ceil(x + w));
  const bottom = Math.min(png.height, Math.ceil(y + h));
  for (let yy = top; yy < bottom; yy += 1) {
    for (let xx = left; xx < right; xx += 1) {
      blendPixel(png, xx, yy, rgba, alpha);
    }
  }
}

function blitNearest(dest, source, dx, dy, dw, dh, sx = 0, sy = 0, sw = source.width, sh = source.height, opacity = 1) {
  for (let y = 0; y < dh; y += 1) {
    const srcY = Math.floor(sy + (y / dh) * sh);
    for (let x = 0; x < dw; x += 1) {
      const srcX = Math.floor(sx + (x / dw) * sw);
      const si = (srcY * source.width + srcX) * 4;
      const a = (source.data[si + 3] / 255) * opacity;
      if (a <= 0) continue;

      const tx = Math.floor(dx + x);
      const ty = Math.floor(dy + y);
      if (tx < 0 || ty < 0 || tx >= dest.width || ty >= dest.height) continue;
      const di = (ty * dest.width + tx) * 4;
      const inv = 1 - a;
      dest.data[di] = Math.round(source.data[si] * a + dest.data[di] * inv);
      dest.data[di + 1] = Math.round(source.data[si + 1] * a + dest.data[di + 1] * inv);
      dest.data[di + 2] = Math.round(source.data[si + 2] * a + dest.data[di + 2] * inv);
      dest.data[di + 3] = 255;
    }
  }
}

function upscaleNearest(source, scale) {
  const dest = makePng(source.width * scale, source.height * scale);
  for (let y = 0; y < dest.height; y += 1) {
    for (let x = 0; x < dest.width; x += 1) {
      const sx = Math.floor(x / scale);
      const sy = Math.floor(y / scale);
      const si = (sy * source.width + sx) * 4;
      const di = (y * dest.width + x) * 4;
      dest.data[di] = source.data[si];
      dest.data[di + 1] = source.data[si + 1];
      dest.data[di + 2] = source.data[si + 2];
      dest.data[di + 3] = source.data[si + 3];
    }
  }
  return dest;
}

function drawLowResBackdrop() {
  const png = makePng(LOW_W, LOW_H, [23, 40, 42, 255]);

  for (let y = 0; y < LOW_H; y += 1) {
    for (let x = 0; x < LOW_W; x += 1) {
      const sky = y / LOW_H;
      const mist = hash(Math.floor(x / 5), Math.floor(y / 4), 7) * 14;
      const r = Math.round(34 + sky * 34 + mist * 0.35);
      const g = Math.round(58 + sky * 48 + mist);
      const b = Math.round(68 + sky * 30 + mist * 0.6);
      setPixel(png, x, y, [r, g, b, 255]);
    }
  }

  const distant = [
    [14, 48, 74, 92, [26, 62, 50, 255]],
    [74, 36, 58, 110, [31, 72, 55, 255]],
    [154, 32, 68, 116, [28, 65, 53, 255]],
    [250, 40, 54, 98, [27, 58, 51, 255]]
  ];
  for (const [x, y, w, h, color] of distant) {
    fillRect(png, x, y, w, h, color);
    fillCircle(png, x + w * 0.5, y + 4, w * 0.42, color);
  }

  for (let i = 0; i < 74; i += 1) {
    const x = Math.floor(hash(i, 1, 13) * LOW_W);
    const y = Math.floor(84 + hash(i, 2, 17) * 78);
    const h = Math.floor(16 + hash(i, 4, 21) * 44);
    const color = hash(i, 7, 2) > 0.5 ? [28, 86, 52, 255] : [39, 112, 61, 255];
    fillRect(png, x, y - h, 2 + Math.floor(hash(i, 3, 5) * 3), h, color);
    fillCircle(png, x + 1, y - h, 2 + hash(i, 9, 8) * 3, [color[0] + 18, color[1] + 24, color[2] + 8, 255]);
  }

  fillRect(png, 0, 122, LOW_W, 58, [39, 96, 45, 255]);
  for (let y = 118; y < LOW_H; y += 1) {
    for (let x = 0; x < LOW_W; x += 1) {
      const n = hash(x, y, 31);
      const shade = Math.floor(n * 42);
      const base = y > 151 ? [26, 72, 39] : [44, 117, 52];
      setPixel(png, x, y, [base[0] + shade * 0.4, base[1] + shade, base[2] + shade * 0.28, 255]);
    }
  }

  for (let i = 0; i < 540; i += 1) {
    const x = Math.floor(hash(i, 11, 2) * LOW_W);
    const y = Math.floor(116 + hash(i, 17, 3) * 62);
    const h = 2 + Math.floor(hash(i, 19, 4) * 9);
    const color = hash(i, 23, 5) > 0.52 ? [78, 156, 61, 255] : [31, 112, 50, 255];
    fillRect(png, x, y - h, 1, h, color);
  }

  // A naturally square-ish moss ruin on the right gives the QR a place to live.
  fillRect(png, 178, 38, 98, 98, [42, 86, 68, 255]);
  for (let y = 38; y < 136; y += 1) {
    for (let x = 178; x < 276; x += 1) {
      const n = hash(x, y, 97);
      const moss = hash(Math.floor(x / 3), Math.floor(y / 3), 101);
      const r = Math.round(38 + n * 22 + moss * 16);
      const g = Math.round(80 + n * 36 + moss * 48);
      const b = Math.round(60 + n * 16 + moss * 8);
      setPixel(png, x, y, [r, g, b, 255]);
    }
  }
  for (let i = 0; i < 170; i += 1) {
    const x = 180 + Math.floor(hash(i, 31, 6) * 94);
    const y = 40 + Math.floor(hash(i, 37, 7) * 94);
    const color = hash(i, 41, 8) > 0.62 ? [108, 169, 77, 255] : [25, 74, 48, 255];
    fillRect(png, x, y, 1 + Math.floor(hash(i, 43, 9) * 3), 1, color);
  }

  for (let i = 0; i < 34; i += 1) {
    const x = Math.floor(hash(i, 47, 10) * LOW_W);
    const y = Math.floor(116 + hash(i, 53, 11) * 54);
    const cap = hash(i, 59, 12) > 0.5 ? [238, 220, 151, 255] : [232, 178, 104, 255];
    fillRect(png, x - 1, y - 5, 3, 5, [219, 179, 124, 255]);
    fillCircle(png, x, y - 6, 4, cap);
    fillRect(png, x - 3, y - 4, 7, 2, cap);
  }

  for (let i = 0; i < 42; i += 1) {
    const x = Math.floor(hash(i, 61, 13) * LOW_W);
    const y = Math.floor(22 + hash(i, 67, 14) * 88);
    const c = hash(i, 71, 15) > 0.55 ? [230, 250, 182, 255] : [160, 222, 142, 255];
    setPixel(png, x, y, c);
    if (hash(i, 73, 16) > 0.72) setPixel(png, x + 1, y, c);
  }

  return png;
}

function makeDebugOverlay(image, result) {
  const debug = PNG.sync.read(PNG.sync.write(image));
  const { region, matrix } = result;
  const totalModules = matrix.size + matrix.quietZoneModules * 2;
  const moduleSize = region.size / totalModules;
  for (let y = 0; y < matrix.size; y += 1) {
    for (let x = 0; x < matrix.size; x += 1) {
      const offset = y * matrix.size + x;
      if (!matrix.modules[offset] && !matrix.protectedModules[offset]) continue;
      const color = matrix.protectedModules[offset] ? [255, 72, 48, 90] : [40, 190, 138, 55];
      fillRect(
        debug,
        region.x + (x + matrix.quietZoneModules) * moduleSize,
        region.y + (y + matrix.quietZoneModules) * moduleSize,
        Math.max(1, moduleSize),
        Math.max(1, moduleSize),
        color
      );
    }
  }
  fillRect(debug, region.x, region.y, region.size, 4, [255, 72, 48, 255]);
  fillRect(debug, region.x, region.y + region.size - 4, region.size, 4, [255, 72, 48, 255]);
  fillRect(debug, region.x, region.y, 4, region.size, [255, 72, 48, 255]);
  fillRect(debug, region.x + region.size - 4, region.y, 4, region.size, [255, 72, 48, 255]);
  return debug;
}

function drawMossRuinField(scene) {
  const x0 = 672;
  const y0 = 112;
  const w = 500;
  const h = 454;

  blendRect(scene, x0, y0, w, h, [83, 130, 83, 255], 0.58);

  for (let y = y0; y < y0 + h; y += 8) {
    for (let x = x0; x < x0 + w; x += 8) {
      const n = hash(Math.floor(x / 8), Math.floor(y / 8), 211);
      const m = hash(Math.floor(x / 20), Math.floor(y / 20), 223);
      const color =
        n > 0.72
          ? [125 + m * 42, 174 + m * 34, 108 + m * 24, 255]
          : n < 0.22
            ? [36 + m * 20, 84 + m * 24, 50 + m * 14, 255]
            : [76 + m * 28, 128 + m * 36, 76 + m * 22, 255];
      blendRect(scene, x, y, 8, 8, color, 0.78);
    }
  }

  for (let y = y0; y < y0 + h; y += 24) {
    blendRect(scene, x0, y, w, 2, [176, 211, 146, 255], 0.14);
  }
  for (let x = x0; x < x0 + w; x += 24) {
    blendRect(scene, x, y0, 2, h, [23, 82, 47, 255], 0.1);
  }

  // Irregular moss sigils keep the wall busy without creating extra QR finder candidates.
  const glyphs = [
    [708, 152, 48],
    [1140, 178, 36],
    [730, 412, 38],
    [1030, 118, 34],
    [690, 504, 44],
    [1160, 438, 30]
  ];

  for (const [gx, gy, s] of glyphs) {
    blendRect(scene, gx, gy, s, s, [145, 193, 118, 255], 0.2);
    blendRect(scene, gx + s * 0.12, gy + s * 0.12, s * 0.76, s * 0.76, [152, 203, 126, 255], 0.34);
    blendRect(scene, gx + s * 0.28, gy + s * 0.22, s * 0.5, s * 0.48, [31, 91, 52, 255], 0.32);
    blendRect(scene, gx + s * 0.08, gy + s * 0.62, s * 0.34, s * 0.12, [34, 103, 56, 255], 0.28);
    blendRect(scene, gx + s * 0.56, gy + s * 0.08, s * 0.12, s * 0.3, [184, 222, 148, 255], 0.22);
  }

  for (let i = 0; i < 260; i += 1) {
    const x = x0 + Math.floor(hash(i, 227, 17) * w);
    const y = y0 + Math.floor(hash(i, 229, 19) * h);
    const color = hash(i, 233, 21) > 0.55 ? [130, 189, 94, 255] : [18, 84, 44, 255];
    blendRect(scene, x, y, 3 + Math.floor(hash(i, 239, 23) * 8), 3 + Math.floor(hash(i, 241, 29) * 8), color, 0.35);
  }
}

function drawOrganicQr(scene, payload, region) {
  const matrix = createQrMatrix(payload, {
    errorCorrection: "H",
    quietZoneModules: Number(process.env.QRART_QUIET ?? 2),
    fitImage: {
      image: {
        width: scene.width,
        height: scene.height,
        data: new Uint8ClampedArray(scene.data)
      },
      region
    }
  });
  const totalModules = matrix.size + matrix.quietZoneModules * 2;
  const moduleSize = region.size / totalModules;

  for (let my = 0; my < totalModules; my += 1) {
    for (let mx = 0; mx < totalModules; mx += 1) {
      const qx = mx - matrix.quietZoneModules;
      const qy = my - matrix.quietZoneModules;
      const isQuiet = qx < 0 || qy < 0 || qx >= matrix.size || qy >= matrix.size;
      const offset = qy * matrix.size + qx;
      const dark = !isQuiet && Boolean(matrix.modules[offset]);
      const protectedModule = !isQuiet && Boolean(matrix.protectedModules[offset]);
      const px = region.x + mx * moduleSize;
      const py = region.y + my * moduleSize;
      const jitter = hash(mx, my, 271);
      const pad = isQuiet ? 0 : protectedModule ? 0.45 : 1.1 + jitter * 0.9;
      const alpha = isQuiet ? 0.18 : protectedModule ? 0.9 : dark ? 0.78 : 0.68;
      const color = isQuiet
        ? [154, 198, 126, 255]
        : dark
          ? [8 + jitter * 14, 54 + jitter * 24, 32 + jitter * 14, 255]
          : [153 + jitter * 32, 204 + jitter * 26, 126 + jitter * 22, 255];

      blendRect(scene, px + pad, py + pad, moduleSize - pad * 2, moduleSize - pad * 2, color, alpha);

      if (!isQuiet && !protectedModule) {
        const fleckColor = dark ? [77, 126, 70, 255] : [33, 95, 51, 255];
        const fx = px + moduleSize * (0.18 + hash(mx, my, 277) * 0.55);
        const fy = py + moduleSize * (0.18 + hash(mx, my, 281) * 0.55);
        blendRect(scene, fx, fy, Math.max(2, moduleSize * 0.18), Math.max(2, moduleSize * 0.18), fleckColor, 0.16);
      }
    }
  }

  // Break the silhouette with vines and spore pixels while keeping finder centers readable.
  for (let i = 0; i < 160; i += 1) {
    const x = region.x - 20 + Math.floor(hash(i, 293, 31) * (region.size + 54));
    const y = region.y - 18 + Math.floor(hash(i, 307, 37) * (region.size + 52));
    const h = 5 + Math.floor(hash(i, 311, 41) * 18);
    const color = hash(i, 313, 43) > 0.55 ? [96, 161, 70, 255] : [28, 101, 51, 255];
    blendRect(scene, x, y, 3, h, color, 0.12);
  }

  for (let i = 0; i < 420; i += 1) {
    const x = region.x - 54 + Math.floor(hash(i, 331, 47) * (region.size + 118));
    const y = region.y - 48 + Math.floor(hash(i, 337, 53) * (region.size + 108));
    const w = 5 + Math.floor(hash(i, 347, 59) * 18);
    const h = 5 + Math.floor(hash(i, 349, 61) * 18);
    const color = hash(i, 353, 67) > 0.48 ? [126, 174, 100, 255] : [38, 101, 55, 255];
    blendRect(scene, x, y, w, h, color, 0.08);
  }

  blendRect(scene, region.x - 26, region.y - 28, region.size + 58, region.size + 58, [89, 136, 82, 255], 0.08);

  const estimate = estimateReadability(
    {
      width: scene.width,
      height: scene.height,
      data: new Uint8ClampedArray(scene.data)
    },
    matrix,
    region
  );

  return {
    image: {
      width: scene.width,
      height: scene.height,
      data: new Uint8ClampedArray(scene.data)
    },
    region,
    matrix,
    estimate
  };
}

mkdirSync(OUT_DIR, { recursive: true });

const awake = readPng(`${PIE}/assets/awake.png`);
const grass = readPng(`${PIE}/assets/environment/grass_patch.png`);
const sparkle = readPng(`${PIE}/dist/assets/effects/sparkle_sheet.png`);
const spore = readPng(`${PIE}/dist/assets/effects/spore_cloud_sheet.png`);
const low = drawLowResBackdrop();
const scene = upscaleNearest(low, SCALE);

drawMossRuinField(scene);
blitNearest(scene, grass, -36, 536, 560, 174);
blitNearest(scene, grass, 356, 560, 548, 168);
blitNearest(scene, grass, 810, 542, 572, 176);
blitNearest(scene, spore, 860, 84, 260, 130, 0, 0, 512, 512, 0.2);
blitNearest(scene, sparkle, 944, 110, 164, 164, 0, 0, 512, 512, 0.26);
blitNearest(scene, sparkle, 1135, 278, 108, 108, 0, 0, 512, 512, 0.22);
blitNearest(scene, awake, 108, 210, 438, 438);

// Foreground pixels after sprite placement keep the final output cohesive.
for (let i = 0; i < 460; i += 1) {
  const x = Math.floor(hash(i, 101, 2) * WIDTH);
  const y = Math.floor(542 + hash(i, 107, 3) * 142);
  const h = 8 + Math.floor(hash(i, 109, 4) * 32);
  const color = hash(i, 113, 5) > 0.48 ? [82, 167, 58, 255] : [29, 111, 48, 255];
  fillRect(scene, x, y - h, 4, h, color);
}

const region = {
  x: Number(process.env.QRART_REGION_X ?? 880),
  y: Number(process.env.QRART_REGION_Y ?? 205),
  size: Number(process.env.QRART_REGION_SIZE ?? 220)
};
const result = drawOrganicQr(scene, PAYLOAD, region);

const finalPng = new PNG({ width: result.image.width, height: result.image.height });
finalPng.data = Buffer.from(result.image.data);
const debug = makeDebugOverlay(finalPng, result);

writeFileSync(new URL("pieczarka-hidden-qr-scene.png", OUT_DIR), PNG.sync.write(finalPng));
writeFileSync(new URL("pieczarka-hidden-qr-scene-debug.png", OUT_DIR), PNG.sync.write(debug));
writeFileSync(
  new URL("pieczarka-hidden-qr-scene.json", OUT_DIR),
  JSON.stringify(
    {
      payload: PAYLOAD,
      sourceAssets: [
        `${PIE}/assets/awake.png`,
        `${PIE}/assets/environment/grass_patch.png`,
        `${PIE}/dist/assets/effects/sparkle_sheet.png`,
        `${PIE}/dist/assets/effects/spore_cloud_sheet.png`
      ],
      output: "outputs/pieczarka-hidden-qr-scene.png",
      debugOutput: "outputs/pieczarka-hidden-qr-scene-debug.png",
      region,
      mode: "scene-native-moss-mosaic",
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

console.log(
  JSON.stringify(
    {
      output: "outputs/pieczarka-hidden-qr-scene.png",
      debugOutput: "outputs/pieczarka-hidden-qr-scene-debug.png",
      payload: PAYLOAD,
      mode: "scene-native-moss-mosaic",
      score: result.estimate.score,
      version: result.matrix.version,
      mask: result.matrix.maskPattern,
      warnings: result.estimate.warnings
    },
    null,
    2
  )
);
