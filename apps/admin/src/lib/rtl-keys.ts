/**
 * Maps a horizontal arrow key to a logical direction along the inline axis. In LTR `ArrowRight`
 * moves toward the inline end; in RTL the same physical key moves toward the inline start, so a
 * tree's expand key (inline end, where the collapsed chevron points) and a tablist's "next" key
 * mirror with the reading direction. Returns `null` for every other key.
 */
export function inlineArrow(key: string, direction: "ltr" | "rtl"): "start" | "end" | null {
    if (key === "ArrowRight") return direction === "rtl" ? "start" : "end";
    if (key === "ArrowLeft") return direction === "rtl" ? "end" : "start";
    return null;
}
