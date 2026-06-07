import type { ConversionParams, ConversionResult } from "../types/models";
import { ConversionException } from "../utils/imageDecode";
import { log } from "../logging";
import { ConversionCache } from "./conversionCache";
import { runConversionPipeline, type ConversionPayload } from "./conversionPipeline";

export type ProgressCallback = (progress: number, stage: string) => void;
export type CancelCheck = () => boolean;

function toUint8Array(bytes: Uint8Array | number[]): Uint8Array {
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

export class ConversionService {
  static async convert(options: {
    imagePath?: string | null;
    imageBytes?: Uint8Array | number[] | null;
    params: ConversionParams;
    onProgress?: ProgressCallback;
    isCancelled?: CancelCheck;
  }): Promise<ConversionResult | null> {
    const { imagePath, imageBytes, params, onProgress, isCancelled } = options;
    const op = log.conversion.startOperation("convert", {
      imagePath,
      byteLength: imageBytes
        ? Array.isArray(imageBytes)
          ? imageBytes.length
          : imageBytes.length
        : 0,
      params: {
        smoothing: params.smoothing,
        baseThickness: params.baseThickness,
        modelDepth: params.modelDepth,
        modelWidth: params.modelWidth,
        modelHeight: params.modelHeight,
        outputFormat: params.outputFormat,
      },
    });

    const report = (progress: number, stage: string) => {
      log.conversion.debug("Progress", { progress, stage });
      onProgress?.(progress, stage);
    };

    report(0, "Reading file…");

    if (!imageBytes || (Array.isArray(imageBytes) ? imageBytes.length : imageBytes.length) === 0) {
      const err = new ConversionException("No image data available.");
      op.fail(err);
      throw err;
    }

    if (isCancelled?.()) {
      op.logger.warn("Conversion cancelled before start");
      return null;
    }

    report(0.05, "File loaded");
    report(0.1, "Processing image…");

    const normalizedBytes = toUint8Array(imageBytes);
    const payload: ConversionPayload = {
      imageBytes: normalizedBytes,
      imagePath: imagePath ?? "image.png",
      modelDepth: params.modelDepth,
      smoothing: params.smoothing,
      baseThickness: params.baseThickness,
    };

    try {
      report(0.3, "Generating depth map…");
      const result = await runConversionPipeline(payload, params, op.traceId);

      if (isCancelled?.()) {
        op.logger.warn("Conversion cancelled after pipeline");
        return null;
      }

      report(0.9, "Finalizing…");
      await new Promise((r) => setTimeout(r, 30));
      report(1.0, "Complete");

      op.success("Conversion completed", {
        width: result.width,
        height: result.height,
        triangleEstimate: (result.width - 1) * (result.height - 1) * 12,
      });
      return result;
    } catch (e) {
      op.fail(e, "Conversion pipeline error");
      if (e instanceof ConversionException) throw e;
      throw new ConversionException(
        `Conversion failed: ${e instanceof Error ? e.message : String(e)}`
      );
    }
  }
}

export { ConversionCache };
