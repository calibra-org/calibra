"use client";

import { type HTMLAttributes, type ReactNode, useEffect, useRef } from "react";

import type { ScriptBeat } from "#/lib/in-view-script";

interface ScriptStageProps extends HTMLAttributes<HTMLDivElement> {
    /** The script's beat table (ascending, ≤ 5 s); `[]` renders a still stage. */
    beats: readonly ScriptBeat[];
    children: ReactNode;
}

/**
 * The client island that runs one product shot's script (`#/lib/in-view-script`): a plain `<div>`
 * that is the script's state root. Its children stay server-rendered; only this wrapper hydrates,
 * and it carries nothing but the beat table. The clock is its own chunk, fetched after hydration,
 * so it never weighs on first-load JS. The server render has no `data-seen`, so the no-JS view
 * is the shot's calm first state; reduced motion and Save-Data get the final state from CSS.
 */
export function ScriptStage({ beats, children, ...props }: ScriptStageProps) {
    const root = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const stage = root.current;
        if (stage === null || beats.length === 0) return;
        let dispose: (() => void) | undefined;
        let cancelled = false;
        void import("#/lib/in-view-script").then(({ playInView }) => {
            if (!cancelled) dispose = playInView(stage, beats);
        });
        return () => {
            cancelled = true;
            dispose?.();
        };
    }, [beats]);
    return (
        <div ref={root} data-script="" {...props}>
            {children}
        </div>
    );
}
