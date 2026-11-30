"use client";

import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from "react";

/**
 * The editor's live regions: one polite (saves, moves, inserts) and one assertive (the lock was
 * taken). `announce(text)` clears the region first and writes on the next frame, so the same
 * sentence twice in a row is still read out.
 */
type Announce = (text: string, options?: { urgent?: boolean }) => void;

const AnnounceContext = createContext<Announce>(() => undefined);

export function Announcer({ children }: { children: ReactNode }) {
    const [polite, setPolite] = useState("");
    const [assertive, setAssertive] = useState("");
    const frame = useRef(0);

    const announce = useCallback<Announce>((text, options) => {
        const set = options?.urgent ? setAssertive : setPolite;
        set("");
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => set(text));
    }, []);

    return (
        <AnnounceContext.Provider value={announce}>
            {children}
            <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="composer-live">
                {polite}
            </div>
            <div className="sr-only" aria-live="assertive" aria-atomic="true">
                {assertive}
            </div>
        </AnnounceContext.Provider>
    );
}

/** Speaks a sentence to screen readers (polite by default). */
export function useAnnounce(): Announce {
    return useContext(AnnounceContext);
}
