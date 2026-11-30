"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { AlertType } from "#/lib/product-alerts";

import { keys } from "./keys";

/** Who is looking at a product page: the shopper's own state, never part of the cached page. */
export interface PdpViewer {
    signedIn: boolean;
    email: string | null;
    name: string | null;
    customerId: number | null;
    /** Their live stock / price alerts on this product. */
    activeAlerts: { type: AlertType; variation_id: number | null }[];
    /** Their votes on this product's reviews (review id → 1 / -1); the cached list carries none. */
    myVotes: Record<number, 1 | -1>;
}

/** What the cached product page assumes until the viewer hole streams in. */
export const GUEST_VIEWER: PdpViewer = Object.freeze({
    signedIn: false,
    email: null,
    name: null,
    customerId: null,
    activeAlerts: [],
    myVotes: {},
}) as PdpViewer;

/**
 * The product page's viewer (signed in? their alerts on it, their name and email for the review and
 * alert forms), from the query cache the page's viewer hole seeds (`PdpViewerSeed`). The page itself
 * is cached per shop, so everything shopper-specific on it reads this instead of server props.
 */
export function usePdpViewer(productId: number): PdpViewer {
    const { data } = useQuery<PdpViewer>({
        queryKey: keys.pdpViewer(productId),
        queryFn: () => GUEST_VIEWER,
        enabled: false,
        staleTime: Number.POSITIVE_INFINITY,
    });
    return data ?? GUEST_VIEWER;
}

/**
 * Writes the server's viewer for a product into the query cache: once during the first render (so
 * the hole's own HTML already agrees), then again whenever a server re-render brings a different one
 * (sign-in from the alert sheet, a new alert).
 */
export function PdpViewerSeed({ productId, viewer }: { productId: number; viewer: PdpViewer }) {
    const client = useQueryClient();
    const print = JSON.stringify(viewer);
    useState(() => client.setQueryData(keys.pdpViewer(productId), viewer));
    const applied = useRef(print);
    useEffect(() => {
        if (applied.current === print) return;
        applied.current = print;
        client.setQueryData(keys.pdpViewer(productId), viewer);
    }, [client, productId, print, viewer]);
    return null;
}
