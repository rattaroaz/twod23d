import Database from "@tauri-apps/plugin-sql";
import type { ConversionParams } from "../types/models";
import { log } from "../logging";
import {
  deserializeHeightMap,
  serializeHeightMap,
} from "../services/conversionCache";

let db: Database | null = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id),
  original_path TEXT,
  original_bytes BLOB,
  edited_bytes BLOB,
  width_px INTEGER,
  height_px INTEGER
);

CREATE TABLE IF NOT EXISTS editor_state (
  image_id INTEGER PRIMARY KEY REFERENCES source_images(id),
  crosshair_json TEXT,
  width_mm REAL,
  length_mm REAL
);

CREATE TABLE IF NOT EXISTS conversion_settings (
  project_id INTEGER PRIMARY KEY REFERENCES projects(id),
  smoothing REAL NOT NULL DEFAULT 0.5,
  base_thickness REAL NOT NULL DEFAULT 2.0,
  model_width_mm REAL NOT NULL DEFAULT 100.0,
  model_height_mm REAL NOT NULL DEFAULT 100.0,
  model_depth_mm REAL NOT NULL DEFAULT 10.0,
  output_format TEXT NOT NULL DEFAULT 'STL'
);

CREATE TABLE IF NOT EXISTS conversion_cache (
  cache_key TEXT PRIMARY KEY,
  image_hash INTEGER NOT NULL,
  params_json TEXT NOT NULL,
  height_map_blob BLOB NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversion_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  status TEXT NOT NULL,
  error_message TEXT
);

CREATE TABLE IF NOT EXISTS app_preferences (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export async function initDatabase(): Promise<Database> {
  if (db) return db;
  return log.db.span("initDatabase", async () => {
    db = await Database.load("sqlite:a2d3d.db");
    await db.execute(SCHEMA);
    log.db.info("Database initialized", { path: "sqlite:a2d3d.db" });
    return db;
  });
}

export async function getPreference(key: string): Promise<string | null> {
  const database = await initDatabase();
  const rows = await database.select<{ value: string }[]>(
    "SELECT value FROM app_preferences WHERE key = ?",
    [key]
  );
  return rows.length > 0 ? rows[0].value : null;
}

export async function setPreference(key: string, value: string): Promise<void> {
  const database = await initDatabase();
  await database.execute(
    "INSERT INTO app_preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value]
  );
}

export async function loadConversionSettings(): Promise<ConversionParams | null> {
  const database = await initDatabase();
  let projectId = await getPreference("current_project_id");
  if (!projectId) {
    const now = new Date().toISOString();
    await database.execute(
      "INSERT INTO projects (name, created_at, updated_at) VALUES (?, ?, ?)",
      ["Default Project", now, now]
    );
    const projects = await database.select<{ id: number }[]>(
      "SELECT id FROM projects ORDER BY id DESC LIMIT 1"
    );
    projectId = String(projects[0].id);
    await setPreference("current_project_id", projectId);
    await database.execute(
      "INSERT INTO conversion_settings (project_id) VALUES (?)",
      [projectId]
    );
  }

  const rows = await database.select<
    {
      smoothing: number;
      base_thickness: number;
      model_width_mm: number;
      model_height_mm: number;
      model_depth_mm: number;
      output_format: string;
    }[]
  >(
    "SELECT smoothing, base_thickness, model_width_mm, model_height_mm, model_depth_mm, output_format FROM conversion_settings WHERE project_id = ?",
    [projectId]
  );

  if (rows.length === 0) return null;

  const r = rows[0];
  return {
    depthScale: 5.0,
    smoothing: r.smoothing,
    baseThickness: r.base_thickness,
    outputFormat: r.output_format as "STL" | "OBJ",
    modelWidth: r.model_width_mm,
    modelHeight: r.model_height_mm,
    modelDepth: r.model_depth_mm,
  };
}

export async function saveConversionSettings(
  params: ConversionParams
): Promise<void> {
  const database = await initDatabase();
  const projectId = await getPreference("current_project_id");
  if (!projectId) {
    log.db.debug("saveConversionSettings skipped — no project");
    return;
  }

  log.db.trace("Saving conversion settings", { projectId, params });

  await database.execute(
    `INSERT INTO conversion_settings (project_id, smoothing, base_thickness, model_width_mm, model_height_mm, model_depth_mm, output_format)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(project_id) DO UPDATE SET
       smoothing = excluded.smoothing,
       base_thickness = excluded.base_thickness,
       model_width_mm = excluded.model_width_mm,
       model_height_mm = excluded.model_height_mm,
       model_depth_mm = excluded.model_depth_mm,
       output_format = excluded.output_format`,
    [
      projectId,
      params.smoothing,
      params.baseThickness,
      params.modelWidth,
      params.modelHeight,
      params.modelDepth,
      params.outputFormat,
    ]
  );
}

export async function getCachedConversion(
  cacheKey: string
): Promise<{ heightMap: number[][]; width: number; height: number } | null> {
  const database = await initDatabase();
  const rows = await database.select<
    { height_map_blob: number[]; width: number; height: number }[]
  >(
    "SELECT height_map_blob, width, height FROM conversion_cache WHERE cache_key = ?",
    [cacheKey]
  );
  if (rows.length === 0) return null;
  const row = rows[0];
  const blob = new Uint8Array(row.height_map_blob);
  return {
    heightMap: deserializeHeightMap(blob, row.width, row.height),
    width: row.width,
    height: row.height,
  };
}

export async function putCachedConversion(
  cacheKey: string,
  imageHash: number,
  paramsJson: string,
  heightMap: number[][],
  width: number,
  height: number
): Promise<void> {
  const database = await initDatabase();
  const blob = Array.from(serializeHeightMap(heightMap));
  const now = new Date().toISOString();

  const count = await database.select<{ cnt: number }[]>(
    "SELECT COUNT(*) as cnt FROM conversion_cache"
  );
  if (count[0].cnt >= 5) {
    await database.execute(
      "DELETE FROM conversion_cache WHERE cache_key = (SELECT cache_key FROM conversion_cache ORDER BY created_at ASC LIMIT 1)"
    );
  }

  await database.execute(
    `INSERT INTO conversion_cache (cache_key, image_hash, params_json, height_map_blob, width, height, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET
       height_map_blob = excluded.height_map_blob,
       created_at = excluded.created_at`,
    [cacheKey, imageHash, paramsJson, blob, width, height, now]
  );
}
