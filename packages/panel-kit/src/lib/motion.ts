"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * Hand back `value` while `open` is true and the last open value once it turns false.
 *
 * The call-site twin of {@link useFrozenChildren}: a view keeps its dialog mounted and drives `open`
 * from transient state (`editing !== null`), then reads the entity through this hook so the closing
 * dialog keeps showing the record it was opened for instead of going blank mid-animation.
 *
 * ```tsx
 * const shown = useFrozenWhileClosing(editing, editing !== null);
 * <TaxClassDialog open={editing !== null} taxClass={shown} onClose={() => setEditing(null)} />
 * ```
 */
export function useFrozenWhileClosing<T>(value: T, open: boolean): T {
    const frozen = useRef(value);
    /* oxlint-disable react/refs -- deliberate render-phase capture + read: the ref mirrors the last open frame's value so the exit animation keeps it */
    if (open) {
        frozen.current = value;
    }
    return open ? value : frozen.current;
    /* oxlint-enable react/refs */
}

const subscribeNever = () => () => undefined;

/**
 * `false` during SSR and while hydrating, `true` for a render that happens purely on the client.
 * Server markup is never re-animated, so hydration must render exactly what the server rendered.
 */
function useIsClientRender(): boolean {
    return useSyncExternalStore(
        subscribeNever,
        () => true,
        () => false,
    );
}

/**
 * Make a modal root that mounts already open still play its enter animation.
 *
 * Base UI only applies `data-starting-style` when `open` flips to true on an already-mounted root, so
 * `{editing ? <Dialog open … /> : null}` pops in at full opacity on its first frame. When a root mounts
 * on the client with `open === true`, this reports `false` for the first commit and flips to the real
 * value on the next animation frame, which Base UI then treats as an ordinary open.
 *
 * Hydration is exempt: a server-rendered open root (a deep-linked `?sheets=` layer) must hydrate open
 * or React reports a mismatch, and the page is already showing it anyway.
 */
export function useEnterAnimatedOpen(open: boolean | undefined): boolean | undefined {
    const isClientRender = useIsClientRender();
    const [deferring, setDeferring] = useState(() => open === true && isClientRender);
    useEffect(() => {
        if (!deferring) return;
        const frame = requestAnimationFrame(() => setDeferring(false));
        return () => cancelAnimationFrame(frame);
    }, [deferring]);
    return deferring ? false : open;
}
