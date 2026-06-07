import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AppState,
  ConversionParams,
  ConversionResult,
  CrosshairState,
  EditingResult,
} from "../types/models";
import { DEFAULT_PARAMS } from "../types/models";
import { ConversionService, ConversionCache } from "../services/conversionService";
import { validate, saveModel } from "../services/meshExportService";
import { ConversionException, decodeImage } from "../utils/imageDecode";
import { modelDimensionsFromPixelSize } from "../utils/modelDimensions";
import {
  initDatabase,
  loadConversionSettings,
  saveConversionSettings,
} from "../db/database";
import { ImageUploadSection, openImageFile } from "../components/ImageUploadSection";
import { SettingsPanel } from "../components/SettingsPanel";
import { ConversionControls } from "../components/ConversionControls";
import { OutputSection } from "../components/OutputSection";
import { ImageEditingScreen } from "./ImageEditingScreen";
import { log } from "../logging";
import "./HomeScreen.css";

interface Props {
  onMessage: (text: string, type?: "info" | "error" | "success") => void;
}

const cache = new ConversionCache(5);

export function HomeScreen({ onMessage }: Props) {
  const [appState, setAppState] = useState<AppState>("idle");
  const [selectedImagePath, setSelectedImagePath] = useState<string | null>(null);
  const [selectedImageBytes, setSelectedImageBytes] = useState<Uint8Array | null>(null);
  const [editedImageBytes, setEditedImageBytes] = useState<Uint8Array | null>(null);
  const [conversionProgress, setConversionProgress] = useState(0);
  const [conversionStage, setConversionStage] = useState("");
  const [outputModelPath, setOutputModelPath] = useState<string | null>(null);
  const [conversionResult, setConversionResult] = useState<ConversionResult | null>(null);
  const [params, setParams] = useState<ConversionParams>(DEFAULT_PARAMS);
  const [showSettings, setShowSettings] = useState(false);
  const [showEditor, setShowEditor] = useState(false);
  const [crosshair, setCrosshair] = useState<CrosshairState | null>(null);
  const cancelledRef = useRef(false);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);

  useEffect(() => {
    log.ui.info("HomeScreen mounted");
    initDatabase()
      .then(async () => {
        const saved = await loadConversionSettings();
        if (saved) {
          log.db.info("Loaded saved conversion settings", { params: saved });
          setParams(saved);
        }
      })
      .catch((e) => {
        log.db.warn("Database init failed", { error: e });
      });
    return () => log.ui.debug("HomeScreen unmounted");
  }, []);

  useEffect(() => {
    saveConversionSettings(params).catch((e) => {
      log.db.warn("Failed to save settings", { error: e });
    });
  }, [params]);

  useEffect(() => {
    log.ui.debug("App state changed", { appState });
  }, [appState]);

  useEffect(() => {
    const handler = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);

  const previewBytes = editedImageBytes ?? selectedImageBytes;

  const openEditor = useCallback(() => {
    if (!selectedImageBytes) return;
    setShowEditor(true);
  }, [selectedImageBytes]);

  const handleImageSelect = useCallback(
    async (path: string, bytes: Uint8Array) => {
      log.ui.info("Image selected for workflow", {
        path,
        byteLength: bytes.length,
      });
      setSelectedImagePath(path);
      setSelectedImageBytes(bytes);
      setEditedImageBytes(null);
      setConversionResult(null);
      setConversionProgress(0);
      setConversionStage("");
      setOutputModelPath(null);
      setCrosshair(null);

      try {
        const decoded = await decodeImage(bytes, path);
        const dims = modelDimensionsFromPixelSize(decoded.width, decoded.height);
        setParams((p) => ({ ...p, ...dims }));
        log.ui.debug("Model dimensions set from image aspect ratio", dims);
      } catch {
        setParams((p) => ({ ...p, modelWidth: 100, modelHeight: 100 }));
      }

      setAppState("imageSelected");
      setShowEditor(true);
    },
    []
  );

  const handleEditorDone = (result: EditingResult) => {
    log.editor.info("Editor done", {
      byteLength: result.imageBytes.length,
      widthMm: result.widthMm,
      lengthMm: result.lengthMm,
      hasCrosshair: !!result.crosshair,
    });
    setShowEditor(false);
    setEditedImageBytes(result.imageBytes);
    if (result.widthMm != null) {
      setParams((p) => ({ ...p, modelWidth: result.widthMm! }));
    }
    if (result.lengthMm != null) {
      setParams((p) => ({ ...p, modelHeight: result.lengthMm! }));
    }
    if (result.widthMm == null || result.lengthMm == null) {
      decodeImage(result.imageBytes, "edited.png")
        .then((decoded) => {
          const dims = modelDimensionsFromPixelSize(decoded.width, decoded.height);
          setParams((p) => ({
            ...p,
            ...(result.widthMm == null ? { modelWidth: dims.modelWidth } : {}),
            ...(result.lengthMm == null ? { modelHeight: dims.modelHeight } : {}),
          }));
        })
        .catch(() => undefined);
    }
    if (result.crosshair) setCrosshair(result.crosshair);
    setAppState("imageSelected");
  };

  const handleEditorCancel = () => {
    log.editor.info("Editor cancelled");
    setShowEditor(false);
  };

  const handleRemoveImage = () => {
    log.ui.info("Image removed from workflow");
    setSelectedImagePath(null);
    setSelectedImageBytes(null);
    setEditedImageBytes(null);
    setConversionResult(null);
    setOutputModelPath(null);
    setCrosshair(null);
    setAppState("idle");
  };

  const handleConvert = async () => {
    if (!selectedImagePath) return;

    const op = log.conversion.startOperation("convertFromHome", {
      path: selectedImagePath,
      hasEditedBytes: !!editedImageBytes,
    });

    setAppState("converting");
    setConversionProgress(0);
    setConversionStage("Initializing…");
    cancelledRef.current = false;
    setConversionResult(null);

    const imageBytes = editedImageBytes ?? selectedImageBytes;
    if (!imageBytes) {
      op.fail(new Error("No image data"));
      setAppState("imageSelected");
      onMessage("No image data available for conversion.", "error");
      return;
    }

    const cached = cache.get(imageBytes, params);
    if (cached) {
      log.ui.info("Using cached conversion result");
      op.success("Conversion served from cache");
      setConversionResult(cached);
      setOutputModelPath(`output_model.${params.outputFormat.toLowerCase()}`);
      setAppState("completed");
      return;
    }

    try {
      const result = await ConversionService.convert({
        imagePath: editedImageBytes ? "edited.png" : selectedImagePath,
        imageBytes,
        params,
        onProgress: (p, stage) => {
          setConversionProgress(p);
          setConversionStage(stage);
        },
        isCancelled: () => cancelledRef.current,
      });

      if (cancelledRef.current || !result) {
        op.logger.info("Conversion aborted");
        setAppState("imageSelected");
        setConversionProgress(0);
        setConversionStage("");
        return;
      }

      cache.put(imageBytes, params, result);
      setConversionResult(result);
      setOutputModelPath(`output_model.${params.outputFormat.toLowerCase()}`);
      setAppState("completed");
      op.success("Conversion completed", {
        width: result.width,
        height: result.height,
        format: params.outputFormat,
      });

      const validation = validate(result);
      if (validation.triangleCount === 0) {
        onMessage(
          "Conversion finished but no 3D geometry was generated. The image may be entirely white or empty — try adding darker content in the editor.",
          "error"
        );
      } else if (validation.warnings.length > 0) {
        log.conversion.warn("Conversion validation warnings", {
          warnings: validation.warnings,
        });
      }
    } catch (e) {
      setAppState("error");
      if (e instanceof ConversionException) {
        onMessage(`Conversion failed: ${e.message}`, "error");
      } else {
        onMessage(`Unexpected error: ${e instanceof Error ? e.message : String(e)}`, "error");
      }
    }
  };

  const handleCancelConversion = () => {
    log.conversion.warn("Conversion cancelled by user");
    cancelledRef.current = true;
    setAppState(selectedImagePath ? "imageSelected" : "idle");
    setConversionProgress(0);
    setConversionStage("");
  };

  const handleSaveModel = async () => {
    if (!conversionResult) return;

    const op = log.export.startOperation("saveModelFromHome");
    const validation = validate(conversionResult);
    if (validation.warnings.length > 0) {
      log.export.warn("Model validation warnings before save", {
        warnings: validation.warnings,
        triangleCount: validation.triangleCount,
        vertexCount: validation.vertexCount,
      });
      const proceed = window.confirm(
        `Validation Warnings:\n\n${validation.warnings.join("\n")}\n\nTriangles: ${validation.triangleCount}\nVertices: ${validation.vertexCount}\n\nSave anyway?`
      );
      if (!proceed) return;
    }

    try {
      const path = await saveModel(conversionResult);
      if (path) {
        op.success("Model saved", { path });
        onMessage(`Model saved to ${path}`, "success");
      } else {
        op.logger.info("Save dialog cancelled");
      }
    } catch (e) {
      op.fail(e);
      onMessage(`Failed to save model: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  };

  useEffect(() => {
    const handler = async (e: KeyboardEvent) => {
      if (showEditor) return;

      if (e.ctrlKey && e.key === "o") {
        e.preventDefault();
        const file = await openImageFile();
        if (file) handleImageSelect(file.path, file.bytes);
      } else if (e.ctrlKey && e.key === "e" && selectedImagePath) {
        e.preventDefault();
        openEditor();
      } else if (e.ctrlKey && e.key === "Enter" && selectedImagePath && appState !== "converting") {
        e.preventDefault();
        handleConvert();
      } else if (e.ctrlKey && e.key === "s" && appState === "completed") {
        e.preventDefault();
        handleSaveModel();
      } else if (e.key === "Escape" && appState === "converting") {
        e.preventDefault();
        handleCancelConversion();
      } else if (e.ctrlKey && e.key === ",") {
        e.preventDefault();
        setShowSettings((s) => !s);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [showEditor, selectedImagePath, appState, openEditor, handleImageSelect]);

  const isWide = windowWidth > 900;
  const padding = windowWidth < 600 ? 16 : 24;

  return (
    <div className="home-screen" style={{ padding }}>
      <header className="app-bar">
        <h1 className="app-title">2D → 3D Converter</h1>
        <button
          type="button"
          className={`settings-toggle ${showSettings ? "active" : ""}`}
          title="Conversion Settings (Ctrl+,)"
          onClick={() => setShowSettings((s) => !s)}
        >
          ⚙
        </button>
      </header>

      <div className={`home-layout ${isWide ? "wide" : "narrow"}`}>
        <div className="left-column">
          <ImageUploadSection
            selectedPath={selectedImagePath}
            previewBytes={previewBytes}
            onSelect={handleImageSelect}
            onRemove={handleRemoveImage}
            onError={(msg) => onMessage(msg, "error")}
          />
          <SettingsPanel
            params={params}
            visible={showSettings}
            onChange={setParams}
          />
          <ConversionControls
            appState={appState}
            hasImage={!!selectedImagePath}
            progress={conversionProgress}
            stage={conversionStage}
            onConvert={handleConvert}
            onCancel={handleCancelConversion}
            onEdit={openEditor}
          />
        </div>

        {isWide && <div className="layout-divider" />}

        <div className="right-column">
          <OutputSection
            appState={appState}
            conversionResult={conversionResult}
            outputModelPath={outputModelPath}
            params={params}
            onSave={handleSaveModel}
          />
        </div>
      </div>

      {showEditor && selectedImageBytes && (
        <ImageEditingScreen
          imageBytes={editedImageBytes ?? selectedImageBytes}
          imagePath={selectedImagePath ?? "image.png"}
          initialCrosshair={crosshair}
          onDone={handleEditorDone}
          onCancel={handleEditorCancel}
          onMessage={onMessage}
        />
      )}
    </div>
  );
}
