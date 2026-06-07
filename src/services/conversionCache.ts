import type { ConversionParams, ConversionResult } from "../types/models";
import { computeImageHash } from "../utils/imageHash";
import { log } from "../logging";

interface CacheKey {
  imageHash: number;
  modelDepth: number;
  smoothing: number;
  baseThickness: number;
  modelWidth: number;
  modelHeight: number;
}

function makeKey(
  imageBytes: Uint8Array,
  params: ConversionParams
): CacheKey {
  return {
    imageHash: computeImageHash(imageBytes),
    modelDepth: params.modelDepth,
    smoothing: params.smoothing,
    baseThickness: params.baseThickness,
    modelWidth: params.modelWidth,
    modelHeight: params.modelHeight,
  };
}

function keyToString(key: CacheKey): string {
  return JSON.stringify(key);
}

export class ConversionCache {
  private maxSize: number;
  private cache = new Map<string, ConversionResult>();

  constructor(maxSize = 5) {
    this.maxSize = maxSize;
    log.cache.debug("ConversionCache created", { maxSize });
  }

  get(imageBytes: Uint8Array, params: ConversionParams): ConversionResult | null {
    const key = keyToString(makeKey(imageBytes, params));
    const hit = this.cache.get(key);
    if (!hit) {
      log.cache.debug("Cache miss", { key: key.slice(0, 80) });
      return null;
    }
    this.cache.delete(key);
    this.cache.set(key, hit);
    log.cache.info("Cache hit", {
      key: key.slice(0, 80),
      size: this.cache.size,
    });
    return hit;
  }

  put(
    imageBytes: Uint8Array,
    params: ConversionParams,
    result: ConversionResult
  ): void {
    const key = keyToString(makeKey(imageBytes, params));
    if (this.cache.has(key)) this.cache.delete(key);
    while (this.cache.size >= this.maxSize) {
      const oldest = this.cache.keys().next().value;
      if (oldest) {
        this.cache.delete(oldest);
        log.cache.debug("Cache evicted oldest entry", { key: oldest.slice(0, 80) });
      }
    }
    this.cache.set(key, result);
    log.cache.info("Cache put", {
      key: key.slice(0, 80),
      size: this.cache.size,
      grid: `${result.width}x${result.height}`,
    });
  }

  clear(): void {
    const size = this.cache.size;
    this.cache.clear();
    log.cache.info("Cache cleared", { previousSize: size });
  }
}

export function serializeHeightMap(heightMap: number[][]): Uint8Array {
  const h = heightMap.length;
  const w = h > 0 ? heightMap[0].length : 0;
  const buf = new Float64Array(h * w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      buf[y * w + x] = heightMap[y][x];
    }
  }
  return new Uint8Array(buf.buffer);
}

export function deserializeHeightMap(
  blob: Uint8Array,
  width: number,
  height: number
): number[][] {
  const floats = new Float64Array(blob.buffer, blob.byteOffset, width * height);
  const heightMap: number[][] = [];
  for (let y = 0; y < height; y++) {
    const row: number[] = [];
    for (let x = 0; x < width; x++) {
      row.push(floats[y * width + x]);
    }
    heightMap.push(row);
  }
  return heightMap;
}
