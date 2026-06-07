import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import type { CrosshairState, EditTool, EditingResult } from "../types/models";
import {
  cloneImage,
  cropRect,
  externalDelete,
  floodClear,
  floodFillBlack,
  paintSegment,
  pasteStamp,
  sharpenImage,
} from "../utils/imageEditing";
import {
  decodeImage,
  encodePng,
  imageDataToImageBitmapSource,
  type ImageData,
} from "../utils/imageDecode";
import { log } from "../logging";
import "./ImageEditingScreen.css";

interface Props {
  imageBytes: Uint8Array;
  imagePath: string;
  initialCrosshair: CrosshairState | null;
  onDone: (result: EditingResult) => void;
  onCancel: () => void;
  onMessage: (text: string, type?: "info" | "error" | "success") => void;
}

type StampPhase = "selecting" | "placing";

interface ImageLayout {
  drawW: number;
  drawH: number;
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
}

const TOOLS: { id: EditTool; label: string; tooltip: string; key: string }[] = [
  { id: "erase", label: "Erase", tooltip: "Remove parts that are not part of the shape", key: "1" },
  { id: "add", label: "Add", tooltip: "Add to the shape by painting", key: "2" },
  { id: "fill", label: "Fill", tooltip: "Click inside a closed shape to fill it", key: "3" },
  { id: "clear", label: "Clear", tooltip: "Click inside a closed region to erase its contents", key: "4" },
  { id: "externalDelete", label: "Ext. Delete", tooltip: "Draw a closed line — everything outside is erased", key: "5" },
  { id: "stamp", label: "Copy", tooltip: "Select an area to copy and place elsewhere", key: "6" },
  { id: "dimensions", label: "Dimensions", tooltip: "Draw lines to define the width and length of the object", key: "7" },
];

function computeLayout(
  displayW: number,
  displayH: number,
  imageW: number,
  imageH: number
): ImageLayout {
  const imgAspect = imageW / imageH;
  const canvasAspect = displayW / displayH;
  let drawW: number;
  let drawH: number;
  let offsetX: number;
  let offsetY: number;

  if (imgAspect > canvasAspect) {
    drawW = displayW;
    drawH = displayW / imgAspect;
    offsetX = 0;
    offsetY = (displayH - drawH) / 2;
  } else {
    drawH = displayH;
    drawW = displayH * imgAspect;
    offsetX = (displayW - drawW) / 2;
    offsetY = 0;
  }

  return {
    drawW,
    drawH,
    offsetX,
    offsetY,
    scaleX: drawW / imageW,
    scaleY: drawH / imageH,
  };
}

