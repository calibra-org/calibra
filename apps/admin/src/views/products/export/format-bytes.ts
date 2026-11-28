/**
 * Human-readable file size (`B` / `KB` / `MB`, one decimal) with digits rendered through `fmt`, so
 * the caller decides the numeral system (Persian digits under `fa`).
 */
export function formatBytes(bytes: number, fmt: (n: number) => string): string {
    if (bytes < 1024) return `${fmt(bytes)} B`;
    if (bytes < 1024 * 1024) return `${fmt(Math.round(bytes / 102.4) / 10)} KB`;
    return `${fmt(Math.round(bytes / 1024 / 102.4) / 10)} MB`;
}
