"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => undefined;

/** Whether the viewer is on an Apple platform, where the palette shortcut is ⌘ instead of Ctrl. */
function isApplePlatform(): boolean {
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    const platform = nav.userAgentData?.platform ?? nav.platform ?? "";
    return /mac|iphone|ipad|ipod/i.test(platform);
}

/**
 * The modifier keycap label for the viewer's platform: `⌘` on macOS / iOS, `Ctrl` elsewhere. The
 * server snapshot is `Ctrl`, so hydration never mismatches; Apple clients swap to `⌘` after mount.
 */
export function useModKeyLabel(): string {
    return useSyncExternalStore(
        subscribe,
        () => (isApplePlatform() ? "⌘" : "Ctrl"),
        () => "Ctrl",
    );
}
