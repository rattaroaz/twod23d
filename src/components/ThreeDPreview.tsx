import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { ConversionResult } from "../types/models";
import {
  buildPreviewMeshes,
  getPreviewBackgroundColors,
} from "../utils/previewMesh";
import { log } from "../logging";
import "./ThreeDPreview.css";

interface Props {
  result: ConversionResult;
}

interface PreviewScene {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  dispose: () => void;
  showTopView: () => void;
}

function safeAspect(width: number, height: number): number {
  const w = Math.max(width, 1);
  const h = Math.max(height, 1);
  return w / h;
}

function createGradientTexture(top: string, bottom: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, top);
  gradient.addColorStop(1, bottom);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 2, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createPreviewScene(
  container: HTMLDivElement,
  result: ConversionResult
): PreviewScene {
  const { top, bottom } = getPreviewBackgroundColors();
  const width = Math.max(container.clientWidth, 1);
  const height = Math.max(container.clientHeight, 1);

  const scene = new THREE.Scene();
  scene.background = createGradientTexture(top, bottom);

  const camera = new THREE.PerspectiveCamera(45, safeAspect(width, height), 0.1, 10000);
  camera.position.set(140, -110, 120);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const { bodyGeometry, topGeometry, topTexture } = buildPreviewMeshes(result);

  const bodyMaterial = new THREE.MeshLambertMaterial({
    color: 0x8a8a8a,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  if (bodyGeometry.attributes.position) {
    scene.add(new THREE.Mesh(bodyGeometry, bodyMaterial));
  }

  const topMaterial = new THREE.MeshBasicMaterial({
    map: topTexture,
    transparent: true,
    alphaTest: 0.05,
    toneMapped: false,
    side: THREE.FrontSide,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  if (topGeometry.attributes.position) {
    scene.add(new THREE.Mesh(topGeometry, topMaterial));
  }

  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const keyLight = new THREE.DirectionalLight(0xffffff, 0.65);
  keyLight.position.set(0.3, -0.5, 0.8);
  scene.add(keyLight);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  controls.screenSpacePanning = true;
  controls.minDistance = 20;
  controls.maxDistance = 800;
  controls.target.set(0, 0, 0);
  controls.mouseButtons = {
    LEFT: THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.PAN,
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Shift") {
      controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === "Shift") {
      controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    }
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  controls.update();

  const defaultCameraPosition = camera.position.clone();
  const defaultTarget = controls.target.clone();

  const showTopView = () => {
    const dist = Math.max(result.params.modelWidth, result.params.modelHeight) * 1.2;
    camera.position.set(0, 0, dist);
    controls.target.set(0, 0, 0);
    controls.update();
  };

  const onDoubleClick = () => {
    camera.position.copy(defaultCameraPosition);
    controls.target.copy(defaultTarget);
    controls.update();
  };
  renderer.domElement.addEventListener("dblclick", onDoubleClick);

  return {
    renderer,
    scene,
    camera,
    controls,
    dispose: () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      renderer.domElement.removeEventListener("dblclick", onDoubleClick);
      controls.dispose();
      bodyGeometry.dispose();
      bodyMaterial.dispose();
      topGeometry.dispose();
      topMaterial.dispose();
      topTexture.dispose();
      if (scene.background instanceof THREE.Texture) {
        scene.background.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    },
    showTopView,
  };
}

function deferResize(callback: () => void): void {
  requestAnimationFrame(callback);
}

function waitForLayout(container: HTMLDivElement): Promise<void> {
  if (container.clientWidth > 0 && container.clientHeight > 0) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      resolve();
    };

    const observer = new ResizeObserver(() => {
      deferResize(() => {
        if (container.clientWidth > 0 && container.clientHeight > 0) {
          finish();
        }
      });
    });
    observer.observe(container);
    requestAnimationFrame(() => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        finish();
      }
    });
  });
}

export function ThreeDPreview({ result }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<PreviewScene | null>(null);
  const frameRef = useRef<number>(0);
  const aliveRef = useRef(true);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    aliveRef.current = true;
    setPreviewError(null);

    const op = log.preview.startOperation("initPreviewScene", {
      width: result.width,
      height: result.height,
      modelWidth: result.params.modelWidth,
      modelHeight: result.params.modelHeight,
      modelDepth: result.params.modelDepth,
    });

    let disposed = false;

    const init = async () => {
      try {
        await waitForLayout(container);
        if (disposed || !aliveRef.current) return;

        sceneRef.current?.dispose();
        sceneRef.current = createPreviewScene(container, result);

        op.success("Preview scene ready", {
          containerW: container.clientWidth,
          containerH: container.clientHeight,
        });

        const renderLoop = () => {
          if (disposed || !aliveRef.current) return;
          const active = sceneRef.current;
          if (!active) return;
          try {
            active.controls.update();
            active.renderer.render(active.scene, active.camera);
          } catch (e) {
            log.preview.warn("Render frame skipped", { error: e });
          }
          frameRef.current = requestAnimationFrame(renderLoop);
        };
        frameRef.current = requestAnimationFrame(renderLoop);
      } catch (e) {
        if (disposed || !aliveRef.current) return;
        op.fail(e);
        const message = e instanceof Error ? e.message : String(e);
        log.preview.error("Preview init failed", e);
        setPreviewError(message);
      }
    };

    void init();

    const onResize = () => {
      const active = sceneRef.current;
      if (!active || !container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      active.camera.aspect = safeAspect(w, h);
      active.camera.updateProjectionMatrix();
      active.renderer.setSize(w, h, false);
    };

    const observer = new ResizeObserver(() => {
      deferResize(onResize);
    });
    observer.observe(container);

    return () => {
      disposed = true;
      aliveRef.current = false;
      cancelAnimationFrame(frameRef.current);
      observer.disconnect();
      const active = sceneRef.current;
      sceneRef.current = null;
      log.preview.debug("Disposing preview scene");
      active?.dispose();
    };
  }, [result]);

  return (
    <div className="three-d-preview" ref={containerRef}>
      {previewError ? (
        <div className="preview-error">
          <p>3D preview unavailable</p>
          <p className="preview-error-detail">{previewError}</p>
        </div>
      ) : null}
      <div className="preview-hints">
        <span>Drag: orbit · Shift+Drag: pan</span>
        <span>Scroll: zoom · Double-click: reset</span>
        <button
          type="button"
          className="preview-top-btn"
          onClick={() => sceneRef.current?.showTopView()}
        >
          Top view
        </button>
      </div>
    </div>
  );
}
