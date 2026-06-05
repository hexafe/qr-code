import type { QrMatrix } from "./types.js";

function markRect(map: boolean[], size: number, x: number, y: number, width: number, height: number): void {
  const left = Math.max(0, x);
  const top = Math.max(0, y);
  const right = Math.min(size, x + width);
  const bottom = Math.min(size, y + height);

  for (let yy = top; yy < bottom; yy += 1) {
    for (let xx = left; xx < right; xx += 1) {
      map[yy * size + xx] = true;
    }
  }
}

export function getAlignmentPatternPositions(version: number): number[] {
  if (version <= 1) {
    return [];
  }

  const size = version * 4 + 17;
  const numAlign = Math.floor(version / 7) + 2;
  const step =
    version === 32
      ? 26
      : Math.ceil((version * 4 + numAlign * 2 + 1) / (numAlign * 2 - 2)) * 2;
  const positions = [6];

  for (let pos = size - 7; positions.length < numAlign; pos -= step) {
    positions.splice(1, 0, pos);
  }

  return positions;
}

export function buildProtectedModuleMap(size: number, version: number): boolean[] {
  const map = new Array<boolean>(size * size).fill(false);

  markRect(map, size, -1, -1, 9, 9);
  markRect(map, size, size - 8, -1, 9, 9);
  markRect(map, size, -1, size - 8, 9, 9);

  markRect(map, size, 6, 0, 1, size);
  markRect(map, size, 0, 6, size, 1);

  markRect(map, size, 0, 8, 9, 1);
  markRect(map, size, size - 8, 8, 8, 1);
  markRect(map, size, 8, 0, 1, 9);
  markRect(map, size, 8, size - 8, 1, 8);

  for (const row of getAlignmentPatternPositions(version)) {
    for (const col of getAlignmentPatternPositions(version)) {
      const overlapsTopLeft = row === 6 && col === 6;
      const overlapsTopRight = row === 6 && col === size - 7;
      const overlapsBottomLeft = row === size - 7 && col === 6;

      if (!overlapsTopLeft && !overlapsTopRight && !overlapsBottomLeft) {
        markRect(map, size, col - 2, row - 2, 5, 5);
      }
    }
  }

  if (version >= 7) {
    markRect(map, size, size - 11, 0, 3, 6);
    markRect(map, size, 0, size - 11, 6, 3);
  }

  return map;
}

export function isProtectedModule(matrix: QrMatrix, x: number, y: number): boolean {
  return matrix.protectedModules[y * matrix.size + x] ?? false;
}
