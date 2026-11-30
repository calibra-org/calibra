"use client";

import type { ThemeSettings } from "@calibra/composer";
import { useEffect, useRef } from "react";

import { bazaarThemeFromSettings } from "#/templates/bazaar/lib/tokens";

import { useEditor, useEditorStore } from "../../state/context";

/**
 * Each template's theme stylesheet (the same pure function its root layout renders), so the shell
 * can repaint the canvas the instant the theme changes, before the autosave and the server render
 * land. A template without an entry previews theme changes after the autosave only.
 */
const THEME_STYLESHEETS: Record<string, (theme: ThemeSettings) => string> = {
    bazaar: bazaarThemeFromSettings,
};

/**
 * How often a burst of theme changes (dragging the colour picker) repaints the canvas. Swapping the
 * theme restyles the whole page in the frame (tens of milliseconds on a long home page), on the same
 * thread as the picker: repainting the page at most ~12 times a second keeps the picker itself at
 * 60 fps, and the last value always lands.
 */
const BURST_MS = 80;

/**
 * Live theme preview, mounted for the whole editor session (not only while the panel is open, so
 * undo / redo of a theme step repaints too): whenever the draft theme changes it posts `theme { css }`
 * to the canvas frame, which swaps `<style id="shop-theme">`; a reloaded frame gets it again on
 * `ready`. The first change of a burst is sent at once, then at most one every {@link BURST_MS},
 * the latest. Colours, neutrals, corners and fonts repaint instantly; the logo and the shop name
 * follow the autosave's frame render.
 */
export function ThemeLiveSync() {
    const store = useEditorStore();
    const theme = useEditor((s) => s.doc.theme);
    const template = useEditor((s) => s.template);
    const last = useRef<string | null>(null);
    const latest = useRef(theme);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const sentAt = useRef(0);

    useEffect(() => {
        const render = THEME_STYLESHEETS[template];
        if (!render) return;
        latest.current = theme;
        if (last.current === null) {
            /** The frame already rendered the loaded draft's theme; only changes need sending. */
            last.current = render(theme);
            return;
        }
        const send = () => {
            timer.current = null;
            sentAt.current = performance.now();
            const css = render(latest.current);
            if (css === last.current) return;
            last.current = css;
            store.frame.send({ kind: "theme", css });
        };
        if (timer.current) return;
        const wait = sentAt.current + BURST_MS - performance.now();
        if (wait <= 0) send();
        else timer.current = setTimeout(send, wait);
    }, [store, template, theme]);

    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current);
        },
        [],
    );

    useEffect(
        () =>
            store.frame.on("ready", () => {
                if (last.current) store.frame.send({ kind: "theme", css: last.current });
            }),
        [store],
    );

    return null;
}
