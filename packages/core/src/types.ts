export type ErrorCorrectionLevel = "L" | "M" | "Q" | "H";

export type EmbedMode = "stealth-halftone" | "soft-luma-blend";

export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export interface MutableRgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface PixelRegion {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

export interface QrMatrix {
  readonly payload: string;
  readonly size: number;
  readonly version: number;
  readonly errorCorrection: ErrorCorrectionLevel;
  readonly maskPattern: number | "auto";
  readonly modules: readonly boolean[];
  readonly protectedModules: readonly boolean[];
  readonly quietZoneModules: number;
}

export interface QrGenerationOptions {
  readonly errorCorrection?: ErrorCorrectionLevel;
  readonly minVersion?: number;
  readonly maxVersion?: number;
  readonly maskPattern?: number;
  readonly quietZoneModules?: number;
  readonly fitImage?: {
    readonly image: RgbaImage;
    readonly region: PixelRegion;
  };
}

export interface EmbedSettings extends QrGenerationOptions {
  readonly mode?: EmbedMode;
  readonly stealth?: number;
  readonly contrastBoost?: number;
}

export interface EmbedRequest extends EmbedSettings {
  readonly payload: string;
  readonly region: PixelRegion;
}

export interface QrWarning {
  readonly code:
    | "PAYLOAD_DENSE"
    | "LOW_CONTRAST"
    | "PROTECTED_LOW_CONTRAST"
    | "QUIET_ZONE_RISK"
    | "MODULE_TOO_SMALL";
  readonly severity: "info" | "warning" | "error";
  readonly message: string;
}

export interface ReadabilityEstimate {
  readonly score: number;
  readonly darkMean: number;
  readonly lightMean: number;
  readonly contrast: number;
  readonly protectedContrast: number;
  readonly quietZoneLightness: number;
  readonly modulePixelSize: number;
  readonly warnings: readonly QrWarning[];
}

export interface EmbedResult {
  readonly image: MutableRgbaImage;
  readonly matrix: QrMatrix;
  readonly region: PixelRegion;
  readonly estimate: ReadabilityEstimate;
}
