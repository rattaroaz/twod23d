import * as THREE from "three";
import type { ConversionResult } from "../types/models";
import { createImageTexture } from "./imageTexture";
import { meshCenter, pixelToMeshBounds } from "./meshCoords";
import { generateTriangles } from "../services/meshExportService";
import { log } from "../logging";

function isSolid(heightMap: number[][], x: number, y: number): boolean {
  const row = heightMap[y];
  return row != null && x >= 0 && x < row.length && row[x] > 0;
}

function trianglesToGeometry(
  triangles: {
    v1: [number, number, number];
    v2: [number, number, number];
    v3: [number, number, number];
    normal: [number, number, number];
  }[],
  cx: number,
  cy: number,
  cz: number
): THREE.BufferGeometry {
  const positions = new Float32Array(triangles.length * 9);
  const normals = new Float32Array(triangles.length * 9);

  let offset = 0;
  for (const tri of triangles) {
    for (const v of [tri.v1, tri.v2, tri.v3]) {
      positions[offset] = v[0] - cx;
      positions[offset + 1] = v[1] - cy;
      positions[offset + 2] = v[2] - cz;
      normals[offset] = tri.normal[0];
      normals[offset + 1] = tri.normal[1];
      normals[offset + 2] = tri.normal[2];
      offset += 3;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

/** Top cap quads — same pixel bounds as extrusion, with UVs tied to pixel indices. */
function buildTopCapGeometry(
  result: ConversionResult,
  cx: number,
  cy: number,
  cz: number
): THREE.BufferGeometry {
  const { heightMap, width: w, height: h, params } = result;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vi = 0;

  const pushVert = (x: number, y: number, z: number, u: number, v: number) => {
    positions.push(x - cx, y - cy, z - cz);
    uvs.push(u, v);
    return vi++;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isSolid(heightMap, x, y)) continue;

      const zTop = heightMap[y][x];
      const { x0, x1, y0, y1 } = pixelToMeshBounds(
        x,
        y,
        w,
        h,
        params.modelWidth,
        params.modelHeight
      );

      const u0 = x / w;
      const u1 = (x + 1) / w;
      const v0 = (h - y - 1) / h;
      const v1 = (h - y) / h;

      const i0 = pushVert(x0, y0, zTop, u0, v0);
      const i1 = pushVert(x1, y0, zTop, u1, v0);
      const i2 = pushVert(x1, y1, zTop, u1, v1);
      const i3 = pushVert(x0, y1, zTop, u0, v1);

      indices.push(i0, i1, i2, i0, i2, i3);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export interface PreviewMeshBundle {
  bodyGeometry: THREE.BufferGeometry;
  topGeometry: THREE.BufferGeometry;
  topTexture: THREE.CanvasTexture;
  maxZ: number;
  center: { x: number; y: number; z: number };
}

export function buildPreviewMeshes(result: ConversionResult): PreviewMeshBundle {
  return log.preview.spanSync("buildPreviewMeshes", () => {
    const { params } = result;

    let maxZ = 0;
    for (const row of result.heightMap) {
      for (const v of row) if (v > maxZ) maxZ = v;
    }
    const center = meshCenter(params.modelWidth, params.modelHeight, maxZ);

    const sideTriangles = generateTriangles(result, 0, { includeTop: false });
    const bodyGeometry =
      sideTriangles.length > 0
        ? trianglesToGeometry(sideTriangles, center.x, center.y, center.z)
        : new THREE.BufferGeometry();

    const topTexture = createImageTexture(
      result.sourcePixels,
      result.width,
      result.height
    );
    topTexture.flipY = true;

    const topGeometry = buildTopCapGeometry(
      result,
      center.x,
      center.y,
      center.z
    );

    return {
      bodyGeometry,
      topGeometry,
      topTexture,
      maxZ,
      center,
    };
  }, {
    sourceW: result.width,
    sourceH: result.height,
  });
}

export function getPreviewBackgroundColors(): { top: string; bottom: string } {
  const isDark = document.documentElement.dataset.theme !== "light";
  return isDark
    ? { top: "#1A1A2E", bottom: "#16213E" }
    : { top: "#F0F2F5", bottom: "#DADFE6" };
}
