"use client";

import { useSyncExternalStore } from "react";

/**
 * The map's colours, read from the active theme's tokens (spec §2.6): the brand sequential ramp
 * (`--chart-seq-1…5`) for magnitude, an opaque grey (`--map-zero`) for regions with no data, an inset well for the
 * water and card-coloured gaps between regions. They are resolved to hex because the label pass
 * measures the fill under each label to pick the more readable of the two label inks.
 */
export interface MapPalette {
    sea: string;
    seaStroke: string;
    /** Fill for regions with no data, also used for dimmed provinces in province mode. */
    zero: string;
    /** The gap drawn between regions: the card colour, so borders read as cut-outs, not lines. */
    edge: string;
    /** Sequential ramp, low → high. */
    ramp: readonly string[];
    /** The two label inks the contrast pass chooses between: the page's text and its canvas. */
    inks: readonly [string, string];
}

/** Convert a token's `H S% L%` triple to `#rrggbb`. Returns null for anything else. */
export function hslTripleToHex(triple: string): string | null {
    const match = /^\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%\s*$/.exec(triple);
    if (!match) return null;
    const h = Number(match[1]) / 360;
    const s = Number(match[2]) / 100;
    const l = Number(match[3]) / 100;
    const channel = (offset: number) => {
        const k = (offset + h * 12) % 12;
        const a = s * Math.min(l, 1 - l);
        const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        return Math.round(value * 255)
            .toString(16)
            .padStart(2, "0");
    };
    return `#${channel(0)}${channel(8)}${channel(4)}`;
}

const RAMP_TOKENS = ["--chart-seq-1", "--chart-seq-2", "--chart-seq-3", "--chart-seq-4", "--chart-seq-5"] as const;

function readPalette(): MapPalette {
    const style = getComputedStyle(document.documentElement);
    const token = (name: string) => hslTripleToHex(style.getPropertyValue(name)) ?? "";
    return {
        sea: token("--inset"),
        seaStroke: token("--map-stroke"),
        zero: token("--map-zero"),
        edge: token("--card"),
        ramp: RAMP_TOKENS.map(token),
        inks: [token("--foreground"), token("--card")],
    };
}

function subscribe(onChange: () => void): () => void {
    const observer = new MutationObserver(onChange);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", onChange);
    return () => {
        observer.disconnect();
        media.removeEventListener("change", onChange);
    };
}

/** The resolved canvas token: changes exactly when the theme does, so it keys the palette. */
function themeKey(): string {
    return getComputedStyle(document.documentElement).getPropertyValue("--background");
}

/** The palette last read, keyed by the theme it was read under. */
let cached: { key: string; palette: MapPalette } | null = null;

/** What a render without a DOM gets (the map card is client-only, so only a test would see it). */
const NO_DOM: MapPalette = { sea: "", seaStroke: "", zero: "", edge: "", ramp: [], inks: ["", ""] };

function paletteFor(key: string): MapPalette {
    if (typeof document === "undefined") return NO_DOM;
    if (cached?.key !== key) cached = { key, palette: readPalette() };
    return cached.palette;
}

/** The map palette for the active theme; re-reads the tokens whenever the theme changes. */
export function useMapPalette(): MapPalette {
    return paletteFor(useSyncExternalStore(subscribe, themeKey, () => ""));
}
