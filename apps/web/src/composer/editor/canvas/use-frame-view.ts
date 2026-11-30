"use client";

import { useEffect, useState } from "react";

import type { LockedRect, SectionRect } from "../protocol";
import { useEditorStore } from "../state/context";

/**
 * What the canvas overlay needs from the frame: the section and locked-area boxes (reported by the
 * frame agent through the protocol), the frame's scroll offset and viewport height (read straight
 * off the same-origin frame window on every scroll, so the chrome moves in the same frame as the
 * page), and the frame's content locale. `onFrameWindow` lets callers hook the frame's window
 * (keyboard shortcuts) each time a new document loads.
 */
export interface FrameView {
    ready: boolean;
    locale: string | null;
    sections: SectionRect[];
    locked: LockedRect[];
    scrollX: number;
    scrollY: number;
    height: number;
}

const EMPTY: FrameView = { ready: false, locale: null, sections: [], locked: [], scrollX: 0, scrollY: 0, height: 0 };

export function useFrameView(frame: HTMLIFrameElement | null, onFrameWindow?: (win: Window) => () => void): FrameView {
    const store = useEditorStore();
    /** The view belongs to one frame element: a new one (another page) starts empty until it reports. */
    const [view, setView] = useState<FrameView & { frame: HTMLIFrameElement | null }>({ ...EMPTY, frame: null });

    useEffect(() => {
        let detach: (() => void) | null = null;
        const measure = (win: Window) =>
            setView((current) => ({ ...current, scrollX: win.scrollX, scrollY: win.scrollY, height: win.innerHeight }));
        const attach = () => {
            detach?.();
            const win = frame?.contentWindow;
            if (!win) return;
            const onScroll = () => measure(win);
            win.addEventListener("scroll", onScroll, { passive: true });
            win.addEventListener("resize", onScroll);
            const extra = onFrameWindow?.(win);
            measure(win);
            detach = () => {
                win.removeEventListener("scroll", onScroll);
                win.removeEventListener("resize", onScroll);
                extra?.();
            };
        };
        const offReady = store.frame.on("ready", (message) => {
            setView((current) => ({
                ...current,
                frame,
                ready: true,
                locale: message.locale,
                sections: message.sections,
                locked: message.locked ?? [],
            }));
            attach();
        });
        const offRects = store.frame.on("rects", (message) => {
            setView((current) => ({ ...current, sections: message.sections, locked: message.locked ?? current.locked }));
            const win = frame?.contentWindow;
            if (win) measure(win);
        });
        return () => {
            offReady();
            offRects();
            detach?.();
        };
    }, [frame, store, onFrameWindow]);

    return view.frame === frame && frame !== null ? view : EMPTY;
}
