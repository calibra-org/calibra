import type { UseEmblaCarouselType } from "embla-carousel-react";

type CarouselApi = NonNullable<UseEmblaCarouselType[1]>;

/**
 * How a dragged carousel feels. Embla eases the track towards the pointer (it trails a moving hand)
 * and lets go of a slow drag only past half a view, which on an edge-to-edge banner is most of the
 * screen: the slide springs back and reads as stuck. {@link directDrag} keeps the slide under the
 * pointer, turns the page after a short deliberate drag, and hands the hand's speed to the settle.
 */

/** A slow drag past this share of the view turns the page… */
const TURN_SHARE = 0.15;
/** …and never needs more than this many pixels, however wide the banner is. */
const TURN_MAX = 120;
/** Pointer samples older than this say nothing about the speed at release. */
const SPEED_WINDOW_MS = 80;
/** Embla's physics step. */
const STEP_MS = 1000 / 60;

/** How far (px) a slow drag must go to turn the page of a `viewSize` wide carousel. */
export function turnDistance(viewSize: number): number {
    return Math.min(viewSize * TURN_SHARE, TURN_MAX);
}

export interface DragSample {
    /** Milliseconds. */
    t: number;
    /** The track's position (px, embla's axis: smaller = further on). */
    at: number;
}

/** The track's speed at release in px per physics step; 0 when the hand had come to rest. */
export function releaseSpeed(samples: readonly DragSample[], now: number): number {
    const recent = samples.filter((sample) => now - sample.t <= SPEED_WINDOW_MS);
    const first = recent[0];
    const last = recent.at(-1);
    if (!first || !last || last.t <= first.t) return 0;
    return ((last.at - first.at) / (last.t - first.t)) * STEP_MS;
}

/**
 * The page a released drag should still turn to when embla would spring back: `1` next, `-1`
 * previous, `0` none (too short, or the hand was already moving back).
 */
export function turnFor(moved: number, speed: number, viewSize: number): -1 | 0 | 1 {
    if (Math.abs(moved) < turnDistance(viewSize)) return 0;
    if (Math.abs(speed) > 1 && Math.sign(speed) !== Math.sign(moved)) return 0;
    return moved < 0 ? 1 : -1;
}

/** Applies the feel to an embla carousel; returns the undo. Reads the engine again after every re-init. */
export function directDrag(api: CarouselApi): () => void {
    let unpatch = () => undefined as void;

    const patch = () => {
        unpatch();
        const engine = api.internalEngine();
        const { scrollBody, dragHandler, target, location, previousLocation } = engine;
        const { useDuration: setDuration, useFriction: setFriction, direction } = scrollBody;
        let duration = scrollBody.duration();
        let friction = 0;
        let heading = 0;
        let startIndex = 0;
        let moved = 0;
        let samples: DragSample[] = [];

        /** While the pointer is down every step lands on the pointer at once. */
        scrollBody.useDuration = (value) => {
            duration = dragHandler.pointerDown() ? 0 : value;
            return setDuration(duration);
        };
        scrollBody.useFriction = (value) => {
            friction = value;
            return setFriction(value);
        };
        scrollBody.direction = () => (dragHandler.pointerDown() ? heading : direction());

        const onDown = () => {
            startIndex = api.selectedScrollSnap();
            moved = 0;
            heading = 0;
            samples = [];
        };
        /** After embla's own listener (window is last to hear it): on fast screens each frame follows, not each 60 Hz step. */
        const onMove = (event: Event) => {
            if (!dragHandler.pointerDown()) return;
            const step = target.get() - location.get();
            if (step === 0) return;
            heading = Math.sign(step);
            moved += step;
            previousLocation.set(target);
            location.set(target);
            /** Summed movement, not the position: a looping track jumps by its whole length. */
            samples.push({ t: event.timeStamp, at: moved });
            if (samples.length > 32) samples.shift();
        };
        const onUp = () => {
            const speed = releaseSpeed(samples, performance.now());
            if (api.selectedScrollSnap() === startIndex) {
                const turn = turnFor(moved, speed, engine.containerRect.width);
                if (turn === 1) api.scrollNext();
                else if (turn === -1) api.scrollPrev();
            }
            if (speed === 0) return;
            /** One step at the hand's speed seeds the settle, so a flick carries on instead of restarting from rest. */
            const goal = target.get();
            const settle = { duration, friction };
            target.set(location.get() + speed);
            setFriction(1);
            setDuration(1);
            scrollBody.seek();
            target.set(goal);
            setDuration(settle.duration);
            setFriction(settle.friction);
        };

        api.on("pointerDown", onDown).on("pointerUp", onUp);
        window.addEventListener("mousemove", onMove, { passive: true });
        window.addEventListener("touchmove", onMove, { passive: true });
        unpatch = () => {
            scrollBody.useDuration = setDuration;
            scrollBody.useFriction = setFriction;
            scrollBody.direction = direction;
            api.off("pointerDown", onDown).off("pointerUp", onUp);
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("touchmove", onMove);
            unpatch = () => undefined;
        };
    };

    patch();
    api.on("reInit", patch);
    return () => {
        api.off("reInit", patch);
        unpatch();
    };
}

/**
 * Loads the pictures of the slides beside the one in view. `loading="lazy"` waits until a slide is
 * already inside the clipped viewport, so a first drag would pull in an empty slide.
 */
export function warmNeighbours(api: CarouselApi): void {
    const slides = api.slideNodes();
    const at = api.selectedScrollSnap();
    for (const step of [-1, 1]) {
        const slide = slides[(at + step + slides.length) % slides.length];
        for (const image of slide?.querySelectorAll<HTMLImageElement>('img[loading="lazy"]') ?? []) image.loading = "eager";
    }
}
