import type { LogEntry, LogLevel } from "./types";
import { LOG_LEVEL_ORDER } from "./types";
import { createLogger, generateTraceId, setGlobalLoggerConfig } from "./logger";
import { createConsoleSink, createRingBufferSink } from "./sinks";
import { createFileSink, flushLogs, getLogFilePath, isFileSinkReady } from "./fileSink";
import { defaultMinLevel, isDevEnvironment } from "./format";
import { isTauri } from "@tauri-apps/api/core";

export const LOG_RING_BUFFER: LogEntry[] = [];
const RING_SIZE = 2000;

let sessionTraceId = generateTraceId();
let minLevel: LogLevel = defaultMinLevel();

function assignSeq(entry: LogEntry): void {
  entry.seq = LOG_RING_BUFFER.length + 1;
}

function wrapSink(sink: (entry: LogEntry) => void): (entry: LogEntry) => void {
  return (entry) => {
    assignSeq(entry);
    if (!entry.context.traceId) {
      entry.context.traceId = sessionTraceId;
    }
    sink(entry);
  };
}

export function initLogging(options?: { level?: LogLevel }): void {
  if (options?.level) minLevel = options.level;

  const sinks = [
    wrapSink(createConsoleSink(minLevel)),
    wrapSink(createRingBufferSink(LOG_RING_BUFFER, RING_SIZE)),
  ];

  if (isTauri()) {
    sinks.push(wrapSink(createFileSink()));
  }

  setGlobalLoggerConfig(() => ({
    minLevel,
    sinks,
    enabled: true,
  }));

  log.app.info("Logging initialized", {
    level: minLevel,
    dev: isDevEnvironment(),
    sessionTraceId,
    fileSink: isTauri(),
  });
}

export function setLogLevel(level: LogLevel): void {
  minLevel = level;
  log.app.info("Log level changed", { level });
}

export function getLogLevel(): LogLevel {
  return minLevel;
}

export function newSessionTraceId(): string {
  sessionTraceId = generateTraceId();
  log.app.info("New session trace id", { sessionTraceId });
  return sessionTraceId;
}

export function getSessionTraceId(): string {
  return sessionTraceId;
}

export function getRecentLogs(count = 100, level?: LogLevel): LogEntry[] {
  const min = level ? LOG_LEVEL_ORDER[level] : 0;
  return LOG_RING_BUFFER.filter((e) => LOG_LEVEL_ORDER[e.level] >= min).slice(-count);
}

export function exportLogsJson(): string {
  return JSON.stringify(LOG_RING_BUFFER, null, 2);
}

export async function exportLogsToFile(): Promise<string | null> {
  await flushLogs();
  return getLogFilePath();
}

/** Browser noise that should not be shown as user-facing errors. */
export function isBenignBrowserError(message: string): boolean {
  const m = message.trim();
  return (
    m.includes("ResizeObserver loop completed with undelivered notifications") ||
    m.includes("ResizeObserver loop limit exceeded")
  );
}

export function installGlobalErrorLogging(
  onUserError?: (message: string) => void
): void {
  window.addEventListener("error", (event) => {
    const message =
      event.error instanceof Error ? event.error.message : String(event.message);

    if (isBenignBrowserError(message)) {
      log.app.debug("Ignored benign browser error", { message });
      return;
    }

    log.app.error("Uncaught window error", event.error ?? event.message, {
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
    });
    onUserError?.(message);
  });

  window.addEventListener("unhandledrejection", (event) => {
    const message =
      event.reason instanceof Error ? event.reason.message : String(event.reason);

    if (isBenignBrowserError(message)) {
      log.app.debug("Ignored benign rejection", { message });
      event.preventDefault();
      return;
    }

    log.app.error("Unhandled promise rejection", event.reason);
    onUserError?.(message);
    event.preventDefault();
  });
}

declare global {
  interface Window {
    __A2D3D_LOG__?: {
      getRecentLogs: typeof getRecentLogs;
      exportLogsJson: typeof exportLogsJson;
      exportLogsToFile: typeof exportLogsToFile;
      setLogLevel: typeof setLogLevel;
      getLogLevel: typeof getLogLevel;
      flush: typeof flushLogs;
      getLogFilePath: typeof getLogFilePath;
      isFileSinkReady: typeof isFileSinkReady;
      sessionTraceId: () => string;
    };
  }
}

export function exposeDebugApi(): void {
  window.__A2D3D_LOG__ = {
    getRecentLogs,
    exportLogsJson,
    exportLogsToFile,
    setLogLevel,
    getLogLevel,
    flush: flushLogs,
    getLogFilePath,
    isFileSinkReady,
    sessionTraceId: getSessionTraceId,
  };
  log.app.debug("Debug API exposed on window.__A2D3D_LOG__");
}

/** Module-scoped loggers — import these throughout the app. */
export const log = {
  app: createLogger("app"),
  ui: createLogger("ui"),
  upload: createLogger("upload"),
  editor: createLogger("editor"),
  image: createLogger("image"),
  conversion: createLogger("conversion"),
  mesh: createLogger("mesh"),
  preview: createLogger("preview"),
  cache: createLogger("cache"),
  db: createLogger("db"),
  export: createLogger("export"),
  perf: createLogger("perf"),
};

export { flushLogs, getLogFilePath };
export type { LogEntry, LogLevel } from "./types";
export { Logger, createLogger, generateTraceId } from "./logger";
