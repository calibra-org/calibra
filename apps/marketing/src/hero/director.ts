/**
 * The hero director (PLAN §3.2, §4 P3; craft §3.4): plays the «ولتا» story once, holds the
 * final frame, and pauses, resumes and replays on request. Vanilla and dependency-free, loaded by
 * `hero-control.tsx` as its own chunk at idle time, so it never weighs on first load.
 *
 * It owns two attributes on the frame root (`[data-hero]`) and nothing else: `data-step`, which
 * `stage.css` turns into every visual state and transition, and `data-paused`. The two things CSS
 * cannot do are roll a digit column by column and count a figure up through values the markup does
 * not hold, so the counters (the rolls at S1b, S3, S6; the revenue's count at S3) are WAAPI
 * animations started here on top of the state CSS already shows.
 *
 * Clock rule: the E-beats are CSS, timed from first paint. The S-beats are timed from here, and S1
 * fires at `max(start, 3200 ms after navigation)`, so the calm dashboard has always finished fading
 * in (E3) and its shine has parked before anything happens. The director starts at idle time and
 * only once ≥ 35% of the frame is visible (the top bar and the KPI row, where S1 and S3 play).
 */

/** One beat: the `data-step` it sets and when, in ms on the story clock (S1 = 3200). */
export interface Beat {
    readonly step: string;
    readonly at: number;
}

/** When S1 fires on the story clock: 3200 ms after navigation at the earliest. */
export const S1_AT = 3200;

/** The full story (§3.2 table), from 1024px up. `end` is the hold: the control offers a replay. */
export const BEATS: readonly Beat[] = [
    { step: "s1", at: 3200 },
    { step: "s1b", at: 3500 },
    { step: "s2", at: 3900 },
    { step: "s3", at: 4400 },
    { step: "s3b", at: 5300 },
    { step: "s4", at: 5800 },
    { step: "s5", at: 7000 },
    { step: "s5b", at: 7200 },
    { step: "s5c", at: 7800 },
    { step: "s5d", at: 8100 },
    { step: "s6", at: 9000 },
    { step: "end", at: 9600 },
];

/**
 * Below 1024px (§3.2): S1–S3, the toast's exit, then the hold once it has gone (S3b + its 300 ms).
 * The stylesheet keeps S4–S6 off at these widths whatever the step says, so `end` is safe here.
 */
export const SHORT_BEATS: readonly Beat[] = [...BEATS.slice(0, 5), { step: "end", at: 5600 }];

/** A replay rewinds to the calm dashboard and gives it this long before S1 lands again. */
export const REPLAY_LEAD = 800;

/** Start once this much of the frame is visible; pause below the second threshold. */
const START_RATIO = 0.35;
const PAUSE_RATIO = 0.1;

/** The digit rolls (craft §3.4: 8px, the admin's ease-out, least significant column first). */
const ROLL_DISTANCE = 8;
const ROLL_STAGGER = 60;
const ROLL_EASE = "cubic-bezier(0.215, 0.61, 0.355, 1)";
const ROLL_MS: Readonly<Record<string, number>> = { s1b: 250, s3: 600, s6: 600 };
/**
 * While a column rolls its cell fades out at the top and bottom edge, so the 8px travel leaves and
 * arrives through a soft window instead of a hard cut (`.hx-roll` clips it to its line box). Only
 * while the roll runs: a digit at rest is never faded.
 */
const ROLL_MASK = "linear-gradient(to bottom, transparent 0, #000 22%, #000 78%, transparent 100%)";

/** The revenue's count (craft §3.4 S3): six text steps over the beat's 900ms. */
const COUNT_MS = 900;

/** What the control shows: the story running, paused by the visitor, or held at its end. */
export type Phase = "playing" | "paused" | "done";

export interface Director {
    /** Pause while playing, resume while paused, replay once done. */
    toggle(): void;
    /**
     * The visitor took over (they opened another page in the frame): stop the story, rewind the frame
     * to the calm dashboard without a transition and hold there, offering a replay.
     */
    reset(): void;
    /** Disconnects observers and timers; the frame keeps whatever state it shows. */
    destroy(): void;
}

/**
 * The story's own motion: CSS transitions and the WAAPI rolls. CSS animations (the entrance, the
 * shine) belong to the stylesheet, and neither a pause nor a replay touches them.
 */
function rewindable(animation: Animation): boolean {
    return !("animationName" in animation);
}

