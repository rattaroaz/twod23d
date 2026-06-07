import type { ImageData } from "../utils/imageDecode";

export function cloneImage(image: ImageData): ImageData {
  return {
    width: image.width,
    height: image.height,
    data: new Uint8ClampedArray(image.data),
  };
}

export function setPixel(
  image: ImageData,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a = 255
): void {
  if (x < 0 || y < 0 || x >= image.width || y >= image.height) return;
  const i = (y * image.width + x) * 4;
  image.data[i] = r;
  image.data[i + 1] = g;
  image.data[i + 2] = b;
  image.data[i + 3] = a;
}

export function getPixel(
  image: ImageData,
  x: number,
  y: number
): [number, number, number, number] {
  const i = (y * image.width + x) * 4;
  return [image.data[i], image.data[i + 1], image.data[i + 2], image.data[i + 3]];
}

export function paintSegment(
  image: ImageData,
  from: { x: number; y: number },
  to: { x: number; y: number },
  brushSize: number,
  add: boolean
): void {
  const color = add ? [0, 0, 0] : [255, 255, 255];
  const radius = brushSize / 2;
  const radiusSq = radius * radius;
  const ri = Math.ceil(radius);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const steps = Math.max(1, Math.min(10000, Math.ceil(Math.abs(dx) + Math.abs(dy))));

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const fCx = from.x + dx * t;
    const fCy = from.y + dy * t;
    const cx = Math.round(fCx);
    const cy = Math.round(fCy);
    for (let py = cy - ri; py <= cy + ri; py++) {
      for (let px = cx - ri; px <= cx + ri; px++) {
        const distSq = (px + 0.5 - fCx) ** 2 + (py + 0.5 - fCy) ** 2;
        if (distSq <= radiusSq) {
          setPixel(image, px, py, color[0], color[1], color[2]);
        }
      }
    }
  }
}

export function floodFillBlack(
  image: ImageData,
  seedX: number,
  seedY: number,
  tolerance = 40
): { success: boolean; error?: string } {
  const [sr, sg, sb] = getPixel(image, seedX, seedY);
  if (sr === 0 && sg === 0 && sb === 0) {
    return { success: false };
  }

  const matches = (x: number, y: number) => {
    const [r, g, b] = getPixel(image, x, y);
    return (
      Math.abs(r - sr) <= tolerance &&
      Math.abs(g - sg) <= tolerance &&
      Math.abs(b - sb) <= tolerance
    );
  };

  const visited = new Set<string>();
  const region: { x: number; y: number }[] = [];
  const queue: { x: number; y: number }[] = [{ x: seedX, y: seedY }];
  let touchesBorder = false;

  while (queue.length > 0) {
    const { x, y } = queue.shift()!;
    const key = `${x},${y}`;
    if (visited.has(key)) continue;
    visited.add(key);
    if (!matches(x, y)) continue;

    region.push({ x, y });
    if (x === 0 || y === 0 || x === image.width - 1 || y === image.height - 1) {
      touchesBorder = true;
    }

    if (x > 0) queue.push({ x: x - 1, y });
    if (x < image.width - 1) queue.push({ x: x + 1, y });
    if (y > 0) queue.push({ x, y: y - 1 });
    if (y < image.height - 1) queue.push({ x, y: y + 1 });
  }

  if (touchesBorder) {
    return {
      success: false,
      error: "Fill only works inside an area enclosed by black lines.",
    };
  }

  for (const { x, y } of region) {
    setPixel(image, x, y, 0, 0, 0);
  }
  return { success: true };
}

export function floodClear(
  image: ImageData,
  seedX: number,
  seedY: number,
  tolerance = 40
): boolean {
  const [sr, sg, sb] = getPixel(image, seedX, seedY);
  if (sr >= 250 && sg >= 250 && sb >= 250) return false;

  const matches = (x: number, y: number) => {
    const [r, g, b] = getPixel(image, x, y);
    return (
      Math.abs(r - sr) <= tolerance &&
      Math.abs(g - sg) <= tolerance &&
      Math.abs(b - sb) <= tolerance
    );
  };

  const stack: { x: number; y: number }[] = [{ x: seedX, y: seedY }];
  const visited = new Set<string>();

  while (stack.length > 0) {
    const { x, y } = stack.pop()!;
    const key = `${x},${y}`;
    if (visited.has(key)) continue;
    visited.add(key);
    if (!matches(x, y)) continue;
    setPixel(image, x, y, 255, 255, 255);

    if (x > 0) stack.push({ x: x - 1, y });
    if (x < image.width - 1) stack.push({ x: x + 1, y });
    if (y > 0) stack.push({ x, y: y - 1 });
    if (y < image.height - 1) stack.push({ x, y: y + 1 });
  }
  return true;
}

export function isPointInPolygon(
  px: number,
  py: number,
  polygon: { x: number; y: number }[]
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    if (
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

export function externalDelete(
  image: ImageData,
  polygon: { x: number; y: number }[]
): void {
  if (polygon.length < 3) return;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (!isPointInPolygon(x, y, polygon)) {
        setPixel(image, x, y, 255, 255, 255);
      }
    }
  }
}

