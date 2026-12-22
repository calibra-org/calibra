/** How long after the last touch of the page a person still counts as being at it. */
const AWAY_AFTER_MS = 60_000;

const INPUTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;

/** Whether someone is looking at this tab right now. */
export interface Attention {
    get: () => boolean;
    subscribe: (listener: () => void) => () => void;
}

/**
 * Focus alone is not attention: a dashboard left open on a shop's counter stays focused all day. A
 * person is here while the tab is visible and focused and was touched in the last minute.
 */
export function createAttention(win: Window = window): Attention {
    const listeners = new Set<() => void>();
    let lastInput = Date.now();
    let timer: number | null = null;
    let here = false;

    function present(): boolean {
        return win.document.visibilityState === "visible" && win.document.hasFocus() && Date.now() - lastInput < AWAY_AFTER_MS;
    }

    function update(): void {
        if (timer === null && listeners.size > 0 && present()) {
            timer = win.setTimeout(
                () => {
                    timer = null;
                    update();
                },
                lastInput + AWAY_AFTER_MS - Date.now() + 50,
            );
        }
        const next = present();
        if (next === here) return;
        here = next;
        for (const listener of listeners) listener();
    }

    function onInput(): void {
        lastInput = Date.now();
        if (!here) update();
    }

    /** Coming back to the tab is as good as touching it. */
    function onReturn(): void {
        onInput();
        update();
    }

    function start(): void {
        for (const type of INPUTS) win.addEventListener(type, onInput, { passive: true, capture: true });
        win.addEventListener("focus", onReturn);
        win.addEventListener("blur", update);
        win.document.addEventListener("visibilitychange", onReturn);
        update();
    }

    function stop(): void {
        for (const type of INPUTS) win.removeEventListener(type, onInput, { capture: true });
        win.removeEventListener("focus", onReturn);
        win.removeEventListener("blur", update);
        win.document.removeEventListener("visibilitychange", onReturn);
        if (timer !== null) win.clearTimeout(timer);
        timer = null;
    }

    return {
        get: () => here,
        subscribe: (listener) => {
            listeners.add(listener);
            if (listeners.size === 1) start();
            return () => {
                listeners.delete(listener);
                if (listeners.size === 0) stop();
            };
        },
    };
}
