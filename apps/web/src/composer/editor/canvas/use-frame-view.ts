"use client";

import { useEffect, useState } from "react";

import type { LockedRect, SectionRect } from "../protocol";
import { useEditorStore } from "../state/context";

/**
 * What the canvas overlay needs from the frame: the section and locked-area boxes (reported by the
 * frame agent through the protocol, in the frame's document coordinates, only when they change) and
 * the frame's content locale. Scrolling is NOT React state: {@link FrameScroll} is read straight off
 * the same-origin frame window inside its own scroll event, and the overlay moves its chrome with a
 * transform in that same event, so scrolling the canvas re-renders nothing. `onFrameWindow` lets
 * callers hook the frame's window (keyboard shortcuts) each time a new document loads.
 */
export interface FrameView {
    ready: boolean;
    locale: string | null;
    sections: SectionRect[];
    locked: LockedRect[];
}

/** The frame's scroll offset and viewport, plus the page header's box in frame-viewport pixels (it is sticky). */
export interface ScrollSnapshot {
    x: number;
    y: number;
    height: number;
    header: { top: number; bottom: number; left: number; right: number } | null;
}

export interface FrameScroll {
    get(): ScrollSnapshot;
    /** Called synchronously in the frame's scroll / resize events (and when a new document attaches). */
    subscribe(listener: () => void): () => void;
}

const EMPTY: FrameView = { ready: false, locale: null, sections: [], locked: [] };
const ORIGIN: ScrollSnapshot = { x: 0, y: 0, height: 0, header: null };

function createScroll(): FrameScroll & { set(next: ScrollSnapshot): void } {
    let current = ORIGIN;
    const listeners = new Set<() => void>();
    return {
        get: () => current,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        set(next) {
            current = next;
            for (const listener of listeners) listener();
        },
    };
}

function snapshot(win: Window): ScrollSnapshot {
    const header = win.document.querySelector("body header")?.getBoundingClientRect();
    return {
        x: win.scrollX,
        y: win.scrollY,
        height: win.innerHeight,
        header:
            header && header.height > 0
                ? { top: header.top, bottom: header.bottom, left: header.left, right: header.right }
                : null,
    };
}

export function useFrameView(
    frame: HTMLIFrameElement | null,
    onFrameWindow?: (win: Window) => () => void,
): FrameView & { scroll: FrameScroll } {
    const store = useEditorStore();
    const [scroll] = useState(createScroll);
    /** The view belongs to one frame element: a new one (another page) starts empty until it reports. */
    const [view, setView] = useState<FrameView & { frame: HTMLIFrameElement | null }>({ ...EMPTY, frame: null });

    useEffect(() => {
        let detach: (() => void) | null = null;
        const attach = () => {
            detach?.();
            const win = frame?.contentWindow;
            if (!win) return;
            const onScroll = () => scroll.set(snapshot(win));
            win.addEventListener("scroll", onScroll, { passive: true });
            win.addEventListener("resize", onScroll);
            const extra = onFrameWindow?.(win);
            onScroll();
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
            if (win) scroll.set(snapshot(win));
        });
        const offLocked = store.frame.on("locked", (message) => setView((current) => ({ ...current, locked: message.locked })));
        return () => {
            offReady();
            offRects();
            offLocked();
            detach?.();
        };
    }, [frame, store, onFrameWindow, scroll]);

    const current = view.frame === frame && frame !== null ? view : EMPTY;
    return { ...current, scroll };
}
