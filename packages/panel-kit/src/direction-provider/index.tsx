"use client";

import { DirectionProvider as BaseDirectionProvider } from "@base-ui/react/direction-provider";
import type { ReactNode } from "react";

/** Reads the reading direction set by the nearest {@link DirectionProvider} (`ltr` when none). */
export { type TextDirection, useDirection } from "@base-ui/react/direction-provider";

export interface DirectionProviderProps {
    /** The document's reading direction — pass the same value as `<html dir>`. */
    direction: "ltr" | "rtl";
    children: ReactNode;
}

/**
 * Tells every Base UI primitive the page's reading direction. Base UI reads it from React context,
 * not from `<html dir>`, and defaults to `ltr` — so without this, arrow keys in tabs, radio and
 * segmented groups, menus and sliders move the wrong way in Persian, and submenus open toward the
 * wrong edge. Mount it once in each panel's locale layout.
 */
export function DirectionProvider({ direction, children }: DirectionProviderProps) {
    return <BaseDirectionProvider direction={direction}>{children}</BaseDirectionProvider>;
}
DirectionProvider.displayName = "DirectionProvider";
