import type { LogEntry, LogLevel } from "./types";
import { LOG_LEVEL_ORDER } from "./types";
import { formatConsoleEntry } from "./format";

export function createConsoleSink(minLevel: LogLevel): (entry: LogEntry) => void {
  return (entry: LogEntry) => {
    if (LOG_LEVEL_ORDER[entry.level] < LOG_LEVEL_ORDER[minLevel]) return;

    const parts = formatConsoleEntry(entry);
    const method =
      entry.level === "error" || entry.level === "fatal"
        ? "error"
        : entry.level === "warn"
          ? "warn"
          : entry.level === "debug" || entry.level === "trace"
            ? "debug"
            : "log";

    console[method](...parts);
  };
}

export function createRingBufferSink(
  store: LogEntry[],
  maxSize: number
): (entry: LogEntry) => void {
  return (entry: LogEntry) => {
    store.push(entry);
    if (store.length > maxSize) store.splice(0, store.length - maxSize);
  };
}
