export type AppState =
  | "idle"
  | "imageSelected"
  | "converting"
  | "completed"
  | "error";

export type OutputFormat = "STL" | "OBJ";

export type EditTool =
  | "erase"
  | "add"
  | "fill"
  | "clear"
  | "externalDelete"
  | "stamp"
  | "dimensions";

export interface ConversionParams {
  depthScale: number;
  smoothing: number;
  baseThickness: number;
  outputFormat: OutputFormat;
  modelWidth: number;
  modelHeight: number;
  modelDepth: number;
}

export interface ConversionResult {
  heightMap: number[][];
  width: number;
  height: number;
  params: ConversionParams;
  sourceImagePath: string;
  /** RGBA pixels at conversion resolution — used for preview texture. */
  sourcePixels: Uint8ClampedArray;
}

export interface CrosshairState {
  center: { x: number; y: number };
  leftPx: number;
  rightPx: number;
  topPx: number;
  bottomPx: number;
  symmetricDimensions: boolean;
  widthMm: number;
  lengthMm: number;
}

export interface EditingResult {
  imageBytes: Uint8Array;
  widthMm: number | null;
  lengthMm: number | null;
  crosshair: CrosshairState | null;
}

export interface MeshValidation {
  isWatertight: boolean;
  triangleCount: number;
  vertexCount: number;
  minThickness: number;
  maxHeight: number;
  warnings: string[];
}

export interface Triangle {
  v1: [number, number, number];
  v2: [number, number, number];
  v3: [number, number, number];
  normal: [number, number, number];
}

export const DEFAULT_PARAMS: ConversionParams = {
  depthScale: 5.0,
  smoothing: 0.5,
  baseThickness: 2.0,
  outputFormat: "STL",
  modelWidth: 100.0,
  modelHeight: 100.0,
  modelDepth: 10.0,
};

export const ALLOWED_EXTENSIONS = ["png", "jpg", "jpeg", "bmp", "tiff", "tif"];
export const MAX_FILE_SIZE = 52_428_800;
