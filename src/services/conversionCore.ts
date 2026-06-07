import { log } from "../logging";
import { isPixelEmpty } from "../utils/pixelMask";

export interface DecodedImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export function generateHeightMap(
  image: DecodedImage,
  baseThickness: number,
  modelDepth: number
): number[][] {
  const { width, height, data } = image;
  const extrusionHeight = baseThickness + modelDepth;
  const heightMap: number[][] = [];

  for (let y = 0; y < height; y++) {
    const row: number[] = [];
    for (let x = 0; x < width; x++) {
      row.push(
        isPixelEmpty(data, x, y, width) ? 0 : extrusionHeight
      );
    }
    heightMap.push(row);
  }
  return heightMap;
}

export function processPixels(
  image: DecodedImage,
  _smoothing: number,
  baseThickness: number,
  modelDepth: number
): number[][] {
  log.conversion.trace("processPixels start", {
    width: image.width,
    height: image.height,
    baseThickness,
    modelDepth,
  });
  return generateHeightMap(image, baseThickness, modelDepth);
}
