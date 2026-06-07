import type {
  ConversionResult,
  MeshValidation,
  Triangle,
} from "../types/models";
import { log } from "../logging";
import { pixelToMeshBounds } from "../utils/meshCoords";

function normalize(v: [number, number, number]): [number, number, number] {
  const len = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  if (len < 1e-10) return [0, 0, 0];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function computeNormal(t: Omit<Triangle, "normal">): [number, number, number] {
  const ax = t.v2[0] - t.v1[0];
  const ay = t.v2[1] - t.v1[1];
  const az = t.v2[2] - t.v1[2];
  const bx = t.v3[0] - t.v1[0];
  const by = t.v3[1] - t.v1[1];
  const bz = t.v3[2] - t.v1[2];
  return normalize([ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]);
}

function isSolidPixel(
  heightMap: number[][],
  x: number,
  y: number,
  threshold: number
): boolean {
  const row = heightMap[y];
  return row != null && x >= 0 && x < row.length && row[x] > threshold;
}

/**
 * Build mesh from a per-pixel height map — one vertical column per solid pixel.
 * This preserves the 2D silhouette exactly (no erosion from 4-corner cell rules).
 */
export function generateTriangles(
  result: ConversionResult,
  previewThreshold = 0,
  options: { includeTop?: boolean } = {}
): Triangle[] {
  const includeTop = options.includeTop !== false;
  const { heightMap, width: w, height: h, params } = result;
  const { modelWidth, modelHeight } = params;

  const triangles: Triangle[] = [];
  const addTri = (
    v1: [number, number, number],
    v2: [number, number, number],
    v3: [number, number, number]
  ) => {
    const normal = computeNormal({ v1, v2, v3 });
    triangles.push({ v1, v2, v3, normal });
  };

  const addQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number]
  ) => {
    addTri(a, b, c);
    addTri(a, c, d);
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isSolidPixel(heightMap, x, y, previewThreshold)) continue;

      const zTop = heightMap[y][x];
      const { x0, x1, y0, y1 } = pixelToMeshBounds(
        x,
        y,
        w,
        h,
        modelWidth,
        modelHeight
      );

      const t00: [number, number, number] = [x0, y0, zTop];
      const t10: [number, number, number] = [x1, y0, zTop];
      const t11: [number, number, number] = [x1, y1, zTop];
      const t01: [number, number, number] = [x0, y1, zTop];

      const b00: [number, number, number] = [x0, y0, 0];
      const b10: [number, number, number] = [x1, y0, 0];
      const b11: [number, number, number] = [x1, y1, 0];
      const b01: [number, number, number] = [x0, y1, 0];

      if (includeTop) {
        addQuad(t00, t10, t11, t01);
      }
      addQuad(b00, b01, b11, b10);

      if (!isSolidPixel(heightMap, x - 1, y, previewThreshold)) {
        addQuad(t00, t01, b01, b00);
      }
      if (!isSolidPixel(heightMap, x + 1, y, previewThreshold)) {
        addQuad(t10, b10, b11, t11);
      }
      if (!isSolidPixel(heightMap, x, y - 1, previewThreshold)) {
        addQuad(t00, b00, b10, t10);
      }
      if (!isSolidPixel(heightMap, x, y + 1, previewThreshold)) {
        addQuad(t01, t11, b11, b01);
      }
    }
  }

  log.mesh.debug("Triangles generated", {
    count: triangles.length,
    grid: `${w}x${h}`,
    previewThreshold,
  });
  return triangles;
}

export function validate(result: ConversionResult): MeshValidation {
  log.mesh.debug("Validating mesh", {
    width: result.width,
    height: result.height,
  });
  const triangles = generateTriangles(result, 0);
  const warnings: string[] = [];

  if (triangles.length === 0) {
    warnings.push(
      "No geometry was generated — the image may be entirely empty."
    );
    return {
      isWatertight: false,
      triangleCount: 0,
      vertexCount: 0,
      minThickness: 0,
      maxHeight: 0,
      warnings,
    };
  }

  const vertexSet = new Set<string>();
  const edgeCount = new Map<string, number>();

  for (const tri of triangles) {
    for (const v of [tri.v1, tri.v2, tri.v3]) {
      vertexSet.add(`${v[0]},${v[1]},${v[2]}`);
    }
    const verts = [tri.v1, tri.v2, tri.v3];
    for (let i = 0; i < 3; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % 3];
      const key =
        a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) || (a[0] === b[0] && a[1] === b[1] && a[2] < b[2])
          ? `${a[0]},${a[1]},${a[2]}-${b[0]},${b[1]},${b[2]}`
          : `${b[0]},${b[1]},${b[2]}-${a[0]},${a[1]},${a[2]}`;
      edgeCount.set(key, (edgeCount.get(key) ?? 0) + 1);
    }
  }

  let boundaryEdges = 0;
  for (const count of edgeCount.values()) {
    if (count !== 1) boundaryEdges++;
  }

  const { heightMap } = result;
  let minZ = Infinity;
  let maxZ = 0;
  for (const row of heightMap) {
    for (const v of row) {
      if (v > 0 && v < minZ) minZ = v;
      if (v > maxZ) maxZ = v;
    }
  }
  if (minZ === Infinity) minZ = 0;

  const isWatertight = boundaryEdges === 0 && triangles.length > 0;
  if (!isWatertight) {
    warnings.push(
      `Mesh may not be fully watertight (${boundaryEdges} non-manifold edges).`
    );
  }
  if (minZ < 0.5 && minZ > 0) {
    warnings.push(
      `Minimum thickness (${minZ.toFixed(2)} mm) is very thin for 3D printing.`
    );
  }
  if (maxZ > 200) {
    warnings.push(
      `Maximum height (${maxZ.toFixed(1)} mm) is unusually large.`
    );
  }

  const validation = {
    isWatertight,
    triangleCount: triangles.length,
    vertexCount: vertexSet.size,
    minThickness: minZ,
    maxHeight: maxZ,
    warnings,
  };
  log.mesh.info("Mesh validation complete", validation);
  return validation;
}

