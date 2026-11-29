"use client";

import {
    createElement,
    Fragment,
    type ReactNode,
    startTransition,
    useEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";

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

/** What {@link useDialogTarget} hands back for one dialog driven by a nullable target. */
export interface DialogTarget<T> {
    /** True while a target is set. */
    open: boolean;
    /** The live target while open, the last one while the exit animation plays, `null` before the first open. */
    value: T | null;
    /** Changes once per opening; key the dialog's form with it so each open re-seeds its defaults. */
    key: number;
}

/**
 * Drive a dialog from a nullable "what is being edited" value without unmounting it on close.
 *
 * Rendering `{target !== null ? <EditDialog open … /> : null}` kills the exit animation (the root
 * vanishes the moment the target clears). Instead keep the dialog mounted once `value` is non-null,
 * pass `open`, and key it with `key`: the frozen value keeps the closing dialog's content on screen,
 * and the key still remounts the form on every new opening so stale edits never leak into the next.
 */
export function useDialogTarget<T>(target: T | null): DialogTarget<T> {
    const open = target !== null;
    const value = useFrozenWhileClosing(target, open);
    const generation = useRef(0);
    const wasOpen = useRef(false);
    /* oxlint-disable react/refs -- render-phase edge detection: the key must change in the same render the dialog opens */
    if (open && !wasOpen.current) generation.current += 1;
    wasOpen.current = open;
    const key = generation.current;
    /* oxlint-enable react/refs */
    return { open, value, key };
}

/** What {@link useOverlayTarget} hands back once a target has been set at least once. */
export interface OverlayTargetState<T> {
    /** True while a target is set. */
    open: boolean;
    /** The live target while open, the last one while the exit animation plays. */
    value: T;
    /**
     * React key for the overlay subtree: changes once per opening and whenever the (frozen) target's
     * identity changes while open, never when the overlay closes.
     */
    key: string;
}

/**
 * The hook behind {@link OverlayTarget}: `null` until the first opening, then the frozen target plus a
 * key derived ONLY from frozen state, so closing can never remount the overlay mid-exit.
 *
 * Prefer the component. Reach for the hook only when the key has to land somewhere the render prop
 * cannot wrap, and then put exactly this `key` on the overlay root, never one read from live state.
 */
export function useOverlayTarget<T>(target: T | null, identity?: (value: T) => string | number): OverlayTargetState<T> | null {
    const dialog = useDialogTarget(target);
    if (dialog.value === null) return null;
    const suffix = identity === undefined ? "" : String(identity(dialog.value));
    return { open: dialog.open, value: dialog.value, key: `${dialog.key}:${suffix}` };
}

export interface OverlayTargetProps<T> {
    /** What the overlay is about: a row, a request, `"new"`. `null` closes it. */
    target: T | null;
    /**
     * Stable id of a target. When it changes while the overlay is open (`plan:1` to `plan:2`) the
     * subtree remounts so forms re-seed. Omit it when a swap while open should keep the form state.
     */
    identity?: (value: T) => string | number;
    /** Renders the overlay root; pass `state.open` to it. `value` stays filled while the overlay closes. */
    children: (value: T, state: { open: boolean }) => ReactNode;
}

/**
 * The one way to mount an overlay (dialog, sheet, alert, confirm) driven by a nullable target.
 *
 * - Renders nothing until the target is first set, so idle pages pay nothing for the overlay.
 * - Stays mounted after the target clears, handing the render prop the last value so the closing
 *   overlay keeps its content through the exit animation.
 * - Owns the React key: it bumps once per opening (each open re-seeds form defaults) and follows
 *   `identity` of the FROZEN value, so the key can never come from live state that clears on close,
 *   which would remount the root and cut its exit animation short.
 *
 * ```tsx
 * <OverlayTarget target={editing}>
 *     {(row, { open }) => <TaxClassDialog open={open} taxClass={row} onClose={() => setEditing(null)} />}
 * </OverlayTarget>
 * ```
 */
export function OverlayTarget<T>({ target, identity, children }: OverlayTargetProps<T>): ReactNode {
    const overlay = useOverlayTarget(target, identity);
    if (overlay === null) return null;
    return createElement(Fragment, { key: overlay.key }, children(overlay.value, { open: overlay.open }));
}

/**
 * `false` for the render that opens an overlay, `true` from the next one on (and while it closes, so
 * the exit animation still shows the content). Gate heavy overlay content on it: the opening input
 * then commits only the shell (dialog, field, focus) and the content mounts in a transition right
 * after, landing during the enter animation instead of delaying the first frame. Mounted open, it is
 * `true` at once.
 */
export function useContentAfterOpen(open: boolean): boolean {
    const [ready, setReady] = useState(open);
    const [wasOpen, setWasOpen] = useState(open);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) setReady(false);
    }
    useEffect(() => {
        if (open && !ready) startTransition(() => setReady(true));
    }, [open, ready]);
    return ready;
}
