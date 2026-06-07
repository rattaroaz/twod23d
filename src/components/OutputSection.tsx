import type { AppState, ConversionParams, ConversionResult } from "../types/models";
import { ThreeDPreview } from "./ThreeDPreview";
import { log } from "../logging";
import { useEffect } from "react";
import "./OutputSection.css";
interface Props {
  appState: AppState;
  conversionResult: ConversionResult | null;
  outputModelPath: string | null;
  params: ConversionParams;
  onSave: () => void;
}

export function OutputSection({
  appState,
  conversionResult,
  outputModelPath,
  params,
  onSave,
}: Props) {
  const isComplete = appState === "completed" && conversionResult;
  const isConverting = appState === "converting";

  useEffect(() => {
    if (isComplete && conversionResult) {
      log.ui.info("Output preview visible", {
        width: conversionResult.width,
        height: conversionResult.height,
        format: params.outputFormat,
      });
    }
  }, [isComplete, conversionResult, params.outputFormat]);

  return (    <div className="card output-section">
      <h2 className="card-title">Output</h2>

      {!isComplete && !isConverting && (
        <div className="output-empty">
          <p className="output-empty-title">No 3D model yet</p>
          <p className="output-empty-desc">
            Upload an image and convert to see the result
          </p>
        </div>
      )}

      {isConverting && (
        <div className="output-converting">
          <div className="spinner" />
          <p>Generating 3D model...</p>
        </div>
      )}

      {isComplete && conversionResult && (
        <div className="output-complete">
          <div className="preview-container">
            <ThreeDPreview result={conversionResult} />
          </div>
          <p className="output-filename">
            {outputModelPath ?? `output_model.${params.outputFormat.toLowerCase()}`}
          </p>
          <p className="output-format">Format: {params.outputFormat}</p>
          <button type="button" className="btn btn-primary save-btn" onClick={onSave}>
            Save Model
          </button>
        </div>
      )}
    </div>
  );
}