export function ImageEditingScreen({
  imageBytes,
  imagePath,
  initialCrosshair,
  onDone,
  onCancel,
  onMessage,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState<ImageData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tool, setTool] = useState<EditTool>("erase");
  const [brushSize, setBrushSize] = useState(15);
  const [lineMode, setLineMode] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [undoStack, setUndoStack] = useState<Uint8Array[]>([]);
  const [redoStack, setRedoStack] = useState<Uint8Array[]>([]);

  const [isDrawing, setIsDrawing] = useState(false);
  const [strokePoints, setStrokePoints] = useState<{ x: number; y: number }[]>([]);
  const [lastPoint, setLastPoint] = useState<{ x: number; y: number } | null>(null);
  const [lineStart, setLineStart] = useState<{ x: number; y: number } | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

  const [stampPhase, setStampPhase] = useState<StampPhase>("selecting");
  const [stampImage, setStampImage] = useState<ImageData | null>(null);
  const [stampPos, setStampPos] = useState({ x: 0, y: 0 });
  const [stampRotation, setStampRotation] = useState(0);
  const [stampSelectStart, setStampSelectStart] = useState<{ x: number; y: number } | null>(null);

  const [crosshair, setCrosshair] = useState<CrosshairState | null>(initialCrosshair);

  const imageRef = useRef<ImageData | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getImageLayout = useCallback((): ImageLayout | null => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return computeLayout(rect.width, rect.height, image.width, image.height);
  }, [image]);

  const drawToCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imageRef.current;
    if (!canvas || !img) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    if (!sourceCanvasRef.current) {
      sourceCanvasRef.current = imageDataToImageBitmapSource(img);
    } else {
      const srcCtx = sourceCanvasRef.current.getContext("2d");
      if (srcCtx) {
        srcCtx.putImageData(
          new ImageData(new Uint8ClampedArray(img.data), img.width, img.height),
          0,
          0
        );
      }
    }

    const layout = computeLayout(rect.width, rect.height, img.width, img.height);
    ctx.drawImage(
      sourceCanvasRef.current,
      layout.offsetX,
      layout.offsetY,
      layout.drawW,
      layout.drawH
    );
  }, []);

  const refreshDisplay = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    drawToCanvas();
  }, [drawToCanvas]);

  const refreshDebounced = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(refreshDisplay, 16);
  }, [refreshDisplay]);

  useEffect(() => {
    log.editor.info("Editor opened", { imagePath, byteLength: imageBytes.length });
    let cancelled = false;
    (async () => {
      try {
        const decoded = await decodeImage(imageBytes, imagePath);
        if (cancelled) return;
        log.editor.debug("Editor image loaded", {
          width: decoded.width,
          height: decoded.height,
        });
        setImage(decoded);
        imageRef.current = cloneImage(decoded);
        sourceCanvasRef.current = imageDataToImageBitmapSource(decoded);
        setLoadError(null);
        requestAnimationFrame(refreshDisplay);
      } catch (e) {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : String(e);
        log.editor.error("Failed to load editor image", e, { imagePath });
        setLoadError(msg);
        onMessage(`Could not load image for editing: ${msg}`, "error");
      }
    })();
    return () => {
      cancelled = true;
      log.editor.debug("Editor closed / image load cancelled");
    };
  }, [imageBytes, imagePath, onMessage, refreshDisplay]);

  useEffect(() => {
    refreshDisplay();
    const onResize = () => refreshDisplay();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [image, zoom, pan, refreshDisplay]);

  const pushUndo = useCallback(() => {
    if (!imageRef.current) return;
    const snapshot = encodePng(imageRef.current);
    setUndoStack((prev) => [...prev.slice(-29), snapshot]);
    setRedoStack([]);
  }, []);

  const undo = useCallback(() => {
    if (undoStack.length === 0 || !imageRef.current) return;
    const current = encodePng(imageRef.current);
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, current]);
    decodeImage(prev, "undo.png").then((decoded) => {
      imageRef.current = decoded;
      setImage(decoded);
      refreshDisplay();
    });
  }, [undoStack, refreshDisplay]);

  const redo = useCallback(() => {
    if (redoStack.length === 0 || !imageRef.current) return;
    const current = encodePng(imageRef.current);
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, current]);
    decodeImage(next, "redo.png").then((decoded) => {
      imageRef.current = decoded;
      setImage(decoded);
      refreshDisplay();
    });
  }, [redoStack, refreshDisplay]);

  const screenToImage = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const canvas = canvasRef.current;
      const layout = getImageLayout();
      if (!canvas || !layout || !image) return null;

      const rect = canvas.getBoundingClientRect();
      const cx = clientX - rect.left;
      const cy = clientY - rect.top;
      const ix = Math.floor((cx - layout.offsetX) / layout.scaleX);
      const iy = Math.floor((cy - layout.offsetY) / layout.scaleY);

      if (ix < 0 || iy < 0 || ix >= image.width || iy >= image.height) return null;
      return { x: ix, y: iy };
    },
    [image, getImageLayout]
  );

  const imageToDisplay = useCallback(
    (ix: number, iy: number, layout: ImageLayout) => ({
      x: layout.offsetX + (ix + 0.5) * layout.scaleX,
      y: layout.offsetY + (iy + 0.5) * layout.scaleY,
    }),
    []
  );

  const handlePointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    if (e.button === 2 || (tool === "dimensions" && e.button === 0 && !crosshair)) {
      setIsPanning(true);
      panStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
      return;
    }
    if (e.button !== 0) return;

    const pt = screenToImage(e.clientX, e.clientY);
    if (!pt || !imageRef.current) return;

    if (tool === "stamp" && stampPhase === "selecting") {
      setStampSelectStart(pt);
      setIsDrawing(true);
      return;
    }

    if (tool === "stamp" && stampPhase === "placing") {
      setIsDrawing(true);
      setStampPos(pt);
      return;
    }

    if (tool === "dimensions") {
      if (!crosshair) {
        setCrosshair({
          center: pt,
          leftPx: 50,
          rightPx: 50,
          topPx: 50,
          bottomPx: 50,
          symmetricDimensions: true,
          widthMm: 100,
          lengthMm: 100,
        });
      }
      return;
    }

    if ((tool === "erase" || tool === "add") && lineMode) return;

    if (tool === "erase" || tool === "add") {
      pushUndo();
      setIsDrawing(true);
      setLastPoint(pt);
      paintSegment(imageRef.current, pt, pt, brushSize, tool === "add");
      refreshDebounced();
      if (lineMode) setLineStart(pt);
      return;
    }

    if (tool === "externalDelete") {
      setIsDrawing(true);
      setStrokePoints([pt]);
      return;
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const pt = screenToImage(e.clientX, e.clientY);
    setHoverPos(pt);

    if (isPanning) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      setPan({ x: panStartRef.current.panX + dx, y: panStartRef.current.panY + dy });
      return;
    }

    if (!isDrawing || !pt || !imageRef.current) return;

    if (tool === "stamp" && stampPhase === "selecting" && stampSelectStart) {
      setStrokePoints([stampSelectStart, pt]);
      return;
    }

    if (tool === "stamp" && stampPhase === "placing") {
      setStampPos(pt);
      return;
    }

    if (tool === "erase" || tool === "add") {
      if (lastPoint) {
        paintSegment(imageRef.current, lastPoint, pt, brushSize, tool === "add");
        setLastPoint(pt);
        refreshDebounced();
      }
      return;
    }

    if (tool === "externalDelete") {
      setStrokePoints((prev) => [...prev, pt]);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (isPanning) {
      setIsPanning(false);
      return;
    }

    const pt = screenToImage(e.clientX, e.clientY);
    if (!imageRef.current) return;

    if (tool === "stamp" && stampPhase === "selecting" && stampSelectStart && pt) {
      const x = Math.min(stampSelectStart.x, pt.x);
      const y = Math.min(stampSelectStart.y, pt.y);
      const w = Math.abs(pt.x - stampSelectStart.x);
      const h = Math.abs(pt.y - stampSelectStart.y);
      if (w >= 2 && h >= 2) {
        const cropped = cropRect(imageRef.current, x, y, w, h);
        setStampImage(cropped);
        setStampPhase("placing");
        setStampPos({ x: imageRef.current.width / 2, y: imageRef.current.height / 2 });
      }
      setStampSelectStart(null);
      setStrokePoints([]);
      setIsDrawing(false);
      return;
    }

    if (tool === "stamp" && stampPhase === "placing") {
      setIsDrawing(false);
      return;
    }

    if (tool === "fill" && pt) {
      pushUndo();
      const result = floodFillBlack(imageRef.current, pt.x, pt.y);
      if (!result.success && result.error) onMessage(result.error, "error");
      refreshDisplay();
      return;
    }

    if (tool === "clear" && pt) {
      pushUndo();
      floodClear(imageRef.current, pt.x, pt.y);
      refreshDisplay();
      return;
    }

    if (tool === "externalDelete" && strokePoints.length >= 3) {
      pushUndo();
      externalDelete(imageRef.current, strokePoints);
      refreshDisplay();
    }

    if (tool === "erase" || tool === "add") {
      if (lineMode && lineStart && pt) {
        paintSegment(imageRef.current, lineStart, pt, brushSize, tool === "add");
        refreshDisplay();
      }
      setLineStart(null);
      setLastPoint(null);
    }

    setStrokePoints([]);
    setIsDrawing(false);
    refreshDisplay();
  };

  const handleSharpen = () => {
    if (!imageRef.current) return;
    pushUndo();
    const { dustRemoved, gapsFilled } = sharpenImage(imageRef.current);
    refreshDisplay();
    if (dustRemoved > 0 || gapsFilled > 0) {
      onMessage(
        `Sharpened image — removed ${dustRemoved} dust region(s) and filled ${gapsFilled} small gap(s).`,
        "success"
      );
    } else {
      onMessage("Sharpened image.", "success");
    }
  };

  const handlePasteStamp = () => {
    if (!imageRef.current || !stampImage) return;
    pushUndo();
    pasteStamp(imageRef.current, stampImage, stampPos.x, stampPos.y, stampRotation);
    refreshDisplay();
  };

  const handleDone = () => {
    if (!imageRef.current) return;
    const png = encodePng(imageRef.current);
    log.editor.info("Editor done — exporting PNG", {
      width: imageRef.current.width,
      height: imageRef.current.height,
      pngBytes: png.length,
      undoDepth: undoStack.length,
    });
    let widthMm: number | null = null;
    let lengthMm: number | null = null;

    if (crosshair && crosshair.leftPx + crosshair.rightPx > 0) {
      const cw = crosshair.leftPx + crosshair.rightPx;
      const ch = crosshair.topPx + crosshair.bottomPx;
      widthMm = crosshair.widthMm * (imageRef.current.width / cw);
      lengthMm = crosshair.lengthMm * (imageRef.current.height / ch);
    }

    onDone({
      imageBytes: png,
      widthMm,
      lengthMm,
      crosshair,
    });
  };

  const handleSaveAs = async () => {
    if (!imageRef.current) return;
    const op = log.editor.startOperation("saveEditedImage");
    const path = await save({
      title: "Save edited image",
      defaultPath: "edited_image.png",
      filters: [{ name: "PNG", extensions: ["png"] }],
    });
    if (path) {
      await writeFile(path, encodePng(imageRef.current));
      op.success("Edited image saved", { path });
      onMessage(`Image saved to ${path}`, "success");
    } else {
      op.logger.info("Save-as dialog cancelled");
    }
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey && e.key === "y") || (e.ctrlKey && e.shiftKey && e.key === "z")) {
        e.preventDefault();
        redo();
      } else if (e.ctrlKey && e.key === "s") {
        e.preventDefault();
        handleSaveAs();
      } else if (e.key === "Enter") {
        e.preventDefault();
        handleDone();
      } else if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      } else if (e.key === "8") {
        handleSharpen();
      } else if (e.key === "[") {
        setBrushSize((b) => Math.max(5, b - 3));
      } else if (e.key === "]") {
        setBrushSize((b) => Math.min(60, b + 3));
      } else if (e.key >= "1" && e.key <= "7") {
        const t = TOOLS[parseInt(e.key) - 1];
        if (t) {
          setTool(t.id);
          if (t.id !== "stamp") {
            setStampPhase("selecting");
            setStampImage(null);
          }
        }
      } else if (e.ctrlKey && e.key === "0") {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else if (e.ctrlKey && (e.key === "=" || e.key === "+")) {
        setZoom((z) => Math.min(10, z + 0.25));
      } else if (e.ctrlKey && e.key === "-") {
        setZoom((z) => Math.max(1, z - 0.25));
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  const showBrushSlider = !["externalDelete", "fill", "clear", "stamp", "dimensions"].includes(tool);
  const layout = getImageLayout();
  const brushDisplay =
    hoverPos && layout && showBrushSlider
      ? {
          ...imageToDisplay(hoverPos.x, hoverPos.y, layout),
          size: brushSize * layout.scaleX,
        }
      : null;

  return (
    <div className="editor-overlay">
      <header className="editor-header">
        <h1>Edit Image</h1>
        <div className="editor-actions">
          <button type="button" className="btn btn-outlined" onClick={undo} disabled={undoStack.length === 0}>
            Undo
          </button>
          <button type="button" className="btn btn-outlined" onClick={redo} disabled={redoStack.length === 0}>
            Redo
          </button>
          <button type="button" className="btn btn-outlined" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-outlined" onClick={handleSaveAs}>
            Save As
          </button>
          <button type="button" className="btn btn-primary" onClick={handleDone} disabled={!image}>
            Done
          </button>
        </div>
      </header>

      <div className="editor-toolbar">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tool-btn ${tool === t.id ? "active" : ""}`}
            title={t.tooltip}
            onClick={() => {
              setTool(t.id);
              if (t.id !== "stamp") {
                setStampPhase("selecting");
                setStampImage(null);
              }
            }}
          >
            {t.label}
          </button>
        ))}
        <button type="button" className="tool-btn" title="Sharpen lines and remove small dust specks" onClick={handleSharpen}>
          Sharpen
        </button>
        {(tool === "erase" || tool === "add") && (
          <button
            type="button"
            className={`tool-btn ${lineMode ? "active" : ""}`}
            title={lineMode ? "Continuous line mode — click to draw connected line segments" : "Freehand mode — draw freely with the brush"}
            onClick={() => setLineMode(!lineMode)}
          >
            {lineMode ? "Line" : "Freehand"}
          </button>
        )}
        {showBrushSlider && (
          <div className="brush-slider">
            <label>Brush: {brushSize}px</label>
            <input
              type="range"
              min={5}
              max={60}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
            />
          </div>
        )}
        <div className="zoom-controls">
          <button type="button" title="Zoom out" onClick={() => setZoom((z) => Math.max(1, z - 0.25))}>−</button>
          <span>{Math.round(zoom * 100)}%</span>
          <button type="button" title="Zoom in" onClick={() => setZoom((z) => Math.min(10, z + 0.25))}>+</button>
          <button type="button" title="Reset zoom" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>Reset</button>
        </div>
      </div>

      {tool === "stamp" && stampPhase === "selecting" && (
        <p className="editor-hint">Drag to select an area to copy</p>
      )}
      {tool === "stamp" && stampPhase === "placing" && (
        <div className="stamp-controls">
          <label>
            Rotation: {stampRotation}°
            <input type="range" min={-180} max={180} value={stampRotation} onChange={(e) => setStampRotation(Number(e.target.value))} />
          </label>
          <button type="button" className="btn btn-outlined" onClick={handlePasteStamp}>Paste</button>
          <button type="button" className="btn btn-outlined" onClick={() => { setStampPhase("selecting"); setStampImage(null); }}>Reselect</button>
          <button type="button" className="btn btn-outlined" onClick={() => { setTool("erase"); setStampPhase("selecting"); setStampImage(null); }}>Done</button>
        </div>
      )}
      {tool === "dimensions" && !crosshair && (
        <p className="editor-hint">Tap to place crosshair</p>
      )}
      {tool === "dimensions" && crosshair && (
        <div className="dimension-controls">
          <span>W: {crosshair.leftPx + crosshair.rightPx} px, L: {crosshair.topPx + crosshair.bottomPx} px</span>
          <label>
            Width (mm)
            <input type="number" value={crosshair.widthMm} onChange={(e) => setCrosshair({ ...crosshair, widthMm: Number(e.target.value) })} />
          </label>
          <label>
            Length (mm)
            <input type="number" value={crosshair.lengthMm} onChange={(e) => setCrosshair({ ...crosshair, lengthMm: Number(e.target.value) })} />
          </label>
          <button type="button" className="btn btn-outlined" onClick={() => setCrosshair(null)}>Clear</button>
        </div>
      )}

      <div
        className={`editor-canvas-container ${showBrushSlider ? "brush-active" : ""}`}
        ref={containerRef}
      >
        {loadError && (
          <div className="editor-load-error">Failed to load image: {loadError}</div>
        )}
        <div
          className="editor-canvas-transform"
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
        >
          <canvas
            ref={canvasRef}
            className="editor-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            onContextMenu={(e) => e.preventDefault()}
          />
          {brushDisplay && (
            <div
              className="brush-cursor"
              style={{
                left: brushDisplay.x,
                top: brushDisplay.y,
                width: brushDisplay.size,
                height: brushDisplay.size,
                borderColor: tool === "add" ? "#000" : "#fff",
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
