"use client";

import { useMemo, useReducer } from "react";

import { initialOverlayState, type OverlayAction, overlayReducer, type OverlayState } from "../lib/overlay-state";

/** The props a `Sheet` / `Dialog` takes from an {@link OverlayController}: spread them on the root. */
export interface OverlayRootProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onOpenChangeComplete: (open: boolean) => void;
}

/** What {@link useOverlay} hands back. */
export interface OverlayController<T> {
    /** Whether the overlay is requested open. */
    isOpen: boolean;
    /**
     * What the overlay shows: the live payload while open, the SAME payload while it animates out,
     * `null` before the first opening and after the exit animation has finished. Render the overlay
     * only while it is non-null and derive its title, description and body from it.
     */
    payload: T | null;
    /** One per opening; key the content with it so each opening starts with a fresh form. */
    session: number;
    open: (payload: T) => void;
    close: () => void;
    /** `{ open, onOpenChange, onOpenChangeComplete }` for the `Sheet` / `Dialog` root. */
    props: OverlayRootProps;
}

/**
 * The one way to drive a bazaar overlay whose content depends on what it was opened for (which
 * alert, which address, which image). The payload is retained until Base UI reports the exit
 * animation done (`onOpenChangeComplete(false)`), so a closing overlay never goes blank or switches
 * its title; reopening mid-exit with another payload swaps cleanly. Pure rules: `lib/overlay-state.ts`.
 *
 * ```tsx
 * const alertSheet = useOverlay<AlertType>();
 * <Button onClick={() => alertSheet.open("price_drop")} />
 * {alertSheet.payload !== null ? (
 *     <Sheet {...alertSheet.props} title={titleFor(alertSheet.payload)}>
 *         <AlertForm key={alertSheet.session} type={alertSheet.payload} />
 *     </Sheet>
 * ) : null}
 * ```
 *
 * Never drive `open` from a nullable value you clear on close (`open={x !== null}` with content read
 * from `x`), and never mount an overlay as `{x ? <Sheet open … /> : null}`: both cut or blank the
 * exit animation. An overlay without a payload is a plain `useState(false)` passed as `open`.
 */
export function useOverlay<T>(): OverlayController<T> {
    const [state, dispatch] = useReducer(
        overlayReducer as (state: OverlayState<T>, action: OverlayAction<T>) => OverlayState<T>,
        undefined,
        initialOverlayState<T>,
    );
    const actions = useMemo(
        () => ({
            open: (payload: T) => dispatch({ type: "open", payload }),
            close: () => dispatch({ type: "close" }),
            onOpenChange: (next: boolean) => {
                if (!next) dispatch({ type: "close" });
            },
            onOpenChangeComplete: (open: boolean) => dispatch({ type: "settled", open }),
        }),
        [],
    );
    return useMemo(
        () => ({
            isOpen: state.open,
            payload: state.payload,
            session: state.session,
            open: actions.open,
            close: actions.close,
            props: {
                open: state.open,
                onOpenChange: actions.onOpenChange,
                onOpenChangeComplete: actions.onOpenChangeComplete,
            },
        }),
        [state, actions],
    );
}
