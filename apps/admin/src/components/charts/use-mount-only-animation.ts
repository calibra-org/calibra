"use client";

import { useCallback, useState } from "react";

export interface MountOnlyAnimationProps {
    isAnimationActive: boolean | "auto";
    onAnimationEnd: () => void;
}

/**
 * Recharts series (`Area`, `Line`, `Pie`, …) animate through React state: every frame of the
 * default 1500ms tween re-renders the whole chart subtree, ticks and formatters included. Left at
 * the default, that animation also restarts on every data change (a compare / interval toggle, a
 * refetch), so each toolbar click paid ~90 commits per chart.
 *
 * Spread the returned props on a chart's series: the first draw-in keeps recharts' own animation
 * (`"auto"` still honours `prefers-reduced-motion`), and once it ends later data changes render
 * straight to their final shape. Share one instance across the series of a single chart so a
 * series mounted later (the comparison overlay) also skips the tween.
 */
export function useMountOnlyAnimation(): MountOnlyAnimationProps {
    const [active, setActive] = useState(true);
    const onAnimationEnd = useCallback(() => setActive(false), []);
    return { isAnimationActive: active ? "auto" : false, onAnimationEnd };
}
