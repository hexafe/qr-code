# QR Art Research Notes

## Practical Readability Constraints

- A normal phone scanner still expects QR fundamentals: finder patterns, timing patterns, alignment patterns for larger versions, enough dark/light contrast, and a clear quiet zone.
- The ISO-style quiet zone recommendation is 4 modules around the symbol. In image art this region can be visually blended, but the generated export should still bias it toward readable light background.
- Higher error correction improves resilience but increases symbol density for the same payload. The product defaults to high error correction and encourages short URLs.
- Truly invisible QR codes are outside the reliable scope for commodity cameras. This project targets subtle visual integration that remains scanner-readable.

## Embedding Techniques

- `stealth-halftone`: deterministic MVP. It preserves center evidence inside each QR module and lets outer pixels approximate the source image through ordered dithering.
- `soft-luma-blend`: lower-impact visual overlay. It is subtler but less robust because module evidence can disappear in busy or low-contrast areas.
- QR-aware AI refinement is a future mode. It should start from a deterministic, already-readable QR composite and reject results that do not decode.

## Scanner Strategy

- The app estimates scan reliability from module luminance contrast and protected-region strength.
- Browser validation can use native `BarcodeDetector` where available and an optional `@zxing/browser` fallback.
- Production acceptance should include physical-device tests because camera pipelines vary by platform, lighting, screen glare, image compression, and display size.

## Key Sources

- DENSO WAVE QR Code basics and quiet-zone guidance: https://www.qrcode.com/en/howto/code.html/index.html
- DENSO WAVE QR Code versions: https://www.qrcode.com/en/about/version.html
- Nayuki QR Code generator library: https://www.nayuki.io/page/qr-code-generator-library
- QArt algorithm notes: https://research.swtch.com/qart
- Halftone QR Codes paper/project: https://cgv.cs.nthu.edu.tw/projects/recreational_graphics/halftone_qrcodes/
- OpenCV QRCodeDetector API: https://docs.opencv.org/3.4/de/dc3/classcv_1_1QRCodeDetector.html
- MDN BarcodeDetector API: https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector
