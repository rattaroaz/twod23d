export type LogLevel = "trace" | "debug" | "info" | "warn" | "error" | "fatal";

export const LOG_LEVEL_ORDER: Record<LogLevel, number> = {
  trace: 0,
  debug: 1,
  info: 2,
  warn: 3,
  error: 4,
  fatal: 5,
};

export interface LogContext {
  traceId?: string;
  spanId?: string;
  parentSpanId?: string;
  operation?: string;
  [key: string]: unknown;
}

export interface SerializedError {
  name: string;
  message: string;
  stack?: string;
  cause?: SerializedError;
}

export interface LogEntry {
  id: string;
  seq: number;
  ts: string;
  level: LogLevel;
  module: string;
  message: string;
  context: LogContext;
  data?: Record<string, unknown>;
  durationMs?: number;
  error?: SerializedError;
}

export type LogSink = (entry: LogEntry) => void;

export interface LoggerConfig {
  minLevel: LogLevel;
  sinks: LogSink[];
  enabled: boolean;
}

export interface OperationHandle {
  traceId: string;
  spanId: string;
  operation: string;
  logger: import("./logger").Logger;
  success: (message?: string, data?: Record<string, unknown>) => void;
  fail: (error: unknown, message?: string, data?: Record<string, unknown>) => void;
}
