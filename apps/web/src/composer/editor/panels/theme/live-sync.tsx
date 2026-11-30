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
 * Live theme preview, mounted for the whole editor session (not only while the panel is open, so
 * undo / redo of a theme step repaints too): whenever the draft theme changes it posts `theme { css }`
 * to the canvas frame, which swaps `<style id="shop-theme">`; a reloaded frame gets it again on
 * `ready`. Colours, neutrals, corners and fonts repaint instantly; the logo and the shop name follow
 * the autosave's frame refresh.
 */
export function ThemeLiveSync() {
    const store = useEditorStore();
    const theme = useEditor((s) => s.doc.theme);
    const template = useEditor((s) => s.template);
    const last = useRef<string | null>(null);

    useEffect(() => {
        const render = THEME_STYLESHEETS[template];
        if (!render) return;
        const css = render(theme);
        if (css === last.current) return;
        const first = last.current === null;
        last.current = css;
        /** The frame already rendered the loaded draft's theme; only changes need sending. */
        if (!first) store.frame.send({ kind: "theme", css });
    }, [store, template, theme]);

    useEffect(
        () =>
            store.frame.on("ready", () => {
                if (last.current) store.frame.send({ kind: "theme", css: last.current });
            }),
        [store],
    );

    return null;
}
