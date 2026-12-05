import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { COMPOSER_STRINGS, type ComposerStringKey } from "./composer-strings";

const CATALOGUES = path.join(import.meta.dirname, "../../../../web/messages/composer/fa");

/** The value at `<file>:<dotted.path>` in the editor's catalogues, or `undefined` when missing. */
function lookup(key: string): unknown {
    const [file, keyPath] = key.split(":") as [string, string];
    const catalogue = JSON.parse(readFileSync(path.join(CATALOGUES, `${file}.json`), "utf8")) as Record<string, unknown>;
    return keyPath.split(".").reduce<unknown>((node, segment) => {
        if (node === null || typeof node !== "object") return undefined;
        return (node as Record<string, unknown>)[segment];
    }, catalogue);
}

describe("Composer strings copied into chapter 1's shot", () => {
    it.each(Object.keys(COMPOSER_STRINGS) as ComposerStringKey[])("%s still exists in the editor with the same value", (key) => {
        expect(lookup(key)).toBe(COMPOSER_STRINGS[key]);
    });
});
