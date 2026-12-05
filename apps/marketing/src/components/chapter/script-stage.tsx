"use client";

import { type HTMLAttributes, type ReactNode, useEffect, useRef } from "react";

import { REDUCED_MOTION_QUERY, saveDataRequested } from "#/hero/motion-gate";
import type { ScriptBeat } from "#/lib/in-view-script";

interface ScriptStageProps extends HTMLAttributes<HTMLDivElement> {
    /** The script's beat table (ascending, ≤ 5 s); `[]` renders a still stage. */
    beats: readonly ScriptBeat[];
    /** A beat at which the stylesheet reorders `[data-flip]` children; they glide there (`#/lib/flip`). */
    flipOn?: string;
    children: ReactNode;
}

/**
 * The client island that runs one product shot's script (`#/lib/in-view-script`): a plain `<div>`
 * that is the script's state root. Its children stay server-rendered; only this wrapper hydrates,
 * and it carries nothing but the beat table. The clock is its own chunk, fetched after hydration,
 * so it never weighs on first-load JS, and it is never fetched under reduced motion or Save-Data
 * (the hero's gate): there the CSS already shows the final state, and Save-Data marks
 * `<html data-save-data>` for it, as the hero does. The server render has no `data-seen`, so the no-JS view is the shot's
 * calm first state.
 *
 * With `flipOn`, the FLIP helper comes in the same deferred fetch and listens before the clock
 * starts, so the reorder beat always finds it ready.
 */
export function ScriptStage({ beats, flipOn, children, ...props }: ScriptStageProps) {
    const root = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const stage = root.current;
        if (stage === null || beats.length === 0) return;
        if (matchMedia(REDUCED_MOTION_QUERY).matches) return;
        if (saveDataRequested()) {
            document.documentElement.setAttribute("data-save-data", "");
            return;
        }
        const disposers: (() => void)[] = [];
        let cancelled = false;
        void Promise.all([import("#/lib/in-view-script"), flipOn === undefined ? undefined : import("#/lib/flip")]).then(
            ([{ playInView }, flip]) => {
                if (cancelled) return;
                if (flip !== undefined && flipOn !== undefined) disposers.push(flip.flipOnBeat(stage, flipOn));
                disposers.push(playInView(stage, beats));
            },
        );
        return () => {
            cancelled = true;
            for (const dispose of disposers) dispose();
        };
    }, [beats, flipOn]);
    return (
        <div ref={root} data-script="" {...props}>
            {children}
        </div>
    );
}
