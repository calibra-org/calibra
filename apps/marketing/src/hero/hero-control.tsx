"use client";

import { useEffect, useRef, useState } from "react";

import { Pause, Play, RotateCcw } from "#/icons";

import type { Director, Phase } from "./director";
import { motionGate, SHORT_STORY_QUERY } from "./motion-gate";

/** The control's copy, passed in by the server frame (no intl provider ships to the browser). */
export interface HeroControlLabels {
    /** What the control acts on, read after the action: «انیمیشن پنل نمونه». */
    label: string;
    pause: string;
    resume: string;
    replay: string;
}

/** `requestIdleCallback` with its 1200 ms deadline (§3.2); a plain timeout where the browser lacks it. */
function whenIdle(run: () => void): () => void {
    if (typeof requestIdleCallback === "function") {
        const handle = requestIdleCallback(run, { timeout: 1200 });
        return () => cancelIdleCallback(handle);
    }
    const handle = setTimeout(run, 1200);
    return () => clearTimeout(handle);
}

/**
 * The hero's pause / resume / replay pill (PLAN §3.2, WCAG 2.2.2): a 32px ghost pill at the end of
 * the caption row, outside the `inert` frame, with a visible label. It server-renders disabled
 * (nothing to control without JS); at idle time it checks the motion gate, loads the director as its
 * own chunk and hands it the frame.
 *
 * It is a plain button whose label names what a press does next: «توقف» while the story plays,
 * «ادامه» while it is paused, «پخش دوباره» once it holds. The label carries the state, so there is
 * no `aria-pressed`: a toggle whose name also changes would announce «ادامه …, pressed», and
 * "pressed" would contradict the name (the APG toggle-button rule; P2's frame doc made the same call
 * and PLAN §3.2's "`aria-pressed`" is set aside for it). Its accessible name starts with the visible
 * label and adds what it acts on («توقف انیمیشن پنل نمونه»), so a voice command for the visible word
 * finds it (WCAG 2.5.3).
 *
 * Under reduced motion or Save-Data the stylesheet hides it (keeping its row, so nothing shifts) and
 * the director is never fetched.
 */
export function HeroControl({ labels }: { labels: HeroControlLabels }) {
    const director = useRef<Director | null>(null);
    const [phase, setPhase] = useState<Phase | "waiting">("waiting");

    useEffect(() => {
        let cancelled = false;
        const cancelIdle = whenIdle(() => {
            if (motionGate() === "still") return;
            const root = document.querySelector<HTMLElement>("[data-hero]");
            if (root === null) return;
            void import("./director").then(({ BEATS, SHORT_BEATS, createDirector }) => {
                if (cancelled) return;
                director.current = createDirector(root, setPhase, () =>
                    matchMedia(SHORT_STORY_QUERY).matches ? SHORT_BEATS : BEATS,
                );
                if (root.dataset.explored !== undefined) director.current.reset();
            });
        });
        /** The visitor opened another page in the frame (`hero-nav.tsx`): the story stops and offers a replay. */
        const root = document.querySelector<HTMLElement>("[data-hero]");
        const onExplore = () => director.current?.reset();
        root?.addEventListener("hero:explore", onExplore);
        return () => {
            cancelled = true;
            cancelIdle();
            root?.removeEventListener("hero:explore", onExplore);
            director.current?.destroy();
        };
    }, []);

    const action = phase === "paused" ? labels.resume : phase === "done" ? labels.replay : labels.pause;
    const Icon = phase === "paused" ? Play : phase === "done" ? RotateCcw : Pause;
    return (
        <button
            type="button"
            disabled={phase === "waiting"}
            data-hero-control=""
            aria-label={`${action} ${labels.label}`}
            onClick={() => director.current?.toggle()}
            className="mk-focus-ring inline-flex h-8 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full px-3 text-mk-caption text-muted-foreground transition-[background-color,color,scale] duration-(--mk-hover-out) ease-mk-hover active:scale-[.97] active:duration-(--mk-hover-in) disabled:cursor-default disabled:opacity-60 motion-reduce:transition-none mk-hover:bg-accent mk-hover:text-foreground mk-hover:duration-(--mk-hover-in)"
        >
            <Icon className={phase === "done" ? "size-3.5 rtl:-scale-x-100" : "size-3.5"} aria-hidden="true" />
            {action}
        </button>
    );
}
