/**
 * The shared clock behind every product-shot script below the hero (PLAN §3.5, §4 P4.4): the DM
 * storefront card, the chapter shots and the craft cards. Vanilla, dependency-free and small; the
 * hero keeps its own director because it needs pause, replay and WAAPI counters.
 *
 * It owns three attributes on the stage root and nothing else:
 * - `data-seen`: every step played so far, space-separated, so a stylesheet reads a beat
 *   cumulatively with `[data-seen~="cart"]` (on from that beat to the end, whatever came after);
 * - `data-step`: the latest step (for probes and debugging, never for styling);
 * - `data-paused`: present while the clock is frozen, so CSS animations in flight can freeze too.
 *
 * Just before it applies a beat it dispatches {@link BEAT_EVENT} on the root (detail: the step), so a
 * shot that animates layout (the Composer's FLIP reorder) can measure where things are *before* the
 * stylesheet moves them, and the new layout in a microtask after.
 *
 * Rules: the script starts when 40% of the stage is visible (or 40% of the viewport is covered by
 * it, for a stage taller than the screen), plays once per page view, and ends on a held state. It
 * pauses when the tab is hidden or under 10% of the stage is visible, and resumes once it is back
 * at the start threshold. Under reduced motion it never starts: the stylesheet shows the final
 * state. Under Save-Data it marks `<html data-save-data>` (as the hero's gate does) and never
 * starts either, so the same stylesheet rule shows the final state.
 */
import { REDUCED_MOTION_QUERY, saveDataRequested } from "#/hero/motion-gate";

/** One beat: the step it adds to `data-seen` and when, in ms after the script starts. */
export interface ScriptBeat {
    readonly step: string;
    readonly at: number;
}

/** The event fired on the stage root right before a beat lands; `detail` is the step's name. */
export const BEAT_EVENT = "mk:beat";

/** Longest a script may run (PLAN §3.5, WCAG 2.2.2: no control needed under five seconds). */
export const SCRIPT_MAX_MS = 5000;

/** Start once this much of the stage is visible; pause below the second threshold. */
export const START_RATIO = 0.4;
export const PAUSE_RATIO = 0.1;

/** Whether a script may play at all; `"still"` leaves the final state to the stylesheet. */
export function scriptGate(): "play" | "still" {
    if (matchMedia(REDUCED_MOTION_QUERY).matches) return "still";
    if (saveDataRequested()) {
        document.documentElement.setAttribute("data-save-data", "");
        return "still";
    }
    return "play";
}

interface Visibility {
    intersectionRatio: number;
    intersectionRect?: { height: number };
}

/** Visible enough to start: 40% of the stage, or 40% of the viewport for a very tall stage. */
function startVisible(entry: Visibility): boolean {
    if (entry.intersectionRatio >= START_RATIO) return true;
    const covered = entry.intersectionRect?.height ?? 0;
    return covered > 0 && covered >= window.innerHeight * START_RATIO;
}

/**
 * Plays `beats` (ascending `at`) on `root` once it is in view. Returns a disposer that stops the
 * clock and the observers; the root keeps whatever state it shows.
 */
export function playInView(root: HTMLElement, beats: readonly ScriptBeat[]): () => void {
    if (beats.length === 0 || scriptGate() === "still") return () => {};

    let next = 0;
    let elapsed = 0;
    let startedAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let inView = false;
    const seen: string[] = [];

    const stop = () => {
        if (!running) return;
        running = false;
        clearTimeout(timer);
        elapsed += performance.now() - startedAt;
        root.setAttribute("data-paused", "");
    };

    const schedule = () => {
        const beat = beats[next];
        if (beat === undefined) return;
        timer = setTimeout(
            () => {
                elapsed = beat.at;
                startedAt = performance.now();
                root.dispatchEvent(new CustomEvent(BEAT_EVENT, { detail: beat.step }));
                seen.push(beat.step);
                root.setAttribute("data-seen", seen.join(" "));
                root.setAttribute("data-step", beat.step);
                next += 1;
                if (next >= beats.length) finish();
                else schedule();
            },
            Math.max(0, beat.at - elapsed),
        );
    };

    const play = () => {
        if (running || next >= beats.length || document.visibilityState === "hidden" || !inView) return;
        running = true;
        startedAt = performance.now();
        root.removeAttribute("data-paused");
        schedule();
    };

    const observer = new IntersectionObserver(
        (entries) => {
            const entry = entries.at(-1);
            if (entry === undefined) return;
            if (startVisible(entry)) {
                inView = true;
                play();
            } else if (entry.intersectionRatio < PAUSE_RATIO) {
                inView = false;
                stop();
            }
        },
        { threshold: [0, PAUSE_RATIO, START_RATIO, 0.6, 0.8, 1] },
    );

    const onVisibility = () => {
        if (document.visibilityState === "hidden") stop();
        else play();
    };

    function finish() {
        running = false;
        root.removeAttribute("data-paused");
        dispose();
    }

    function dispose() {
        clearTimeout(timer);
        observer.disconnect();
        document.removeEventListener("visibilitychange", onVisibility);
    }

    observer.observe(root);
    document.addEventListener("visibilitychange", onVisibility);
    return dispose;
}
