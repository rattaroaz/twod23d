import { open } from "@tauri-apps/plugin-dialog";
import { readFile } from "@tauri-apps/plugin-fs";
import {
  ALLOWED_EXTENSIONS,
  MAX_FILE_SIZE,
} from "../types/models";
import { log, newSessionTraceId } from "../logging";
import "./ImageUploadSection.css";
interface Props {
  selectedPath: string | null;
  previewBytes: Uint8Array | null;
  onSelect: (path: string, bytes: Uint8Array) => void;
  onRemove: () => void;
  onError: (message: string) => void;
}

function getExtension(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot >= 0 ? path.slice(dot + 1).toLowerCase() : "";
}

export function ImageUploadSection({
  selectedPath,
  previewBytes,
  onSelect,
  onRemove,
  onError,
}: Props) {
  const handlePick = async () => {
    const op = log.upload.startOperation("pickImage");
    try {
      const selected = await open({
        title: "Select a 2D image",
        multiple: false,
        filters: [
          {
            name: "Images",
            extensions: ALLOWED_EXTENSIONS,
          },
        ],
      });

      if (!selected || Array.isArray(selected)) {
        op.logger.info("File picker cancelled");
        return;
      }

      const ext = getExtension(selected);
      if (!ALLOWED_EXTENSIONS.includes(ext)) {
        op.fail(new Error(`Unsupported extension: ${ext}`));
        onError(
          `Unsupported file type ".${ext}". Please select a PNG, JPG, BMP, or TIFF image.`
        );
        return;
      }

      const bytes = new Uint8Array(await readFile(selected));
      if (bytes.length === 0) {
        op.fail(new Error("Empty file"));
        onError("The selected file is empty.");
        return;
      }
      if (bytes.length > MAX_FILE_SIZE) {
        const sizeMB = (bytes.length / (1024 * 1024)).toFixed(1);
        op.fail(new Error(`File too large: ${sizeMB} MB`));
        onError(
          `File is too large (${sizeMB} MB). Maximum allowed size is 50 MB.`
        );
        return;
      }

      newSessionTraceId();
      op.success("Image selected", { path: selected, byteLength: bytes.length, ext });
      onSelect(selected, bytes);
    } catch (e) {
      op.fail(e);
      onError(`Failed to pick file: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const filename = selectedPath
    ? selectedPath.split(/[/\\]/).pop() ?? selectedPath
    : null;

  const previewUrl = previewBytes
    ? URL.createObjectURL(new Blob([previewBytes]))
    : null;

  return (
    <div className="card upload-section">
      <h2 className="card-title">Input Image</h2>
      {!selectedPath ? (
        <button type="button" className="upload-empty" onClick={handlePick}>
          <span className="upload-primary">Click to upload an image</span>
          <span className="upload-secondary">
            Supports PNG, JPG, BMP, TIFF • Max 50 MB • Ctrl+O
          </span>
        </button>
      ) : (
        <div className="upload-selected">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Preview"
              className="upload-preview"
              onLoad={() => URL.revokeObjectURL(previewUrl)}
            />
          ) : (
            <div className="upload-error">Unable to load image</div>
          )}
          <p className="upload-filename" title={filename ?? undefined}>
            {filename}
          </p>
          <div className="upload-actions">
            <button type="button" className="btn btn-outlined" onClick={handlePick}>
              Change
            </button>
            <button type="button" className="btn btn-error" onClick={() => {
              log.upload.info("Image removed");
              onRemove();
            }}>
              Remove
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export async function openImageFile(): Promise<{
  path: string;
  bytes: Uint8Array;
} | null> {
  const selected = await open({
    title: "Select a 2D image",
    multiple: false,
    filters: [{ name: "Images", extensions: ALLOWED_EXTENSIONS }],
  });
  if (!selected || Array.isArray(selected)) return null;
  const ext = getExtension(selected);
  if (!ALLOWED_EXTENSIONS.includes(ext)) return null;
  const bytes = new Uint8Array(await readFile(selected));
  if (bytes.length === 0 || bytes.length > MAX_FILE_SIZE) return null;
  return { path: selected, bytes };
}
