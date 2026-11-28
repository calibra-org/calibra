"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { IconButton } from "#/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { Check, Monitor, Moon, Sun } from "#/icons";
import { cn } from "#/lib/utils";

export type Theme = "light" | "dark" | "system";

/** The three theme options in menu order, each with its icon. */
export const THEME_OPTIONS = [
    { value: "light", icon: Sun },
    { value: "dark", icon: Moon },
    { value: "system", icon: Monitor },
] as const;

/** Local mirrors of the lib/theme.ts cookie name — kept here because this is a client module. */
const COOKIE_NAME = "calibra-console-theme";
const STORAGE_KEY = "calibra-console-theme-pref";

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

function applyTheme(theme: Theme): void {
    withoutTransitions(() => applyResolvedTheme(theme));
}

function applyResolvedTheme(theme: Theme): void {
    const root = document.documentElement;
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const resolved = theme === "system" ? (prefersDark ? "dark" : "light") : theme;
    root.classList.toggle("dark", resolved === "dark");
    root.style.colorScheme = resolved;
    /**
     * Persist the resolved value (not the user's "system" intent) so SSR can render the matching
     * `.dark` class on `<html>` without an inline boot script — no FOUC, no React 19 warning.
     */
    // oxlint-disable-next-line unicorn/no-document-cookie -- theme preference must be readable from the server during SSR; a cookie is the only option
    document.cookie = `${COOKIE_NAME}=${resolved};path=/;max-age=${60 * 60 * 24 * 365};SameSite=Lax`;
}

/**
 * The operator's stored theme preference plus a setter that persists + applies it. Shared by the
 * top-bar toggle and the phone-width account menu, which folds the theme choice in below `sm`.
 */
export function useThemePreference(): { theme: Theme; mounted: boolean; select: (next: Theme) => void } {
    const [theme, setTheme] = useState<Theme>("system");
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        const stored = window.localStorage.getItem(STORAGE_KEY) as Theme | null;
        const initial: Theme = stored === "light" || stored === "dark" || stored === "system" ? stored : "system";
        setTheme(initial);
        setMounted(true);
    }, []);

    function select(next: Theme): void {
        setTheme(next);
        window.localStorage.setItem(STORAGE_KEY, next);
        applyTheme(next);
    }

    return { theme, mounted, select };
}

export function ThemeToggle({ className }: { className?: string }) {
    const t = useTranslations("Theme");
    const { theme, mounted, select } = useThemePreference();
    const ResolvedIcon = !mounted || theme === "system" ? Monitor : theme === "dark" ? Moon : Sun;

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={(props) => (
                    <IconButton {...props} variant="outline" aria-label={t("toggle")} className={className}>
                        <ResolvedIcon className="size-4" aria-hidden="true" />
                    </IconButton>
                )}
            />
            <DropdownMenuContent className="min-w-40">
                {THEME_OPTIONS.map(({ value: option, icon: Icon }) => {
                    const selected = theme === option;
                    return (
                        <DropdownMenuItem key={option} onClick={() => select(option)} className={cn(selected && "font-medium")}>
                            <Icon className="size-4" aria-hidden="true" />
                            <span className="flex-1">{t(option)}</span>
                            {selected ? <Check className="size-3.5 text-muted-foreground" aria-hidden="true" /> : null}
                        </DropdownMenuItem>
                    );
                })}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
