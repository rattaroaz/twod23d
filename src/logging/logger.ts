import type { LogContext, LogEntry, LogLevel, LoggerConfig, OperationHandle } from "./types";
import { LOG_LEVEL_ORDER } from "./types";
import { defaultMinLevel, nextLogId, safeData, serializeError } from "./format";

type TimerMap = Map<string, number>;

function mergeContext(base: LogContext, extra?: LogContext): LogContext {
  return extra ? { ...base, ...extra } : { ...base };
}

export class Logger {
  private timers: TimerMap = new Map();

  constructor(
    readonly module: string,
    private readonly context: LogContext = {},
    private readonly config: () => LoggerConfig = () => ({
      minLevel: defaultMinLevel(),
      sinks: [],
      enabled: true,
    })
  ) {}

  child(submodule: string, ctx?: LogContext): Logger {
    return new Logger(`${this.module}.${submodule}`, mergeContext(this.context, ctx), this.config);
  }

  withContext(ctx: LogContext): Logger {
    return new Logger(this.module, mergeContext(this.context, ctx), this.config);
  }

  setConfig(config: () => LoggerConfig): Logger {
    return new Logger(this.module, this.context, config);
  }

  trace(message: string, data?: Record<string, unknown>): void {
    this.write("trace", message, data);
  }

  debug(message: string, data?: Record<string, unknown>): void {
    this.write("debug", message, data);
  }

  info(message: string, data?: Record<string, unknown>): void {
    this.write("info", message, data);
  }

  warn(message: string, data?: Record<string, unknown>): void {
    this.write("warn", message, data);
  }

  error(message: string, error?: unknown, data?: Record<string, unknown>): void {
    this.write("error", message, data, error);
  }

  fatal(message: string, error?: unknown, data?: Record<string, unknown>): void {
    this.write("fatal", message, data, error);
  }

  time(label: string): void {
    this.timers.set(label, performance.now());
    this.trace(`Timer started: ${label}`);
  }

  timeEnd(label: string, data?: Record<string, unknown>): number {
    const start = this.timers.get(label);
    const durationMs = start != null ? performance.now() - start : 0;
    this.timers.delete(label);
    this.debug(`Timer ended: ${label}`, { ...data, durationMs: Math.round(durationMs * 100) / 100 });
    return durationMs;
  }

  async span<T>(
    name: string,
    fn: () => Promise<T>,
    data?: Record<string, unknown>
  ): Promise<T> {
    const spanId = nextLogId();
    const spanLogger = this.withContext({ spanId, operation: name });
    const start = performance.now();
    spanLogger.debug(`→ ${name}`, data);
    try {
      const result = await fn();
      spanLogger.debug(`← ${name}`, {
        ...data,
        durationMs: Math.round((performance.now() - start) * 100) / 100,
        ok: true,
      });
      return result;
    } catch (error) {
      spanLogger.error(`← ${name} failed`, error, {
        ...data,
        durationMs: Math.round((performance.now() - start) * 100) / 100,
      });
      throw error;
    }
  }

  spanSync<T>(name: string, fn: () => T, data?: Record<string, unknown>): T {
    const spanId = nextLogId();
    const spanLogger = this.withContext({ spanId, operation: name });
    const start = performance.now();
    spanLogger.debug(`→ ${name}`, data);
    try {
      const result = fn();
      spanLogger.debug(`← ${name}`, {
        ...data,
        durationMs: Math.round((performance.now() - start) * 100) / 100,
        ok: true,
      });
      return result;
    } catch (error) {
      spanLogger.error(`← ${name} failed`, error, {
        ...data,
        durationMs: Math.round((performance.now() - start) * 100) / 100,
      });
      throw error;
    }
  }

  startOperation(name: string, data?: Record<string, unknown>): OperationHandle {
    const traceId = nextLogId();
    const spanId = nextLogId();
    const opLogger = this.withContext({ traceId, spanId, operation: name });
    const start = performance.now();
    opLogger.info(`Operation started: ${name}`, data);

    let settled = false;
    const finish = (
      level: LogLevel,
      message: string,
      extra?: Record<string, unknown>,
      error?: unknown
    ) => {
      if (settled) return;
      settled = true;
      const payload = {
        ...extra,
        durationMs: Math.round((performance.now() - start) * 100) / 100,
      };
      if (level === "error" || level === "fatal") {
        opLogger.error(message, error, payload);
      } else {
        opLogger.info(message, payload);
      }
    };

    return {
      traceId,
      spanId,
      operation: name,
      logger: opLogger,
      success: (message = `Operation completed: ${name}`, extra) =>
        finish("info", message, extra),
      fail: (error, message = `Operation failed: ${name}`, extra) =>
        finish("error", message, extra, error),
    };
  }

  private write(
    level: LogLevel,
    message: string,
    data?: Record<string, unknown>,
    error?: unknown
  ): void {
    const cfg = this.config();
    if (!cfg.enabled) return;
    if (LOG_LEVEL_ORDER[level] < LOG_LEVEL_ORDER[cfg.minLevel]) return;

    const entry: LogEntry = {
      id: nextLogId(),
      seq: 0,
      ts: new Date().toISOString(),
      level,
      module: this.module,
      message,
      context: { ...this.context },
      data: safeData(data),
      error: error != null ? serializeError(error) : undefined,
    };

    for (const sink of cfg.sinks) {
      try {
        sink(entry);
      } catch (sinkError) {
        console.error("[logger] sink failure", sinkError);
      }
    }
  }
}

export function createLogger(module: string, context?: LogContext): Logger {
  return new Logger(module, context, getGlobalConfig);
}

let globalConfig: () => LoggerConfig = () => ({
  minLevel: defaultMinLevel(),
  sinks: [],
  enabled: true,
});

export function setGlobalLoggerConfig(config: () => LoggerConfig): void {
  globalConfig = config;
}

function getGlobalConfig(): LoggerConfig {
  return globalConfig();
}

export function generateTraceId(): string {
  return nextLogId();
}
