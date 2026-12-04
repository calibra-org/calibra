"use client";

import dynamic from "next/dynamic";

/**
 * "For your next order" loaded after the order confirmation paints (W13): it sits below the result box
 * and its rail and recommendation code would otherwise ride both result pages' first load.
 */
export const NextOrderRailLazy = dynamic(() => import("./next-order").then((module) => module.NextOrderRail), { ssr: false });
