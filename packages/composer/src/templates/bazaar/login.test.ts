import { describe, expect, it } from "vitest";

import { applyCommand, defaultDesign, normalizeDesign, validateDocument } from "../../index";

import { BAZAAR_MANIFEST } from "./index";

describe("the sign-in page", () => {
    it("is a store page with settings and no sections", () => {
        const page = BAZAAR_MANIFEST.pages.login!;
        expect(page.zones).toEqual([]);
        expect(defaultDesign(BAZAAR_MANIFEST).pages.login).toEqual({ zones: {}, settings: { layout: "split" } });
    });

    it("takes the centred layout and refuses an unknown one", () => {
        const doc = defaultDesign(BAZAAR_MANIFEST);
        const command = (value: string) => ({ op: "page_setting", page: "login", key: "layout", value }) as const;
        const changed = applyCommand(doc, BAZAAR_MANIFEST, command("centered"));
        expect(changed.ok && changed.doc.pages.login!.settings.layout).toBe("centered");
        expect(applyCommand(doc, BAZAAR_MANIFEST, command("popup")).ok).toBe(false);
        const forged = structuredClone(doc);
        forged.pages.login!.settings.layout = "popup";
        expect(validateDocument(forged, BAZAAR_MANIFEST).ok).toBe(false);
    });

    it("a design saved before the page existed reads with its defaults", () => {
        const saved = structuredClone(defaultDesign(BAZAAR_MANIFEST));
        delete saved.pages.login;
        expect(normalizeDesign(saved, BAZAAR_MANIFEST).pages.login!.settings.layout).toBe("split");
    });
});
