/**
 * A hand-written FLIP for a shot whose stylesheet reorders things at one beat (PLAN §3.5 "Composer
 * reorder": WAAPI, not `motion`). The stylesheet owns the order (`order`, read from `data-seen`), so
 * the final layout is right with no JS at all, under reduced motion included; this only animates the
 * way there.
 *
 * It listens for the in-view script's {@link BEAT_EVENT}, which fires just before the beat lands:
 * First, every `[data-flip]` element's box is read; then, in a microtask (after the clock has set
 * `data-seen` and the new order applies), Last is read and each moved element plays from its old
 * place back to zero. It animates the individual `translate` property, never `transform`, so a
 * stylesheet `scale` (the lifted outline row) keeps composing with it.
 */
import { BEAT_EVENT } from "./in-view-script";

/** The glide: the admin's overlay curve, a touch longer than a dialog because rows travel further. */
export const FLIP_TIMING: KeyframeAnimationOptions = { duration: 480, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };

/** Sub-pixel moves are layout noise, not a reorder. */
const MIN_DELTA = 0.5;

/**
 * Animates every `[data-flip]` inside `root` from where it was to where the stylesheet puts it when
 * the beat `step` lands. Returns a disposer.
 */
export function flipOnBeat(root: HTMLElement, step: string, timing: KeyframeAnimationOptions = FLIP_TIMING): () => void {
    const onBeat = (event: Event) => {
        if ((event as CustomEvent<string>).detail !== step) return;
        const items = [...root.querySelectorAll<HTMLElement>("[data-flip]")];
        const first = items.map((item) => item.getBoundingClientRect());
        queueMicrotask(() => {
            items.forEach((item, index) => {
                const before = first[index];
                if (before === undefined) return;
                const after = item.getBoundingClientRect();
                const dx = before.left - after.left;
                const dy = before.top - after.top;
                if (Math.abs(dx) < MIN_DELTA && Math.abs(dy) < MIN_DELTA) return;
                item.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], timing);
            });
        });
    };
    root.addEventListener(BEAT_EVENT, onBeat);
    return () => root.removeEventListener(BEAT_EVENT, onBeat);
}
