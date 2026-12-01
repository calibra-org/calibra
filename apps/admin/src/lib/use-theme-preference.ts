"use client";

import { useCallback, useEffect, useState } from "react";

import { isThemePreference, resolveTheme, THEME_PREF_COOKIE, type ThemePreference } from "#/lib/theme-preference";

/** localStorage mirror of the preference — the client-side source of truth across tabs/sessions. */
const STORAGE_KEY = "calibra-admin-theme-pref";
const DARK_QUERY = "(prefers-color-scheme: dark)";

/**
 * Suspend every CSS transition while the `.dark` class flips. Without this, each `transition-colors`
 * element animates between palettes at its own duration while the menu is closing, which reads as a
 * flicker. Two frames let the new palette paint before transitions come back.
 */
function withoutTransitions(apply: () => void): void {
    const style = document.createElement("style");
    style.textContent = "*,*::before,*::after{transition:none!important}";
    document.head.append(style);
    apply();
    requestAnimationFrame(() => requestAnimationFrame(() => style.remove()));
}

/** The stored preference: localStorage first, then the intent cookie the server renders from, else System. */
function readStoredPreference(): ThemePreference {
    try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        if (isThemePreference(stored)) return stored;
    } catch {
        /** Storage blocked — fall through to the cookie. */
    }
    const fromCookie = document.cookie
        .split("; ")
        .find((entry) => entry.startsWith(`${THEME_PREF_COOKIE}=`))
        ?.slice(THEME_PREF_COOKIE.length + 1);
    return isThemePreference(fromCookie) ? fromCookie : "system";
}

/**
 * Applies a preference to `<html>`: the `.dark` class mirrors the resolved palette (code and
 * `dark:` utilities read it), and `data-theme="system"` keeps the stylesheet following the OS for
 * the System preference. The intent is persisted in a cookie so the next server render emits the
 * same attributes — no boot script, no flash.
 */
function applyPreference(theme: ThemePreference): void {
    const root = document.documentElement;
    const resolved = resolveTheme(theme, window.matchMedia(DARK_QUERY).matches);
    root.classList.toggle("dark", resolved === "dark");
    if (theme === "system") root.dataset.theme = "system";
    else delete root.dataset.theme;
    root.style.colorScheme = resolved;
    // oxlint-disable-next-line unicorn/no-document-cookie -- theme preference must be readable from the server during SSR; a cookie is the only option
    document.cookie = `${THEME_PREF_COOKIE}=${theme};path=/;max-age=${60 * 60 * 24 * 365};SameSite=Lax`;
}

/**
 * The admin's Light / Dark / System preference: the current value (System until mounted, matching
 * the server render) and a setter that persists it and repaints without transition flicker. While
 * System is selected the palette follows OS light/dark switches live.
 */
export function useThemePreference(): { theme: ThemePreference; setTheme: (next: ThemePreference) => void } {
    const [theme, setThemeState] = useState<ThemePreference>("system");
    const [mounted, setMounted] = useState(false);

    /**
     * Adopt the stored preference on mount. With no stored preference this resolves System from the
     * OS; the server already painted it through `prefers-color-scheme`, so this only syncs the class
     * and cookie and causes no visual change.
     */
    useEffect(() => {
        const initial = readStoredPreference();
        applyPreference(initial);
        setThemeState(initial);
        setMounted(true);
    }, []);

    useEffect(() => {
        if (!mounted || theme !== "system") return;
        const query = window.matchMedia(DARK_QUERY);
        const onChange = () => withoutTransitions(() => applyPreference("system"));
        query.addEventListener("change", onChange);
        return () => query.removeEventListener("change", onChange);
    }, [mounted, theme]);

    const setTheme = useCallback((next: ThemePreference) => {
        setThemeState(next);
        try {
            window.localStorage.setItem(STORAGE_KEY, next);
        } catch {
            /** Storage blocked (private mode) — the cookie still carries the choice. */
        }
        withoutTransitions(() => applyPreference(next));
    }, []);

    return { theme, setTheme };
}