export function cropRect(
  image: ImageData,
  x: number,
  y: number,
  w: number,
  h: number
): ImageData {
  const x0 = Math.max(0, Math.min(image.width - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(image.height - 1, Math.floor(y)));
  const x1 = Math.max(x0 + 1, Math.min(image.width, Math.floor(x + w)));
  const y1 = Math.max(y0 + 1, Math.min(image.height, Math.floor(y + h)));
  const cw = x1 - x0;
  const ch = y1 - y0;
  const data = new Uint8ClampedArray(cw * ch * 4);
  for (let py = 0; py < ch; py++) {
    for (let px = 0; px < cw; px++) {
      const si = ((y0 + py) * image.width + (x0 + px)) * 4;
      const di = (py * cw + px) * 4;
      data[di] = image.data[si];
      data[di + 1] = image.data[si + 1];
      data[di + 2] = image.data[si + 2];
      data[di + 3] = image.data[si + 3];
    }
  }
  return { width: cw, height: ch, data };
}

export function pasteStamp(
  image: ImageData,
  stamp: ImageData,
  cx: number,
  cy: number,
  rotationDeg: number
): void {
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const halfW = stamp.width / 2;
  const halfH = stamp.height / 2;

  for (let sy = 0; sy < stamp.height; sy++) {
    for (let sx = 0; sx < stamp.width; sx++) {
      const rx = sx - halfW;
      const ry = sy - halfH;
      const dx = Math.round(cos * rx - sin * ry + cx);
      const dy = Math.round(sin * rx + cos * ry + cy);
      if (dx >= 0 && dy >= 0 && dx < image.width && dy < image.height) {
        const si = (sy * stamp.width + sx) * 4;
        setPixel(
          image,
          dx,
          dy,
          stamp.data[si],
          stamp.data[si + 1],
          stamp.data[si + 2],
          stamp.data[si + 3]
        );
      }
    }
  }
}

export function sharpenImage(image: ImageData): {
  dustRemoved: number;
  gapsFilled: number;
} {
  const { width, height, data } = image;
  const gray = new Float64Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    gray[i] = (data[idx] * 299 + data[idx + 1] * 587 + data[idx + 2] * 114) / 1000;
  }

  const sharpened = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const n = y > 0 ? gray[i - width] : gray[i];
      const s = y < height - 1 ? gray[i + width] : gray[i];
      const e = x < width - 1 ? gray[i + 1] : gray[i];
      const w = x > 0 ? gray[i - 1] : gray[i];
      sharpened[i] = Math.max(0, Math.min(255, 5 * gray[i] - n - s - e - w));
    }
  }

  const hist = new Array(256).fill(0);
  for (let i = 0; i < sharpened.length; i++) {
    hist[Math.round(sharpened[i])]++;
  }

  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let wF = 0;
  let maxVar = 0;
  let threshold = 128;
  const total = sharpened.length;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const varBetween = wB * wF * (mB - mF) ** 2;
    if (varBetween > maxVar) {
      maxVar = varBetween;
      threshold = t;
    }
  }

  const mask = new Array<boolean>(width * height);
  for (let i = 0; i < sharpened.length; i++) {
    mask[i] = sharpened[i] <= threshold;
  }

  const dustLimit = Math.max(4, Math.round((width * height) / 20000));
  const holeLimit = dustLimit;
  const visited = new Array<boolean>(width * height).fill(false);
  let dustRemoved = 0;
  let gapsFilled = 0;

  const floodRegion = (startX: number, startY: number, target: boolean) => {
    const region: number[] = [];
    const stack = [startY * width + startX];
    while (stack.length > 0) {
      const idx = stack.pop()!;
      if (visited[idx] || mask[idx] !== target) continue;
      visited[idx] = true;
      region.push(idx);
      const x = idx % width;
      const y = Math.floor(idx / width);
      if (x > 0) stack.push(idx - 1);
      if (x < width - 1) stack.push(idx + 1);
      if (y > 0) stack.push(idx - width);
      if (y < height - 1) stack.push(idx + width);
    }
    return region;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (visited[idx] || !mask[idx]) continue;
      const region = floodRegion(x, y, true);
      if (region.length <= dustLimit) {
        for (const ri of region) mask[ri] = false;
        dustRemoved++;
      }
    }
  }

  visited.fill(false);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (visited[idx] || mask[idx]) continue;
      const region = floodRegion(x, y, false);
      let touchesBorder = false;
      for (const ri of region) {
        const rx = ri % width;
        const ry = Math.floor(ri / width);
        if (rx === 0 || ry === 0 || rx === width - 1 || ry === height - 1) {
          touchesBorder = true;
          break;
        }
      }
      if (!touchesBorder && region.length <= holeLimit) {
        for (const ri of region) mask[ri] = true;
        gapsFilled++;
      }
    }
  }

  for (let i = 0; i < mask.length; i++) {
    const idx = i * 4;
    const v = mask[i] ? 0 : 255;
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
  }

  return { dustRemoved, gapsFilled };
}
