import { useEffect, useLayoutEffect, useRef } from "react";

/** The key this hook keeps in `history.state`, beside Next's own. */
const KEY = "signupDepth";

const depthOf = (state: unknown): number => {
    const depth = state && typeof state === "object" ? (state as Record<string, unknown>)[KEY] : undefined;
    return typeof depth === "number" ? depth : 0;
};

/**
 * Lets the browser's back button undo the two answers that can be undone: from the code to the
 * number, and from the shop to its kind. Those steps add a history entry (same address); going back
 * past one calls `onBack`, forward again `onForward`. Steps that cannot be undone, such as a number
 * already verified, add none, so back leaves them alone.
 */
export function useStepHistory(step: string, onBack: () => void, onForward: () => void) {
    const depth = useRef(0);
    const last = useRef(step);
    /** Set while a step change comes from the browser's own buttons, which already moved the history. */
    const travelled = useRef(false);
    const handlers = useRef({ onBack, onForward });
    useEffect(() => {
        handlers.current = { onBack, onForward };
    });

    /** In the commit that shows the step: an entry pushed after the paint leaves a moment where back leaves the page. */
    useLayoutEffect(() => {
        const from = last.current;
        last.current = step;
        const wasTravel = travelled.current;
        travelled.current = false;
        if (wasTravel || from === step) return;
        if ((from === "phone" && step === "code") || (from === "kind" && step === "shop")) {
            depth.current += 1;
            window.history.pushState({ [KEY]: depth.current }, "");
        }
    }, [step]);

    useEffect(() => {
        depth.current = depthOf(window.history.state);
        const onPop = (event: PopStateEvent) => {
            const next = depthOf(event.state);
            const back = next < depth.current;
            depth.current = next;
            travelled.current = true;
            if (back) handlers.current.onBack();
            else handlers.current.onForward();
            /** A pop that changed no step must not silence the next real change. */
            window.setTimeout(() => {
                travelled.current = false;
            }, 0);
        };
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
    }, []);
}
