"use client";

import { useSyncExternalStore } from "react";

interface NavigatorLike {
    platform?: string;
    userAgentData?: { platform?: string };
}

/**
 * The modifier glyph for keyboard hints: `⌘` on macOS / iOS, `Ctrl` everywhere else. Reads
 * `navigator.userAgentData.platform` (Chromium) and falls back to the legacy `navigator.platform`.
 * Pure — pass a navigator-like object to test it; defaults to the global one.
 */
export function modKeyLabel(nav: NavigatorLike | undefined = typeof navigator === "undefined" ? undefined : navigator): string {
    const platform = nav?.userAgentData?.platform ?? nav?.platform ?? "";
    return /mac|iphone|ipad|ipod/i.test(platform) ? "⌘" : "Ctrl";
}

const noopSubscribe = () => () => {};

/**
 * {@link modKeyLabel} as a hook. The server snapshot is the neutral `Ctrl` (SSR has no navigator);
 * the client snapshot swaps in after hydration, so macOS never trips a hydration mismatch.
 */
export function useModKeyLabel(): string {
    return useSyncExternalStore(
        noopSubscribe,
        () => modKeyLabel(),
        () => "Ctrl",
    );
}
