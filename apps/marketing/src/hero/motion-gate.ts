/**
 * Whether the hero's story may play at all, decided before a byte of the director loads (PLAN §3.2,
 * craft §5.3). Under reduced motion the stylesheet already shows the final state and hides the
 * control; under Save-Data the page asks for the same through `data-save-data` on `<html>`, which
 * `stage.css` reads. Either way the director chunk is never fetched.
 *
 * The query string is pinned by `motion.test.ts`: Linear shipped `reduced`, which matches nothing.
 */
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Below 1024px the frame is cropped to the KPIs and recent orders, so the story ends at S3 (§3.2). */
export const SHORT_STORY_QUERY = "(width < 1024px)";

interface NetworkInformationLike {
    saveData?: boolean;
}

/** `navigator.connection.saveData`, where the browser exposes it (Chromium); `false` elsewhere. */
export function saveDataRequested(): boolean {
    const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
    return connection?.saveData === true;
}

/**
 * Settles the gate once: `"play"` when the story may run; `"still"` otherwise, after marking
 * Save-Data on `<html>` so the stylesheet shows the final state with the control hidden.
 */
export function motionGate(): "play" | "still" {
    if (matchMedia(REDUCED_MOTION_QUERY).matches) return "still";
    if (saveDataRequested()) {
        document.documentElement.setAttribute("data-save-data", "");
        return "still";
    }
    return "play";
}
