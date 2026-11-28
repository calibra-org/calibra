import "server-only";
import { cookies } from "next/headers";

import { LEGACY_THEME_COOKIE, parseThemePreference, THEME_PREF_COOKIE, type ThemePreference } from "./theme-preference";

/**
 * Reads the operator's theme preference from the cookies `ThemeToggle` writes, so the server can
 * render `<html>` in the right palette (see `theme-preference.ts`). Defaults to `system` when no
 * cookie is set, which the stylesheet resolves through `prefers-color-scheme`.
 */
export async function getThemePreference(): Promise<ThemePreference> {
    const store = await cookies();
    return parseThemePreference(store.get(THEME_PREF_COOKIE)?.value, store.get(LEGACY_THEME_COOKIE)?.value);
}
