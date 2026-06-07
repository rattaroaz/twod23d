/** Match the image editor: transparent or near-white pixels are empty. */
export function isPixelEmpty(
  data: Uint8ClampedArray,
  x: number,
  y: number,
  width: number
): boolean {
  const i = (y * width + x) * 4;
  const a = data[i + 3];
  if (a < 128) return true;
  return data[i] >= 250 && data[i + 1] >= 250 && data[i + 2] >= 250;
}

export function pixelColor255(
  data: Uint8ClampedArray,
  x: number,
  y: number,
  width: number
): [number, number, number] {
  const i = (y * width + x) * 4;
  return [data[i], data[i + 1], data[i + 2]];
}