/**
 * Rolls each digit column whose beat flips at `step`: the outgoing digit leaves by 8px and the
 * incoming one arrives from the other side, upward when the figure grows and downward when it shrinks
 * (the queue's ۱۲ → ۱۱ at S6). The stylesheet already shows the new digit; `fill: backwards` holds
 * the old one through each column's stagger, and when the animations end there is nothing to undo.
 */
function roll(root: HTMLElement, step: string): void {
    const duration = ROLL_MS[step];
    if (duration === undefined) return;
    for (const column of root.querySelectorAll<HTMLElement>(".hx-roll[data-beat]")) {
        const [from, to] = (column.dataset.beat ?? "").split("-");
        const sign = from === step ? 1 : to === step ? -1 : 0;
        if (sign === 0) continue;
        const columns = [...(column.parentElement?.querySelectorAll(":scope > .hx-roll") ?? [])];
        const delay = (columns.length - 1 - columns.indexOf(column)) * ROLL_STAGGER;
        const before = column.querySelector<HTMLElement>('[data-v="before"]');
        const after = column.querySelector<HTMLElement>('[data-v="after"]');
        if (before === null || after === null) continue;
        const [leaving, arriving] = sign > 0 ? [before, after] : [after, before];
        const timing: KeyframeAnimationOptions = { duration, delay, easing: ROLL_EASE, fill: "backwards" };
        column.animate([{ maskImage: ROLL_MASK }, { maskImage: ROLL_MASK }], { duration, delay });
        leaving.animate(
            [
                { opacity: 1, translate: "0 0" },
                { opacity: 0, translate: `0 ${-sign * ROLL_DISTANCE}px` },
            ],
            timing,
        );
        arriving.animate(
            [
                { opacity: 0, translate: `0 ${sign * ROLL_DISTANCE}px` },
                { opacity: 1, translate: "0 0" },
            ],
            timing,
        );
    }
}

/** Shown only while the animation's progress sits in `[from, to)` (offsets 0–1), hidden otherwise. */
function shownBetween(from: number, to: number): Keyframe[] {
    return [
        { opacity: 0, offset: 0 },
        { opacity: 0, offset: from },
        { opacity: 1, offset: from },
        { opacity: 1, offset: to },
        { opacity: 0, offset: to },
        { opacity: 0, offset: 1 },
    ];
}

/**
 * Counts each `.hx-count` figure whose beat turns on at `step` through its `data-count` steps: the
 * old figure holds for the first sixth, each step in between shows for a sixth, and the stylesheet's
 * own `after` (the last step) is left showing at the end. The steps in between are stacked into the
 * same cell for the run and removed when it ends or is cancelled (a replay), so the markup at rest
 * is the server's. Vazirmatn's tabular ۴ is a pixel wider than its other digits, so the box keeps
 * its resting width for the run and a step in between centres in it rather than widening it (the
 * unit after the figure never moves). Being WAAPI, a pause freezes the count with everything else.
 */
function count(root: HTMLElement, step: string): void {
    for (const box of root.querySelectorAll<HTMLElement>(`.hx-count[data-beat="${step}"]`)) {
        const before = box.querySelector<HTMLElement>('[data-v="before"]');
        const after = box.querySelector<HTMLElement>('[data-v="after"]');
        const values = (box.dataset.count ?? "").split(" ").filter(Boolean);
        if (before === null || after === null || values.length < 2) continue;
        const slice = 1 / values.length;
        const timing: KeyframeAnimationOptions = { duration: COUNT_MS, easing: "linear" };
        before.animate(shownBetween(0, slice), timing);
        after.animate([{ opacity: 0 }, { opacity: 0 }], timing);
        const between = values.slice(0, -1);
        let pending = between.length;
        box.style.inlineSize = getComputedStyle(box).inlineSize;
        between.forEach((value, index) => {
            const frame = document.createElement("span");
            frame.textContent = value;
            frame.style.opacity = "0";
            frame.style.justifySelf = "center";
            box.append(frame);
            const remove = () => {
                frame.remove();
                pending -= 1;
                if (pending === 0) box.style.inlineSize = "";
            };
            frame.animate(shownBetween((index + 1) * slice, (index + 2) * slice), timing).finished.then(remove, remove);
        });
    }
}

