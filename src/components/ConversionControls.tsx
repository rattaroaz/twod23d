import type { AppState } from "../types/models";
import { log } from "../logging";
import { useEffect, useRef } from "react";
import "./ConversionControls.css";
interface Props {
  appState: AppState;
  hasImage: boolean;
  progress: number;
  stage: string;
  onConvert: () => void;
  onCancel: () => void;
  onEdit: () => void;
}

function getFallbackStage(progress: number): string {
  if (progress < 0.2) return "Analyzing image...";
  if (progress < 0.4) return "Generating depth map...";
  if (progress < 0.6) return "Creating mesh geometry...";
  if (progress < 0.8) return "Optimizing 3D model...";
  if (progress < 0.95) return "Finalizing export...";
  return "Almost done...";
}

export function ConversionControls({
  appState,
  hasImage,
  progress,
  stage,
  onConvert,
  onCancel,
  onEdit,
}: Props) {
  const isConverting = appState === "converting";
  const isError = appState === "error";
  const stageLabel = stage || getFallbackStage(progress);
  const lastProgressRef = useRef(-1);

  useEffect(() => {
    if (!isConverting) {
      lastProgressRef.current = -1;
      return;
    }
    const pct = Math.floor(progress * 100);
    if (pct !== lastProgressRef.current && (pct % 10 === 0 || pct === 100)) {
      lastProgressRef.current = pct;
      log.conversion.debug("Conversion progress", { progress: pct, stage: stageLabel });
    }
  }, [isConverting, progress, stageLabel]);

  return (    <div className="card conversion-controls">
      <h2 className="card-title">Conversion</h2>

      {hasImage && (
        <button
          type="button"
          className="btn btn-outlined edit-btn"
          onClick={onEdit}
          disabled={isConverting}
        >
          Edit Image
        </button>
      )}

      {isConverting ? (
        <div className="converting-state">
          <div className="progress-bar">
            <div
              className="progress-fill"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
          <p className="progress-stage">{stageLabel || "Converting..."}</p>
          <button type="button" className="btn btn-outlined" onClick={onCancel}>
            Cancel
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            className="btn btn-primary convert-btn"
            onClick={onConvert}
            disabled={!hasImage}
            title={!hasImage ? "Upload an image first to start conversion" : undefined}
          >
            {isError ? "Retry Conversion" : "Convert to 3D"}
          </button>
          {!hasImage && (
            <p className="hint">Upload an image first to start conversion</p>
          )}
        </>
      )}
    </div>
  );
}
