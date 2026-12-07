import { redact, redactText } from "./redact";

/**
 * Structured JSON log lines on stdout (one object per line, the API's ndjson shape), every field
 * passed through {@link redact} first.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

const RANK: Record<LogLevel | "silent", number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

export interface Logger {
    debug(msg: string, fields?: Record<string, unknown>): void;
    info(msg: string, fields?: Record<string, unknown>): void;
    warn(msg: string, fields?: Record<string, unknown>): void;
    error(msg: string, fields?: Record<string, unknown>): void;
}

/** A logger writing at `level` and above to `write` (stdout by default). */
export function createLogger(
    level: LogLevel | "silent",
    write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): Logger {
    const emit = (at: LogLevel, msg: string, fields?: Record<string, unknown>) => {
        if (RANK[at] < RANK[level]) return;
        const body = fields === undefined ? {} : (redact(fields) as Record<string, unknown>);
        write(JSON.stringify({ level: at, time: new Date().toISOString(), service: "mcp", msg: redactText(msg), ...body }));
    };
    return {
        debug: (msg, fields) => emit("debug", msg, fields),
        info: (msg, fields) => emit("info", msg, fields),
        warn: (msg, fields) => emit("warn", msg, fields),
        error: (msg, fields) => emit("error", msg, fields),
    };
}

/** A logger that drops everything (tests). */
export const silentLogger: Logger = createLogger("silent", () => undefined);
