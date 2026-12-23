"use client";

import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

import type { CardProduct } from "#/lib/client/card-product";
import { useAddToCart, useCartLineFor } from "#/lib/client/use-cart";
import { usePdpViewer } from "#/lib/client/use-pdp-viewer";
import type { GalleryImage, PurchaseVariation, VariantAxis } from "#/lib/page-models/product";
import type { AlertType, AlertViewer } from "#/lib/product-alerts";
import {
    availableTerms,
    chooseTerm,
    initialSelection,
    type PurchaseState,
    resolvePurchase,
    type Selection,
    type StockStatus,
} from "#/lib/variations";
import { type OverlayController, useOverlay } from "#/templates/bazaar/ui/overlay";

/** The product fields the purchase state reads. */
export interface PurchaseProduct {
    id: number;
    name: string;
    type: string;
    regular_price?: number | null;
    effective_price?: number | null;
    on_sale: boolean;
    stock_status?: StockStatus;
    sold_individually: boolean;
    external_url?: string | null;
}

export interface PurchaseInput {
    product: PurchaseProduct;
    axes: VariantAxis[];
    variations: PurchaseVariation[];
    /** "Only N left" urgency (simple products), or `null`. */
    lowStockCount: number | null;
    /** The gallery, to find the chosen variation's photo; `fallback` when it has none. */
    photos: GalleryImage[];
    fallbackPhoto: string | null;
    /** Cards for the "added to cart" sheet. */
    suggestions: CardProduct[];
}

interface PurchaseContextValue extends PurchaseInput {
    /** The shopper (from the page's viewer hole; a guest until it streams in). */
    viewer: AlertViewer;
    /** Their live alerts on this product (from the viewer hole). */
    activeAlerts: { type: AlertType; variation_id: number | null }[];
    selection: Selection;
    choose: (attributeId: number, termId: number | undefined) => void;
    state: PurchaseState<PurchaseVariation>;
    /** The photo of what is being bought: the chosen variation's own, else the product's first. */
    photo: string | null;
    /** The chosen terms in words, one per axis ("Black", "34-36"). */
    chosen: string[];
    /** Terms of an axis that go with the other choices. */
    allowed: (axis: VariantAxis) => Set<number>;
    /** Terms of an axis that can be bought at all, if need be with other choices. */
    buyable: (axis: VariantAxis) => Set<number>;
    /** The axis whose choice the last tap dropped (its term did not go with the new one), until it is chosen again. */
    reopened: number | null;
    /** The cart line for the current product/variation, once it is in the cart. */
    line: ReturnType<typeof useCartLineFor>;
    add: () => Promise<void>;
    adding: boolean;
    error: string | null;
    addedOpen: boolean;
    setAddedOpen: (open: boolean) => void;
    /** The alert form sheet; its payload (which alert) is kept until the sheet has animated out. */
    alertSheet: OverlayController<AlertType>;
    openAlert: (type: AlertType) => void;
    /** Alerts the shopper has for the current variation (server + just subscribed). */
    hasAlert: (type: AlertType) => boolean;
    markAlert: (type: AlertType) => void;
    /** The first axis still waiting for a choice (to scroll/flash it). */
    firstMissing: VariantAxis | null;
    /** Highlights the variant picker after a CTA tap with choices pending. */
    nudge: number;
}

const PurchaseContext = createContext<PurchaseContextValue | null>(null);

/**
 * One purchase state for the whole product page: the variant selection, the resolved price/stock
 * (`resolvePurchase`), the cart line, add-to-cart, the alert sheet and the "added" sheet. The buy box,
 * the sticky mobile bar, the variant picker and the gallery all read it, so they never disagree.
 * Server-rendered sections pass through as `children`.
 */
