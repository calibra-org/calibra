"use client";

import { useEffect } from "react";

/**
 * The screenshot hook (PLAN §4 P2.8): `?hero=final` puts the hero straight into its held final state
 * (`data-step="end"`), so a visual check can capture it without waiting out the story. It reads the
 * URL in an effect, never in the server render, so `/` stays one static document. Mounted only where
 * `HeroFrame` allows it (development, or a build with `NEXT_PUBLIC_HERO_TEST_HOOK=1` for CI's
 * visual run); production pages never render it.
 */
export function HeroFinalHook() {
    useEffect(() => {
        if (new URLSearchParams(window.location.search).get("hero") !== "final") return;
        document.querySelector("[data-hero]")?.setAttribute("data-step", "end");
    }, []);
    return null;
}
