/**
 * Isomorphic theme-preference helpers shared by the server layout (`lib/theme.ts`) and the client
 * `ThemeToggle`. The operator's *intent* (`light` / `dark` / `system`) lives in a cookie so the
 * server can render `<html>` in the right palette on every request:
 *
 *   - `light` / `dark` → the explicit `.dark` class (or none).
 *   - `system` → `data-theme="system"`, which `globals.css` resolves through
 *     `prefers-color-scheme` — so a first visit or a System preference paints correctly with no
 *     boot script and no flash, and follows the OS even before hydration.
 */

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

/** Cookie holding the operator's theme intent. */
export const THEME_PREF_COOKIE = "calibra-admin-theme-pref";
/** Legacy cookie holding only the resolved value; read as a fallback for operators who chose before the intent cookie existed. */
export const LEGACY_THEME_COOKIE = "calibra-admin-theme";

export function isThemePreference(value: unknown): value is ThemePreference {
    return value === "light" || value === "dark" || value === "system";
}

/**
 * The effective preference from the stored cookie values: the intent cookie wins, then the legacy
 * resolved cookie, then `system` — a first visit follows the OS.
 */
export function parseThemePreference(pref: string | undefined, legacy: string | undefined): ThemePreference {
    if (isThemePreference(pref)) return pref;
    if (legacy === "light" || legacy === "dark") return legacy;
    return "system";
}

export function resolveTheme(preference: ThemePreference, prefersDark: boolean): ResolvedTheme {
    if (preference === "system") return prefersDark ? "dark" : "light";
    return preference;
}

/** Server-rendered `<html>` attributes for a preference (the OS is unknown on the server). */
export function htmlThemeAttributes(preference: ThemePreference): {
    dark: boolean;
    dataTheme: "system" | undefined;
    colorScheme: string;
} {
    if (preference === "system") return { dark: false, dataTheme: "system", colorScheme: "light dark" };
    return { dark: preference === "dark", dataTheme: undefined, colorScheme: preference };
}
