import { describe, expect, it } from "vitest";

import { parseClientBrowser, parseClientScreen } from "./client-context";
import { providerBrand } from "./provider-logos";

describe("parseClientBrowser", () => {
    it.each([
        ["Chrome 131 · Windows", "chrome", "131", "windows"],
        ["Safari 18 · iOS", "safari", "18", "ios"],
        ["Samsung Internet 26 · Android", "samsung_internet", "26", "android"],
        ["Edge 130 · Windows", "edge", "130", "windows"],
        ["Firefox 133 · Linux", "firefox", "133", "linux"],
        ["Opera 114 · macOS", "opera", "114", "macos"],
    ])("reads %s", (text, browser, version, os) => {
        const parsed = parseClientBrowser(text);
        expect(parsed.browser?.code).toBe(browser);
        expect(parsed.browser?.version).toBe(version);
        expect(parsed.os?.code).toBe(os);
    });

    it("keeps a browser without an OS and an OS without a browser", () => {
        expect(parseClientBrowser("Chrome 131")).toEqual({
            browser: { code: "chrome", name: "Chrome", version: "131" },
            os: null,
        });
        expect(parseClientBrowser("Windows").os?.code).toBe("windows");
    });

    it("recognises nothing in text it does not know, so the caller shows it as is", () => {
        expect(parseClientBrowser("Mozilla/5.0 (X11) Gecko/20100101")).toEqual({ browser: null, os: null });
        expect(parseClientBrowser(null)).toEqual({ browser: null, os: null });
        expect(parseClientBrowser(42)).toEqual({ browser: null, os: null });
    });

    it("names only codes the logo registry knows", () => {
        for (const text of ["Chrome 1 · Windows", "Safari 1 · macOS", "Firefox 1 · Android", "Opera 1 · Linux"]) {
            const parsed = parseClientBrowser(text);
            expect(providerBrand(parsed.browser!.code)).toBeDefined();
            expect(providerBrand(parsed.os!.code)).toBeDefined();
        }
    });
});

describe("parseClientScreen", () => {
    it.each([
        ["1440×900", 1440, 900, "desktop"],
        ["390x844", 390, 844, "phone"],
        ["820 × 1180", 820, 1180, "tablet"],
    ])("reads %s", (text, width, height, kind) => {
        expect(parseClientScreen(text)).toEqual({ width, height, kind });
    });

    it("refuses anything else", () => {
        expect(parseClientScreen("big")).toBeNull();
        expect(parseClientScreen(undefined)).toBeNull();
    });
});