export function PurchaseProvider({ value, children }: { value: PurchaseInput; children: ReactNode }) {
    const { product, axes, variations, photos, fallbackPhoto } = value;
    const pdpViewer = usePdpViewer(product.id);
    const activeAlerts = pdpViewer.activeAlerts;
    const viewer = useMemo<AlertViewer>(() => ({ signedIn: pdpViewer.signedIn, email: pdpViewer.email }), [pdpViewer]);
    const [selection, setSelection] = useState<Selection>(() => initialSelection(axes));
    const [reopened, setReopened] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [addedOpen, setAddedOpen] = useState(false);
    const alertSheet = useOverlay<AlertType>();
    const openAlert = alertSheet.open;
    const [subscribed, setSubscribed] = useState<{ type: AlertType; variation_id: number | null }[]>([]);
    const [nudge, setNudge] = useState(0);
    const { run: runAdd, isPending: adding } = useAddToCart();

    const state = useMemo(() => resolvePurchase(product, axes, variations, selection), [product, axes, variations, selection]);
    const line = useCartLineFor(product.id, state.variation?.id ?? null);
    const photoId = state.variation?.imageMediaId ?? null;
    const photo = photos.find((image) => image.mediaId === photoId)?.url ?? photos[0]?.url ?? fallbackPhoto;
    const chosen = useMemo(
        () => axes.flatMap((axis) => axis.terms.find((term) => term.id === selection[axis.attribute_id])?.label ?? []),
        [axes, selection],
    );
    const variationId = state.variation?.id ?? null;
    const firstMissing = axes.find((axis) => axis.attribute_id === state.missing[0]) ?? null;

    const choose = useCallback(
        (attributeId: number, termId: number | undefined) => {
            setError(null);
            const next = chooseTerm(variations, axes, selection, attributeId, termId);
            const dropped = axes.find(
                ({ attribute_id: id }) => id !== attributeId && selection[id] !== undefined && next[id] === undefined,
            );
            setSelection(next);
            setReopened((open) => dropped?.attribute_id ?? (open !== null && next[open] === undefined ? open : null));
        },
        [axes, selection, variations],
    );

    const allowed = useCallback((axis: VariantAxis) => availableTerms(variations, axis, selection), [variations, selection]);
    const buyable = useCallback((axis: VariantAxis) => availableTerms(variations, axis, {}), [variations]);

    const add = useCallback(async () => {
        if (state.needsChoice) {
            setNudge((n) => n + 1);
            return;
        }
        if (!state.canBuy) return;
        setError(null);
        const result = await runAdd({ productId: product.id, variationId, quantity: 1 });
        if (result.ok) setAddedOpen(true);
        else setError(result.error);
    }, [runAdd, product.id, state.canBuy, state.needsChoice, variationId]);

    const hasAlert = useCallback(
        (type: AlertType) =>
            [...activeAlerts, ...subscribed].some((a) => a.type === type && (a.variation_id ?? null) === variationId),
        [activeAlerts, subscribed, variationId],
    );
    const markAlert = useCallback(
        (type: AlertType) => setSubscribed((current) => [...current, { type, variation_id: variationId }]),
        [variationId],
    );

    /** Memoized: every reader re-renders only when something it can see changed, not on every cart-cache write. */
    const context = useMemo<PurchaseContextValue>(
        () => ({
            ...value,
            viewer,
            activeAlerts,
            selection,
            choose,
            state,
            photo,
            chosen,
            allowed,
            buyable,
            reopened,
            line,
            add,
            adding,
            error,
            addedOpen,
            setAddedOpen,
            alertSheet,
            openAlert,
            hasAlert,
            markAlert,
            firstMissing,
            nudge,
        }),
        [
            value,
            viewer,
            activeAlerts,
            selection,
            choose,
            state,
            photo,
            chosen,
            allowed,
            buyable,
            reopened,
            line,
            add,
            adding,
            error,
            addedOpen,
            alertSheet,
            openAlert,
            hasAlert,
            markAlert,
            firstMissing,
            nudge,
        ],
    );
    return <PurchaseContext.Provider value={context}>{children}</PurchaseContext.Provider>;
}

/** The product page's purchase state (inside {@link PurchaseProvider}). */
export function usePurchase(): PurchaseContextValue {
    const value = useContext(PurchaseContext);
    if (!value) throw new Error("usePurchase must be used inside <PurchaseProvider>");
    return value;
}

/** The image the current variation shows, or `null` (the gallery jumps to it). */
export function useVariationImage(): number | null {
    return usePurchase().state.variation?.imageMediaId ?? null;
}
