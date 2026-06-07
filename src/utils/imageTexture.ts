import * as THREE from "three";
import { isPixelEmpty } from "./pixelMask";

export function createImageTexture(
  pixels: Uint8ClampedArray,
  width: number,
  height: number
): THREE.CanvasTexture {
  const masked = new Uint8ClampedArray(pixels.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (isPixelEmpty(pixels, x, y, width)) {
        masked[i] = 0;
        masked[i + 1] = 0;
        masked[i + 2] = 0;
        masked[i + 3] = 0;
      } else {
        masked[i] = pixels[i];
        masked[i + 1] = pixels[i + 1];
        masked[i + 2] = pixels[i + 2];
        masked[i + 3] = pixels[i + 3];
      }
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create texture canvas.");
  ctx.putImageData(new ImageData(masked, width, height), 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.NearestFilter;
  return texture;
}
