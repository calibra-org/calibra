/**
 * The state machine behind `useOverlay` (`ui/overlay.ts`): an overlay's requested state (`open`) is
 * kept apart from its payload — what it shows — so closing never blanks the content mid-animation.
 *
 * - `open(payload)` shows the overlay with that payload. Opening from closed (including mid-exit)
 *   starts a new session: `session` bumps, so content keyed with it starts fresh.
 * - `close()` only flips `open`; the payload stays for the whole exit animation.
 * - `settled(false)` (Base UI's `onOpenChangeComplete(false)`, fired after the exit animation)
 *   releases the payload, so the overlay can unmount. A stale `settled(false)` that lands after a
 *   reopen is ignored.
 */
export interface OverlayState<T> {
    /** Whether the overlay is requested open. */
    open: boolean;
    /** What the overlay shows: set while open AND while it animates out; `null` once settled closed. */
    payload: T | null;
    /** One per opening; key the overlay's content with it so each opening starts fresh. */
    session: number;
}

export type OverlayAction<T> = { type: "open"; payload: T } | { type: "close" } | { type: "settled"; open: boolean };

export function initialOverlayState<T>(): OverlayState<T> {
    return { open: false, payload: null, session: 0 };
}

export function overlayReducer<T>(state: OverlayState<T>, action: OverlayAction<T>): OverlayState<T> {
    if (action.type === "open") {
        if (state.open && Object.is(state.payload, action.payload)) return state;
        return { open: true, payload: action.payload, session: state.session + 1 };
    }
    if (action.type === "close") return state.open ? { ...state, open: false } : state;
    if (action.open || state.open || state.payload === null) return state;
    return { ...state, payload: null };
}
