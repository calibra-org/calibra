"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import {
    acceptCurrentPrice,
    addToCart,
    applyCoupon,
    type CartResult,
    moveSavedToCart,
    reloadCart,
    removeCartLine,
    removeCoupon,
    removeSaved,
    saveForLater,
    selectDeliverySlot,
    selectShippingRate,
    setCartDestination,
    updateCartLine,
} from "#/actions/cart";
import { cartItemCount, clampToLimit, type LineStateLike } from "#/lib/cart";
import type { Cart } from "#/lib/data";
import { useActionRunner } from "#/lib/use-action";

import { keys } from "./keys";

/** How long a quantity stepper waits for the shopper to stop tapping before it saves. */
export const QUANTITY_SETTLE_MS = 450;

/**
 * The shopper's cart. Seeded from the layout's `getCart()` (no request on load) and replaced by every
 * cart mutation's result, so every badge, mini-cart and summary on the page agrees. `refetch()`
 * re-reads it through the `reloadCart` action (the "try again" after a failed sync).
 */
export function useCart(): { cart: Cart | null; count: number; refetch: () => Promise<unknown>; isFetching: boolean } {
    const { data, refetch, isFetching } = useQuery<Cart | null>({
        queryKey: keys.cart(),
        queryFn: async () => {
            const result = await reloadCart();
            if (!result.ok) throw new Error(result.error);
            return result.data;
        },
        staleTime: Number.POSITIVE_INFINITY,
        refetchOnMount: false,
    });
    const cart = data ?? null;
    return { cart, count: cartItemCount(cart), refetch, isFetching };
}

/**
 * Run one cart action as a mutation. A success writes the returned cart into the cache; a failure
 * that carries the API's cart (`CartFailure.cart`) adopts it, so an optimistic UI snaps back to
 * server truth. Never throws: a failed request becomes a retryable `ActionFailure` (via
 * `useActionRunner`). The caller shows `result.error` when `!result.ok`.
 *
 * ```tsx
 * const remove = useCartAction(removeCartLine);
 * const result = await remove.run(line.id);
 * if (!result.ok) toast.error(result.error);
 * ```
 */
export function useCartAction<A extends unknown[]>(
    action: (...args: A) => Promise<CartResult>,
): { run: (...args: A) => Promise<CartResult>; isPending: boolean } {
    const client = useQueryClient();
    const runAction = useActionRunner();
    const mutation = useMutation<CartResult, never, A>({
        mutationFn: (args) => runAction(() => action(...args)),
        onSuccess: (result) => {
            if (result.ok) client.setQueryData(keys.cart(), result.data);
            else if (result.cart !== undefined) client.setQueryData(keys.cart(), result.cart);
        },
    });
    const { mutateAsync } = mutation;
    const run = useCallback((...args: A) => mutateAsync(args), [mutateAsync]);
    return { run, isPending: mutation.isPending };
}

/**
 * Every cart write, bound to the cache. Each entry is a {@link useCartAction} — `run(...)` resolves
 * to the action's `CartResult`, `isPending` is per action.
 */
export function useCartActions() {
    return {
        add: useCartAction(addToCart),
        updateLine: useCartAction(updateCartLine),
        removeLine: useCartAction(removeCartLine),
        acceptCurrentPrice: useCartAction(acceptCurrentPrice),
        saveForLater: useCartAction(saveForLater),
        moveSavedToCart: useCartAction(moveSavedToCart),
        removeSaved: useCartAction(removeSaved),
        applyCoupon: useCartAction(applyCoupon),
        removeCoupon: useCartAction(removeCoupon),
        setDestination: useCartAction(setCartDestination),
        selectShippingRate: useCartAction(selectShippingRate),
        selectDeliverySlot: useCartAction(selectDeliverySlot),
    };
}

/** The cart line for a product (and variation), if it is already in the cart. */
export function useCartLineFor(productId: number, variationId: number | null = null) {
    const { cart } = useCart();
    return cart?.items.find((line) => line.product_id === productId && (line.variation_id ?? null) === variationId) ?? null;
}

/**
 * Optimistic, debounced quantity for one cart line (the stepper behaviour): `value` follows taps
 * immediately; one `updateCartLine` goes out when the shopper stops tapping for
 * {@link QUANTITY_SETTLE_MS}, and none when they end where they started. On failure the line
 * adopts the cart the API returned and `error` carries the message. `remove()` deletes the line.
 */
export function useLineQuantity(line: { id: number; quantity: number } & Pick<LineStateLike, "max_quantity">) {
    const update = useCartAction(updateCartLine);
    const removeAction = useCartAction(removeCartLine);
    const [pending, setPending] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const value = pending ?? line.quantity;

    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current);
        },
        [],
    );

    const commit = useCallback(
        async (next: number) => {
            timer.current = null;
            if (next === line.quantity) {
                setPending(null);
                return;
            }
            const result = await update.run(line.id, next);
            setPending(null);
            setError(result.ok ? null : result.error);
        },
        [line.id, line.quantity, update],
    );

    const setValue = useCallback(
        (requested: number) => {
            const next = clampToLimit(requested, line);
            setPending(next);
            setError(null);
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void commit(next), QUANTITY_SETTLE_MS);
        },
        [commit, line],
    );

    const remove = useCallback(async () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        const result = await removeAction.run(line.id);
        setPending(null);
        setError(result.ok ? null : result.error);
        return result;
    }, [line.id, removeAction]);

    return {
        value,
        setValue,
        remove,
        error,
        /** True while a change waits to be sent or is in flight. */
        isSyncing: pending !== null || update.isPending || removeAction.isPending,
    };
}
