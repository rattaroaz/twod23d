/**
 * Map image pixel (x, y) to mesh mm coordinates.
 * Image origin is top-left; mesh Y is flipped so row 0 aligns with +Y (Three.js plane UV).
 */
export function pixelToMeshBounds(
  x: number,
  y: number,
  gridW: number,
  gridH: number,
  modelWidth: number,
  modelHeight: number
): { x0: number; x1: number; y0: number; y1: number } {
  const sx = modelWidth / Math.max(gridW, 1);
  const sy = modelHeight / Math.max(gridH, 1);
  const x0 = x * sx;
  const x1 = (x + 1) * sx;
  const y0 = (gridH - y - 1) * sy;
  const y1 = (gridH - y) * sy;
  return { x0, x1, y0, y1 };
}

export function meshCenter(modelWidth: number, modelHeight: number, maxZ: number) {
  return {
    x: modelWidth / 2,
    y: modelHeight / 2,
    z: maxZ / 2,
  };
}

export function toCentered(
  x: number,
  y: number,
  z: number,
  center: { x: number; y: number; z: number }
): [number, number, number] {
  return [x - center.x, y - center.y, z - center.z];
}
