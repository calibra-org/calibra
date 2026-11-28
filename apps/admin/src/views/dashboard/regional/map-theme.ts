"use client";

import { useSyncExternalStore } from "react";

/**
 * Theme-dependent map colours. They stay hex (not CSS variables) because the label contrast pass
 * reads the fill under each label as a hex value to pick black or white text. The map card is
 * client-only (`ssr: false`), so reading the `.dark` class on first render does not flash.
 */
export interface MapPalette {
    sea: string;
    seaStroke: string;
    /** Fill for regions with no data, also used for dimmed provinces in province mode. */
    zero: string;
}

const LIGHT: MapPalette = { sea: "#7bdaff", seaStroke: "#4cb6e0", zero: "#94a3b8" };

/** Muted navy water and slate-700 empty regions, so the map no longer glares on a near-black card. */
const DARK: MapPalette = { sea: "#1e3a5f", seaStroke: "#2b5b85", zero: "#334155" };

function subscribe(onChange: () => void): () => void {
    const observer = new MutationObserver(onChange);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
}

function isDark(): boolean {
    return document.documentElement.classList.contains("dark");
}

/** The map palette for the active theme; re-renders when `ThemeToggle` flips the `.dark` class. */
export function useMapPalette(): MapPalette {
    const dark = useSyncExternalStore(subscribe, isDark, () => false);
    return dark ? DARK : LIGHT;
}
