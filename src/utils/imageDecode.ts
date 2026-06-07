import { log } from "../logging";

export interface ImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export class ConversionException extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConversionException";
  }
}

function getExtension(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot >= 0 ? path.slice(dot + 1).toLowerCase() : "";
}

function detectFormat(bytes: Uint8Array, path?: string | null): string {
  if (bytes.length >= 4) {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return "png";
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return "jpeg";
    }
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
      return "bmp";
    }
    if (
      (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
    ) {
      return "tiff";
    }
  }
  return path ? getExtension(path) : "png";
}

function copyImageData(image: ImageData): ImageData {
  return {
    width: image.width,
    height: image.height,
    data: new Uint8ClampedArray(image.data),
  };
}

function createDomCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

async function decodeViaCanvas(bytes: Uint8Array): Promise<ImageData> {
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy]);
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = createDomCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ConversionException("Could not create canvas context.");
    ctx.drawImage(bitmap, 0, 0);
    const imgData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return copyImageData({
      width: bitmap.width,
      height: bitmap.height,
      data: imgData.data,
    });
  } finally {
    bitmap.close();
  }
}

function decodeBmp(bytes: Uint8Array): ImageData {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 54) throw new ConversionException("Invalid BMP file.");
  const dataOffset = view.getUint32(10, true);
  const width = view.getInt32(18, true);
  const height = Math.abs(view.getInt32(22, true));
  const bpp = view.getUint16(28, true);
  if (bpp !== 24 && bpp !== 32) {
    throw new ConversionException("Unsupported BMP bit depth.");
  }
  const rowSize = Math.floor((bpp * width + 31) / 32) * 4;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcY = height - 1 - y;
    for (let x = 0; x < width; x++) {
      const srcIdx = dataOffset + srcY * rowSize + x * (bpp / 8);
      const dstIdx = (y * width + x) * 4;
      data[dstIdx] = bytes[srcIdx + 2];
      data[dstIdx + 1] = bytes[srcIdx + 1];
      data[dstIdx + 2] = bytes[srcIdx];
      data[dstIdx + 3] = bpp === 32 ? bytes[srcIdx + 3] : 255;
    }
  }
  return { width, height, data };
}

function decodeTiff(bytes: Uint8Array): ImageData {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const le = bytes[0] === 0x49;
  const ifdOffset = view.getUint32(4, le);
  const numEntries = view.getUint16(ifdOffset, le);
  let width = 0;
  let height = 0;
  let stripOffset = 0;
  let stripByteCount = 0;
  let bitsPerSample = 8;
  let compression = 1;

  for (let i = 0; i < numEntries; i++) {
    const entry = ifdOffset + 2 + i * 12;
    const tag = view.getUint16(entry, le);
    const type = view.getUint16(entry + 2, le);
    const valOffset = entry + 8;
    const getVal = () =>
      type === 3 ? view.getUint16(valOffset, le) : view.getUint32(valOffset, le);

    if (tag === 256) width = getVal();
    else if (tag === 257) height = getVal();
    else if (tag === 258) bitsPerSample = getVal();
    else if (tag === 259) compression = getVal();
    else if (tag === 273) stripOffset = getVal();
    else if (tag === 279) stripByteCount = getVal();
  }

  if (compression !== 1 || bitsPerSample !== 8) {
    throw new ConversionException("Unsupported TIFF compression or bit depth.");
  }

  const data = new Uint8ClampedArray(width * height * 4);
  const samplesPerPixel = stripByteCount / (width * height);
  for (let i = 0; i < width * height; i++) {
    const srcIdx = stripOffset + i * samplesPerPixel;
    const dstIdx = i * 4;
    if (samplesPerPixel >= 3) {
      data[dstIdx] = bytes[srcIdx];
      data[dstIdx + 1] = bytes[srcIdx + 1];
      data[dstIdx + 2] = bytes[srcIdx + 2];
      data[dstIdx + 3] = 255;
    } else {
      const g = bytes[srcIdx];
      data[dstIdx] = g;
      data[dstIdx + 1] = g;
      data[dstIdx + 2] = g;
      data[dstIdx + 3] = 255;
    }
  }
  return { width, height, data };
}

export async function decodeImage(
  bytes: Uint8Array | number[],
  path?: string | null
): Promise<ImageData> {
  const normalized = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const format = detectFormat(normalized, path);
  return log.image.span("decodeImage", async () => {
    log.image.debug("Decoding", {
      format,
      path,
      byteLength: normalized.length,
    });
    try {
      let result: ImageData;
      if (format === "bmp") result = decodeBmp(normalized);
      else if (format === "tiff" || format === "tif") result = decodeTiff(normalized);
      else result = await decodeViaCanvas(normalized);
      log.image.debug("Decode success", {
        width: result.width,
        height: result.height,
        format,
      });
      return result;
    } catch (e) {
      if (e instanceof ConversionException) throw e;
      throw new ConversionException(
        `Failed to decode image: ${e instanceof Error ? e.message : String(e)}`
      );
    }
  }, { format, byteLength: normalized.length });
}

export function encodePng(image: ImageData): Uint8Array {
  return log.image.spanSync("encodePng", () => {
    const canvas = createDomCanvas(image.width, image.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ConversionException("Could not create canvas context.");
    const imgData = new ImageData(
      new Uint8ClampedArray(image.data),
      image.width,
      image.height
    );
    ctx.putImageData(imgData, 0, 0);
    const dataUrl = canvas.toDataURL("image/png");
    const base64 = dataUrl.split(",")[1];
    const binary = atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }, { width: image.width, height: image.height });
}

export function resizeImage(image: ImageData, newW: number, newH: number): ImageData {
  const srcCanvas = createDomCanvas(image.width, image.height);
  const srcCtx = srcCanvas.getContext("2d");
  if (!srcCtx) throw new ConversionException("Could not create canvas context.");
  srcCtx.putImageData(
    new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
    0,
    0
  );

  const canvas = createDomCanvas(newW, newH);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ConversionException("Could not create canvas context.");
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(srcCanvas, 0, 0, newW, newH);
  const result = ctx.getImageData(0, 0, newW, newH);
  return copyImageData({
    width: newW,
    height: newH,
    data: result.data,
  });
}

export function imageDataToImageBitmapSource(image: ImageData): HTMLCanvasElement {
  const canvas = createDomCanvas(image.width, image.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ConversionException("Could not create canvas context.");
  ctx.putImageData(
    new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
    0,
    0
  );
  return canvas;
}
