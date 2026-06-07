import type { LogEntry, LogLevel, SerializedError } from "./types";

let seq = 0;

export function nextLogId(): string {
  return `${Date.now().toString(36)}-${(seq++).toString(36).padStart(6, "0")}`;
}

export function serializeError(error: unknown): SerializedError {
  if (error instanceof Error) {
    const out: SerializedError = {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
    const cause = (error as Error & { cause?: unknown }).cause;
    if (cause instanceof Error) {
      out.cause = serializeError(cause);
    } else if (cause != null) {
      out.cause = { name: "Error", message: String(cause) };
    }
    return out;
  }
  return { name: "Error", message: String(error) };
}

export function safeData(data?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!data) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    out[key] = sanitizeValue(value);
  }
  return out;
}

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[MaxDepth]";
  if (value == null) return value;
  if (typeof value === "string") {
    return value.length > 512 ? `${value.slice(0, 512)}…[+${value.length - 512}]` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Uint8Array) {
    return { type: "Uint8Array", byteLength: value.length };
  }
  if (value instanceof ArrayBuffer) {
    return { type: "ArrayBuffer", byteLength: value.byteLength };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((v) => sanitizeValue(v, depth + 1));
  }
  if (value instanceof Error) return serializeError(value);
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length > 30) {
      return { type: "object", keys: keys.slice(0, 30), truncated: keys.length - 30 };
    }
    const nested: Record<string, unknown> = {};
    for (const k of keys) {
      nested[k] = sanitizeValue(obj[k], depth + 1);
    }
    return nested;
  }
  return String(value);
}

const LEVEL_STYLES: Record<LogLevel, string> = {
  trace: "color:#888",
  debug: "color:#6a9955",
  info: "color:#3794ff",
  warn: "color:#cca700",
  error: "color:#f44747;font-weight:bold",
  fatal: "color:#ff1744;font-weight:bold",
};

const LEVEL_BADGE: Record<LogLevel, string> = {
  trace: "TRC",
  debug: "DBG",
  info: "INF",
  warn: "WRN",
  error: "ERR",
  fatal: "FTL",
};

export function formatConsoleEntry(entry: LogEntry): [string, string, ...unknown[]] {
  const time = entry.ts.slice(11, 23);
  const badge = LEVEL_BADGE[entry.level];
  const module = entry.module.padEnd(12);
  const trace = entry.context.traceId ? ` trace=${entry.context.traceId.slice(-8)}` : "";
  const span = entry.context.spanId ? ` span=${entry.context.spanId.slice(-6)}` : "";
  const dur = entry.durationMs != null ? ` ${entry.durationMs.toFixed(1)}ms` : "";
  const style = LEVEL_STYLES[entry.level];

  const header = `%c${time} %c${badge}%c ${module} %c${entry.message}${dur}${trace}${span}`;
  const parts: unknown[] = [
    header,
    "color:#666",
    style,
    "color:#aaa",
    "color:inherit",
  ];

  if (entry.data && Object.keys(entry.data).length > 0) parts.push(entry.data);
  if (entry.error) parts.push(entry.error);
  return parts as [string, string, ...unknown[]];
}

export function formatNdjson(entry: LogEntry): string {
  return JSON.stringify(entry);
}

export function isDevEnvironment(): boolean {
  return import.meta.env.DEV;
}

export function defaultMinLevel(): LogLevel {
  return isDevEnvironment() ? "debug" : "info";
}
