import type { ConversionParams } from "../types/models";
import "./SettingsPanel.css";

interface Props {
  params: ConversionParams;
  visible: boolean;
  onChange: (params: ConversionParams) => void;
}

const PRESETS = [
  { name: "Keychain", w: 30, h: 30, d: 5 },
  { name: "Coaster", w: 80, h: 80, d: 3 },
  { name: "Wall Art", w: 150, h: 150, d: 8 },
  { name: "Figurine", w: 50, h: 50, d: 20 },
];

export function SettingsPanel({ params, visible, onChange }: Props) {
  if (!visible) return null;

  const update = (partial: Partial<ConversionParams>) =>
    onChange({ ...params, ...partial });

  const isPresetActive = (w: number, h: number, d: number) =>
    Math.abs(params.modelWidth - w) < 0.1 &&
    Math.abs(params.modelHeight - h) < 0.1 &&
    Math.abs(params.modelDepth - d) < 0.1;

  return (
    <div className="card settings-panel animated-panel">
      <h2 className="card-title">Conversion Settings</h2>

      <div className="slider-group">
        <label>Depth</label>
        <p className="slider-desc">
          Uniform extrusion thickness (added on top of base thickness)
        </p>
        <input
          type="range"
          min={1}
          max={20}
          step={1}
          value={params.modelDepth}
          onChange={(e) => update({ modelDepth: Number(e.target.value) })}
        />
        <span className="slider-value">{params.modelDepth.toFixed(1)} mm</span>
      </div>

      <div className="slider-group">
        <label>Smoothing</label>
        <p className="slider-desc">Reduces noise in the generated surface</p>
        <input
          type="range"
          min={0}
          max={1}
          step={0.1}
          value={params.smoothing}
          onChange={(e) => update({ smoothing: Number(e.target.value) })}
        />
        <span className="slider-value">
          {Math.round(params.smoothing * 100)}%
        </span>
      </div>

      <div className="slider-group">
        <label>Base Thickness</label>
        <p className="slider-desc">Minimum thickness for 3D printing stability</p>
        <input
          type="range"
          min={0.5}
          max={10}
          step={0.5}
          value={params.baseThickness}
          onChange={(e) => update({ baseThickness: Number(e.target.value) })}
        />
        <span className="slider-value">{params.baseThickness.toFixed(1)} mm</span>
      </div>

      <h3 className="section-subtitle">3D Model Dimensions</h3>
      <p className="slider-desc">
        Width = left to right, Height = up to down, Depth = 3D thickness
      </p>

      <div className="dimension-fields">
        <label>
          Width (↔)
          <input
            type="number"
            min={1}
            max={500}
            value={params.modelWidth}
            onChange={(e) => update({ modelWidth: Number(e.target.value) })}
          />
        </label>
        <label>
          Height (↕)
          <input
            type="number"
            min={1}
            max={500}
            value={params.modelHeight}
            onChange={(e) => update({ modelHeight: Number(e.target.value) })}
          />
        </label>
        <label>
          Depth (⇗)
          <input
            type="number"
            min={0.5}
            max={100}
            step={0.5}
            value={params.modelDepth}
            onChange={(e) => update({ modelDepth: Number(e.target.value) })}
          />
        </label>
      </div>

      <div className="dimension-chip">
        W {params.modelWidth} × H {params.modelHeight} × D {params.modelDepth} mm
      </div>

      <div className="presets">
        {PRESETS.map((p) => (
          <button
            key={p.name}
            type="button"
            className={`preset-chip ${isPresetActive(p.w, p.h, p.d) ? "active" : ""}`}
            onClick={() =>
              update({
                modelWidth: p.w,
                modelHeight: p.h,
                modelDepth: p.d,
              })
            }
          >
            {isPresetActive(p.w, p.h, p.d) && <span className="check">✓</span>}
            {p.name}
          </button>
        ))}
      </div>

      <h3 className="section-subtitle">Output Format</h3>
      <div className="format-toggle">
        {(["STL", "OBJ"] as const).map((fmt) => (
          <button
            key={fmt}
            type="button"
            className={`format-btn ${params.outputFormat === fmt ? "active" : ""}`}
            onClick={() => update({ outputFormat: fmt })}
          >
            {fmt}
          </button>
        ))}
      </div>
      <p className="slider-desc">File format for the exported 3D model</p>
    </div>
  );
}
