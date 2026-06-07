import { mkdir, writeTextFile } from "@tauri-apps/plugin-fs";
import { appLogDir, join } from "@tauri-apps/api/path";
import type { LogEntry } from "./types";
import { formatNdjson } from "./format";

const FLUSH_INTERVAL_MS = 750;
const MAX_BUFFER = 500;

let logFilePath: string | null = null;
let buffer: string[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let initPromise: Promise<void> | null = null;
let fileSinkReady = false;

async function ensureLogFile(): Promise<string | null> {
  if (logFilePath) return logFilePath;
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const dir = await appLogDir();
        await mkdir(dir, { recursive: true }).catch(() => undefined);
        const date = new Date().toISOString().slice(0, 10);
        logFilePath = await join(dir, `a2d3d-${date}.ndjson`);
        fileSinkReady = true;
      } catch {
        fileSinkReady = false;
        logFilePath = null;
      }
    })();
  }
  await initPromise;
  return logFilePath;
}

async function flushToDisk(): Promise<void> {
  if (!fileSinkReady || buffer.length === 0) return;
  const path = await ensureLogFile();
  if (!path) return;

  const chunk = buffer.join("");
  buffer = [];
  try {
    await writeTextFile(path, chunk, { append: true });
  } catch {
    buffer.unshift(chunk);
  }
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushToDisk();
  }, FLUSH_INTERVAL_MS);
}

export function createFileSink(): (entry: LogEntry) => void {
  void ensureLogFile();
  return (entry: LogEntry) => {
    buffer.push(formatNdjson(entry) + "\n");
    if (buffer.length > MAX_BUFFER) {
      void flushToDisk();
    } else {
      scheduleFlush();
    }
    if (entry.level === "error" || entry.level === "fatal") {
      void flushToDisk();
    }
  };
}

export async function flushLogs(): Promise<void> {
  await flushToDisk();
}

export async function getLogFilePath(): Promise<string | null> {
  return ensureLogFile();
}

export function isFileSinkReady(): boolean {
  return fileSinkReady;
}
