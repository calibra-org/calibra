import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { WRITER_CSS } from "./frame-agent/rich/styles";

/**
 * Drift guard: the editor wears the dashboard's palette (`tokens.css`, and the writer's chrome in
 * the canvas). When the admin's light palette moves, this fails until the copies move with it.
 */

const read = (file: string) => readFileSync(path.join(import.meta.dirname, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function declarations(css: string): Map<string, string> {
    const map = new Map<string, string>();
    for (const [, name, value] of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
        if (!map.has(name!)) map.set(name!, value!.replace(/\s+/g, " ").trim());
    }
    return map;
}

/** The first declaration of a name is the light one: the admin's dark remaps come after it. */
const admin = declarations(read("../../../../admin/src/styles/globals.css"));
const editor = declarations(read("tokens.css"));
const writer = declarations(WRITER_CSS);

function adminValue(name: string): string {
    const value = admin.get(name);
    assert.ok(value, `the admin has no ${name}`);
    const alias = /^var\((--[\w-]+)\)$/.exec(value);
    return alias ? adminValue(alias[1]!) : value;
}

/** Editor token → the admin token it copies. */
const COLORS: Record<string, string> = {
    "--color-background": "--background",
    "--color-surface": "--card",
    "--color-raised": "--popover",
    "--color-muted": "--muted",
    "--color-field": "--field",
    "--color-border": "--border",
    "--color-border-strong": "--border-strong",
    "--color-control-border": "--control",
    "--color-foreground": "--foreground",
    "--color-muted-foreground": "--muted-foreground",
    "--color-accent": "--primary",
    "--color-accent-hover": "--primary-hover",
    "--color-accent-foreground": "--primary-foreground",
    "--color-accent-ink": "--link",
    "--color-accent-soft": "--selected-hover",
    "--color-success": "--green-solid",
    "--color-success-ink": "--green-fg",
    "--color-success-soft": "--green-bg",
    "--color-warning": "--amber-solid",
    "--color-warning-ink": "--amber-fg",
    "--color-warning-soft": "--amber-bg",
    "--color-danger": "--red-fill",
    "--color-danger-ink": "--red-fg",
    "--color-danger-soft": "--red-bg",
    "--color-info": "--blue-solid",
    "--color-info-ink": "--blue-fg",
    "--color-info-soft": "--blue-bg",
    "--color-divider": "--border",
    "--color-toast": "--foreground",
};

describe("the editor wears the dashboard's palette", () => {
    it("copies every colour with the admin's light value", () => {
        for (const [name, source] of Object.entries(COLORS)) {
            assert.equal(editor.get(name), `hsl(${adminValue(source)})`, `${name} copies the admin's ${source}`);
        }
        assert.equal(editor.get("--color-ring"), `hsl(${adminValue("--ring")} / 0.45)`);
    });

    it("has no colour of its own", () => {
        const own = [...editor.keys()].filter((name) => name.startsWith("--color-") && !COLORS[name] && name !== "--color-ring");
        assert.deepEqual(own, []);
    });

    it("copies the shadows and the interface text size", () => {
        assert.equal(editor.get("--shadow-xs"), admin.get("--shadow-xs-value"));
        assert.equal(editor.get("--shadow-popover"), admin.get("--shadow-popover-value"));
        assert.equal(editor.get("--shadow-float"), admin.get("--shadow-modal-value"));
        assert.equal(editor.get("--text-body"), admin.get("--text-ui"));
    });

    it("gives the writer's toolbar in the canvas the same colours, not the shop's", () => {
        const names = [...writer.keys()].filter((name) => name.startsWith("--color-"));
        assert.ok(names.includes("--color-accent"));
        for (const name of names) assert.equal(writer.get(name), editor.get(name), name);
    });
});