export function generateStl(triangles: Triangle[]): Uint8Array {
  const header = new Uint8Array(80);
  const headerText = "Generated by 2D-to-3D Converter";
  for (let i = 0; i < headerText.length; i++) header[i] = headerText.charCodeAt(i);

  const body = new ArrayBuffer(4 + triangles.length * 50);
  const view = new DataView(body);
  view.setUint32(0, triangles.length, true);

  let offset = 4;
  for (const tri of triangles) {
    view.setFloat32(offset, tri.normal[0], true);
    view.setFloat32(offset + 4, tri.normal[1], true);
    view.setFloat32(offset + 8, tri.normal[2], true);
    offset += 12;
    for (const v of [tri.v1, tri.v2, tri.v3]) {
      view.setFloat32(offset, v[0], true);
      view.setFloat32(offset + 4, v[1], true);
      view.setFloat32(offset + 8, v[2], true);
      offset += 12;
    }
    view.setUint16(offset, 0, true);
    offset += 2;
  }

  const result = new Uint8Array(80 + body.byteLength);
  result.set(header, 0);
  result.set(new Uint8Array(body), 80);
  return result;
}

export function generateObj(
  triangles: Triangle[],
  result: ConversionResult
): string {
  const lines: string[] = [
    `# Generated by 2D-to-3D Converter`,
    `# Dimensions: ${result.params.modelWidth} x ${result.params.modelHeight} x ${result.params.modelDepth} mm`,
    `# Triangles: ${triangles.length}`,
  ];
  let vi = 1;
  for (const tri of triangles) {
    for (const v of [tri.v1, tri.v2, tri.v3]) {
      lines.push(`v ${v[0].toFixed(4)} ${v[1].toFixed(4)} ${v[2].toFixed(4)}`);
    }
    lines.push(`f ${vi} ${vi + 1} ${vi + 2}`);
    vi += 3;
  }
  return lines.join("\n");
}

export async function saveModel(result: ConversionResult): Promise<string | null> {
  const op = log.export.startOperation("saveModel", {
    format: result.params.outputFormat,
    dimensions: {
      w: result.params.modelWidth,
      h: result.params.modelHeight,
      d: result.params.modelDepth,
    },
  });

  try {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { writeFile } = await import("@tauri-apps/plugin-fs");

    const ext = result.params.outputFormat.toLowerCase();
    const path = await save({
      title: "Save 3D Model",
      defaultPath: `model.${ext}`,
      filters: [
        {
          name: result.params.outputFormat,
          extensions: [ext],
        },
      ],
    });

    if (!path) {
      op.logger.info("Save dialog cancelled");
      return null;
    }

    const triangles = generateTriangles(result, 0);
    let finalPath = path;
    if (!finalPath.toLowerCase().endsWith(`.${ext}`)) {
      finalPath = `${finalPath}.${ext}`;
    }

    if (result.params.outputFormat === "STL") {
      const stl = generateStl(triangles);
      await writeFile(finalPath, stl);
      op.success("STL model saved", {
        path: finalPath,
        byteLength: stl.length,
        triangles: triangles.length,
      });
    } else {
      const obj = generateObj(triangles, result);
      const bytes = new TextEncoder().encode(obj);
      await writeFile(finalPath, bytes);
      op.success("OBJ model saved", {
        path: finalPath,
        byteLength: bytes.length,
        triangles: triangles.length,
      });
    }

    return finalPath;
  } catch (e) {
    op.fail(e, "Failed to save model");
    throw e;
  }
}
