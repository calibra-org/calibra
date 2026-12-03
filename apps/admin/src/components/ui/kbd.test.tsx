import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ariaKeyShortcuts, Kbd, parseKeys, shortcutText } from "./kbd";

/**
 * Shortcuts are written once (`Mod+Shift+P`) and shown for the viewer's platform: Ctrl and words on
 * Windows / Linux, ⌘ and glyphs on Apple. Never both side by side.
 */
describe("Kbd", () => {
    it("parses chords and sequences", () => {
        expect(parseKeys("Mod+Shift+P")).toEqual([["Mod", "Shift", "P"]]);
        expect(parseKeys("G D")).toEqual([["G"], ["D"]]);
    });

    it("writes Windows shortcuts with Ctrl and words", () => {
        expect(shortcutText("Mod+S", false)).toBe("Ctrl+S");
        expect(shortcutText("Mod+Shift+P", false)).toBe("Ctrl+Shift+P");
        expect(shortcutText("Mod+Enter", false)).toBe("Ctrl+Enter");
        expect(ariaKeyShortcuts("Mod+K", false)).toBe("Control+k");
    });

    it("writes Apple shortcuts with glyphs", () => {
        expect(shortcutText("Mod+Shift+P", true)).toBe("⌘⇧P");
        expect(shortcutText("Mod+Enter", true)).toBe("⌘↵");
        expect(ariaKeyShortcuts("Mod+K", true)).toBe("Meta+k");
    });

    it("server-renders the non-Apple form, with the spoken names for screen readers", () => {
        const html = renderToString(<Kbd keys="Mod+Shift+P" />);
        expect(html).toContain("Ctrl");
        expect(html).toContain("Shift");
        expect(html).not.toContain('data-kbd-glyph="command"');
        expect(html).toContain('aria-label="Control+Shift+p"');
    });
});
