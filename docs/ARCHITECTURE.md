# Architecture

## Summary

The project is split into a pure TypeScript core, a browser editor, and a PNG CLI. The core owns QR generation, module protection, rendering, scoring, and warnings. The UI and CLI only adapt image IO and presentation.

## Data Flow

1. Payload and QR settings are passed to `createQrMatrix`.
2. The core generates candidate mask patterns, scores them against the selected image region, and chooses the best fit.
3. `embedQrArt` composites the QR into a square image region using the selected mode.
4. The result includes image pixels, QR metadata, a readability estimate, and actionable warnings.
5. The web app optionally attempts decoder validation after rendering.

## Core Concepts

- Protected modules: finder, separator, timing, alignment, format, and version modules. These receive stronger visual evidence.
- Quiet zone: the app uses a 4-module default border and biases it toward lightness.
- Stealth: higher values preserve more of the source image; lower values make the QR more obvious and reliable.
- Reliability score: an estimate based on sampled dark/light module contrast, protected-region contrast, quiet-zone condition, and symbol scale.

## Public Interfaces

- `createQrMatrix(payload, options)` returns module data, version, size, selected mask, and protected-map metadata.
- `embedQrArt(image, request)` returns composited RGBA pixels, metadata, score, and warnings.
- `estimateReadability(image, matrix, region, options)` can be used by UI or tests to rescore an image.

## Future Extensions

- Decoder-backed validation in CI with OpenCV or ZXing fixtures.
- Print profiles with minimum module size, paper/background calibration, and physical scan distance checks.
- QR-aware AI refinement mode that starts from the deterministic render and iterates against scanner validation.
