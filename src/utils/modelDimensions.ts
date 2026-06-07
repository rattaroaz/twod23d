/** Fit image pixel dimensions into mm, preserving aspect ratio. */
export function modelDimensionsFromPixelSize(
  widthPx: number,
  heightPx: number,
  referenceSideMm = 100
): { modelWidth: number; modelHeight: number } {
  if (widthPx <= 0 || heightPx <= 0) {
    return { modelWidth: referenceSideMm, modelHeight: referenceSideMm };
  }
  const scale = referenceSideMm / Math.max(widthPx, heightPx);
  return {
    modelWidth: Math.round(widthPx * scale * 100) / 100,
    modelHeight: Math.round(heightPx * scale * 100) / 100,
  };
}
