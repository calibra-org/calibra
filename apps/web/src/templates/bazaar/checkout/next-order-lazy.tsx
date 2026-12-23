"use client";

import { type ComponentProps, lazy, type ReactNode, Suspense } from "react";

import { useHydrated } from "#/lib/client/use-hydrated";

import type { NextOrderRail } from "./next-order";

const Rail = lazy(() => import("./next-order").then((module) => ({ default: module.NextOrderRail })));

/**
 * "For your next order" loaded after the order confirmation paints (W13): it sits below the result box
 * and its rail and recommendation code would otherwise ride both result pages' first load. `placeholder`
 * (server-rendered, the rail's own size) holds its place, so the footer does not move when it lands.
 */
export function NextOrderRailLazy({ placeholder, ...rail }: { placeholder: ReactNode } & ComponentProps<typeof NextOrderRail>) {
    if (!useHydrated()) return placeholder;
    return (
        <Suspense fallback={placeholder}>
            <Rail {...rail} />
        </Suspense>
    );
}
