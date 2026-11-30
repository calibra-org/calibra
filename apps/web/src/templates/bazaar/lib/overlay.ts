"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * Overlay lifecycle helpers the bazaar's Base UI roots (`Sheet`, `Dialog`, the search overlay) use
 * internally, so the enter AND exit animation play whatever a call site does:
 *
 * - a root that mounts already open (lazy `next/dynamic` sheets, payload overlays) still animates in;
 * - a root whose content comes from transient state keeps that content through its exit.
 *
 * Call sites drive overlays with `useOverlay` (`ui/overlay.ts`); these are the primitives' safety net.
 * The operator panels carry the same helpers in `@calibra/panel-kit` (`lib/motion.ts`); `apps/web`
 * may not import that package, so the storefront keeps its own copy.
 */

/**
 * Hand back `value` while `open` is true and the last open value once it turns false, so a closing
 * overlay keeps showing what it was opened for instead of going blank mid-animation.
 */
export function useFrozenWhileClosing<T>(value: T, open: boolean): T {
    const frozen = useRef(value);
    /* oxlint-disable react/refs -- deliberate render-phase capture + read: the ref mirrors the last open frame's value so the exit animation keeps it */
    if (open) frozen.current = value;
    return open ? value : frozen.current;
    /* oxlint-enable react/refs */
}

const subscribeNever = () => () => undefined;

/** `false` during SSR and hydration, `true` for a render that happens purely on the client. */
function useIsClientRender(): boolean {
    return useSyncExternalStore(
        subscribeNever,
        () => true,
        () => false,
    );
}

/**
 * Make a root that mounts already open still play its enter animation.
 *
 * Base UI only applies `data-starting-style` when `open` flips to true on a mounted root, so a sheet
 * that is first rendered with `open` (the deliver-to and search overlays load their code on the first
 * tap, then mount open) appears at full opacity on its first frame. On a client-side mount with
 * `open === true` this reports `false` for the first commit and the real value one frame later, which
 * Base UI then animates like any other open. Hydration is exempt: server markup is never re-animated.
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