/**
 * Drives the frame `root`. `beats` picks the full or the short story (re-read on replay, so a
 * rotated tablet replays the story that fits it); `onPhase` hears every change of phase.
 */
export function createDirector(
    root: HTMLElement,
    onPhase: (phase: Phase) => void,
    beats: () => readonly Beat[] = () => BEATS,
): Director {
    /** Why the clock is stopped right now; it runs only when this is empty and the story has started. */
    const holds = new Set<"visitor" | "hidden" | "offscreen">();
    let table = beats();
    let started = false;
    let done = root.dataset.step === "end";
    let next = 0;
    let position = 0;
    let since = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Animations the visitor's pause froze mid-flight; only these resume (a finished one would restart). */
    let frozen: Animation[] = [];

    const running = () => started && !done && holds.size === 0;

    function publish() {
        onPhase(done ? "done" : holds.has("visitor") ? "paused" : "playing");
    }

    function schedule() {
        clearTimeout(timer);
        if (!running()) return;
        const beat = table[next];
        if (beat === undefined) return;
        since = performance.now();
        timer = setTimeout(fire, Math.max(0, beat.at - position));
    }

    function fire() {
        const beat = table[next];
        if (beat === undefined) return;
        position = beat.at;
        next += 1;
        root.dataset.step = beat.step;
        roll(root, beat.step);
        count(root, beat.step);
        if (beat.step === "end") {
            done = true;
            publish();
            return;
        }
        schedule();
    }

    /**
     * Stops the clock where it is and freezes the story's motion in flight (transitions and rolls).
     * The entrance keyframes run on: they end by 2.7s, inside WCAG 2.2.2's five seconds, and a pause
     * pressed during them must not leave the frame frozen half faded in.
     */
    function hold(reason: "visitor" | "hidden" | "offscreen") {
        const wasRunning = running();
        holds.add(reason);
        if (!wasRunning) return;
        clearTimeout(timer);
        position += performance.now() - since;
        root.dataset.paused = "";
        frozen = root
            .getAnimations({ subtree: true })
            .filter((animation) => rewindable(animation) && animation.playState === "running");
        for (const animation of frozen) animation.pause();
    }

    function release(reason: "visitor" | "hidden" | "offscreen") {
        holds.delete(reason);
        if (!running()) return;
        delete root.dataset.paused;
        for (const animation of frozen) animation.play();
        frozen = [];
        schedule();
    }

    /**
     * Back to the calm dashboard without a single transition (`data-step="rewind"` switches them off)
     * and the clock cleared. Unlike a pause, nothing in flight is kept.
     */
    function rewind() {
        for (const animation of root.getAnimations({ subtree: true })) {
            if (rewindable(animation)) animation.cancel();
        }
        root.dataset.step = "rewind";
        root.getBoundingClientRect();
        delete root.dataset.step;
        delete root.dataset.paused;
        clearTimeout(timer);
        frozen = [];
        holds.delete("visitor");
    }

    /**
     * Back to the calm dashboard, then S1 again after {@link REPLAY_LEAD}. Announced on the frame
     * (`hero:replay`), so the page switcher brings the dashboard back first.
     */
    function replay() {
        root.dispatchEvent(new Event("hero:replay"));
        rewind();
        table = beats();
        next = 0;
        position = S1_AT - REPLAY_LEAD;
        done = false;
        publish();
        schedule();
    }

    function start() {
        if (started || done) return;
        started = true;
        position = Math.min(performance.now(), S1_AT);
        schedule();
    }

    const observer = new IntersectionObserver(
        ([entry]) => {
            if (entry === undefined) return;
            if (entry.intersectionRatio >= START_RATIO) start();
            if (entry.intersectionRatio < PAUSE_RATIO) hold("offscreen");
            else release("offscreen");
        },
        { threshold: [0, PAUSE_RATIO, START_RATIO] },
    );
    observer.observe(root);

    function onVisibility() {
        if (document.visibilityState === "hidden") hold("hidden");
        else release("hidden");
    }
    document.addEventListener("visibilitychange", onVisibility);

    publish();

    return {
        toggle() {
            if (done) replay();
            else if (holds.has("visitor")) release("visitor");
            else hold("visitor");
            publish();
        },
        reset() {
            rewind();
            started = true;
            done = true;
            publish();
        },
        destroy() {
            clearTimeout(timer);
            observer.disconnect();
            document.removeEventListener("visibilitychange", onVisibility);
        },
    };
}
