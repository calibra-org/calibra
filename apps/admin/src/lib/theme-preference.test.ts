import { describe, expect, it } from "vitest";

import { htmlThemeAttributes, parseThemePreference, resolveTheme } from "./theme-preference";

describe("parseThemePreference", () => {
    it("defaults a first visit to system", () => {
        expect(parseThemePreference(undefined, undefined)).toBe("system");
    });

    it("prefers the intent cookie over the legacy resolved cookie", () => {
        expect(parseThemePreference("system", "dark")).toBe("system");
        expect(parseThemePreference("light", "dark")).toBe("light");
    });

    it("falls back to the legacy resolved cookie", () => {
        expect(parseThemePreference(undefined, "dark")).toBe("dark");
    });

    it("ignores garbage values", () => {
        expect(parseThemePreference("purple", "blue")).toBe("system");
    });
});

describe("resolveTheme", () => {
    it.each([
        ["system", true, "dark"],
        ["system", false, "light"],
        ["light", true, "light"],
        ["dark", false, "dark"],
    ] as const)("%s with prefersDark=%s resolves to %s", (preference, prefersDark, expected) => {
        expect(resolveTheme(preference, prefersDark)).toBe(expected);
    });
});

describe("htmlThemeAttributes", () => {
    it("lets the stylesheet follow the OS for system", () => {
        expect(htmlThemeAttributes("system")).toEqual({ dark: false, dataTheme: "system", colorScheme: "light dark" });
    });

    it("pins the class for an explicit choice", () => {
        expect(htmlThemeAttributes("dark")).toEqual({ dark: true, dataTheme: undefined, colorScheme: "dark" });
        expect(htmlThemeAttributes("light")).toEqual({ dark: false, dataTheme: undefined, colorScheme: "light" });
    });
});
