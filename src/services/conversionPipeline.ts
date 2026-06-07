import type { ConversionParams, ConversionResult } from "../types/models";
import {
  ConversionException,
  decodeImage,
  resizeImage,
  type ImageData,
} from "../utils/imageDecode";
import { log } from "../logging";
import { processPixels } from "./conversionCore";

export const MAX_PROCESSING_DIMENSION = 2048;

export interface ConversionPayload {
  imageBytes: Uint8Array;
  imagePath: string;
  modelDepth: number;
  smoothing: number;
  baseThickness: number;
}

export interface ProcessedImagePayload {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  imagePath: string;
  modelDepth: number;
  smoothing: number;
  baseThickness: number;
}

function preprocess(image: ImageData): ImageData {
  const maxDim = Math.max(image.width, image.height);
  if (maxDim <= MAX_PROCESSING_DIMENSION) {
    log.conversion.debug("Preprocess skipped — within dimension cap", {
      width: image.width,
      height: image.height,
      maxDim,
    });
    return image;
  }
  const scale = MAX_PROCESSING_DIMENSION / maxDim;
  const newW = Math.max(
    1,
    Math.min(MAX_PROCESSING_DIMENSION, Math.round(image.width * scale))
  );
  const newH = Math.max(
    1,
    Math.min(MAX_PROCESSING_DIMENSION, Math.round(image.height * scale))
  );
  log.conversion.info("Preprocess resize", {
    from: { w: image.width, h: image.height },
    to: { w: newW, h: newH },
    scale,
  });
  return resizeImage(image, newW, newH);
}

export async function prepareImageForConversion(
  payload: ConversionPayload,
  traceId?: string
): Promise<ProcessedImagePayload> {
  const logger = traceId
    ? log.conversion.withContext({ traceId })
    : log.conversion;

  return logger.span("prepareImageForConversion", async () => {
    if (!payload.imageBytes || payload.imageBytes.length === 0) {
      throw new ConversionException("Image file is empty.");
    }

    const bytes = toUint8Array(payload.imageBytes);
    logger.debug("Decoding image for conversion", {
      imagePath: payload.imagePath,
      byteLength: bytes.length,
    });

    const decoded = await decodeImage(bytes, payload.imagePath);
    logger.debug("Image decoded", { width: decoded.width, height: decoded.height });

    const processed = preprocess(decoded);
    return {
      width: processed.width,
      height: processed.height,
      data: processed.data,
      imagePath: payload.imagePath,
      modelDepth: payload.modelDepth,
      smoothing: payload.smoothing,
      baseThickness: payload.baseThickness,
    };
  });
}

export function runConversionFromPixels(
  prepared: ProcessedImagePayload,
  params: ConversionParams,
  traceId?: string
): ConversionResult {
  const logger = traceId
    ? log.conversion.withContext({ traceId })
    : log.conversion;

  return logger.spanSync("runConversionFromPixels", () => {
    const heightMap = processPixels(
      prepared,
      prepared.smoothing,
      prepared.baseThickness,
      prepared.modelDepth
    );

    let nonZero = 0;
    let maxH = 0;
    for (const row of heightMap) {
      for (const v of row) {
        if (v > 0) nonZero++;
        if (v > maxH) maxH = v;
      }
    }

    logger.info("Height map generated", {
      grid: `${prepared.width}x${prepared.height}`,
      nonZeroPixels: nonZero,
      extrusionHeightMm: maxH,
    });

    return {
      heightMap,
      width: prepared.width,
      height: prepared.height,
      params,
      sourceImagePath: prepared.imagePath,
      sourcePixels: new Uint8ClampedArray(prepared.data),
    };
  });
}

export async function runConversionPipeline(
  payload: ConversionPayload,
  params: ConversionParams,
  traceId?: string
): Promise<ConversionResult> {
  const prepared = await prepareImageForConversion(payload, traceId);
  return runConversionFromPixels(prepared, params, traceId);
}

function toUint8Array(bytes: Uint8Array | number[]): Uint8Array {
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}
