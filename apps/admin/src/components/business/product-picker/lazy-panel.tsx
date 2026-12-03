"use client";

import dynamic from "next/dynamic";

import { PanelPlaceholder } from "./panel-frame";

const loadPanel = () => import("./picker-panel").then((module) => module.PickerPanel);

/**
 * The panel behind a lazy boundary: search, keyboard, filters and the versions step download when a
 * merchant first reaches for a picker, never with the form that holds the field. The placeholder is
 * the panel's own frame, so nothing moves when the real panel swaps in.
 */
export const LazyPickerPanel = dynamic(loadPanel, { ssr: false, loading: () => <PanelPlaceholder /> });

/** Start the download on intent (pointer over / focus on the trigger), so the first open is instant. */
export function preloadPickerPanel(): void {
    void loadPanel();
}
