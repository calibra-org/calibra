"use client";

import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
    acceptCurrentPrice,
    addToCart,
    applyCoupon,
    type CartResult,
    moveSavedToCart,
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
import { noteCartAdd } from "#/lib/recs/measure";
import { useActionRunner } from "#/lib/use-action";

import { bffUrl, fetchBff } from "./bff";
import { keys } from "./keys";
import { cartQueryEnabled, shouldOpenCart } from "./query-policy";

/** How long a quantity stepper waits for the shopper to stop tapping before it saves. */
export const QUANTITY_SETTLE_MS = 450;

/** The cart as the storefront's GET route handler reads it (`null`: this browser has none yet). */
export function fetchCart(locale: string, signal?: AbortSignal): Promise<Cart | null> {
    return fetchBff<Cart | null>(bffUrl("/api/cart", locale), signal);
}

/**
 * The shopper's cart. Seeded once by `SessionSeed` from the layout's `getCart()` (no request on
 * load) and replaced by every cart mutation's result, so every badge, mini-cart and summary on the
 * page agrees without a server re-render. Never refetched on its own, except after the tab was
 * hidden for a while (`QueryProvider`: another tab may have changed it). `refetch()` re-reads it
 * through `GET /api/cart` (the "try again" after a failed sync). Until the seed hole lands the
 * query stays idle (`cartQueryEnabled`): the shell's badge mounts first and must not fetch what the
 * hole is already streaming.
 */
export function useCart(): { cart: Cart | null; count: number; refetch: () => Promise<unknown>; isFetching: boolean } {
    const locale = useLocale();
    const client = useQueryClient();
    const { data, refetch, isFetching } = useQuery<Cart | null>({
        queryKey: keys.cart(),
        queryFn: ({ signal }) => fetchCart(locale, signal),
        staleTime: Number.POSITIVE_INFINITY,
        refetchOnMount: false,
        enabled: cartQueryEnabled(client.getQueryState(keys.cart())?.dataUpdatedAt),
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
    const isPending = mutation.isPending;
    return useMemo(() => ({ run, isPending }), [run, isPending]);
}

/**
 * Open the browser's cart (`POST /api/cart`) when the cache says it has none yet, so the cart cookie
 * is set by a route handler before the first add-to-cart action instead of by the action itself
 * (a cookie set in a server action empties Next's whole router cache). Best effort: if it fails the
 * action still creates the cart.
 */
async function openCartIfNone(client: QueryClient, locale: string): Promise<void> {
    if (!shouldOpenCart(client.getQueryData(keys.cart()))) return;
    try {
        const response = await fetch(bffUrl("/api/cart", locale), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
        });
        if (response.ok) client.setQueryData(keys.cart(), ((await response.json()) as { data: Cart | null }).data);
    } catch {
        /** The add-to-cart action creates the cart itself. */
    }
}

/** `addToCart` that opens the cart first when this browser has none (see {@link openCartIfNone}). */
export function useAddToCart(): { run: (input: Parameters<typeof addToCart>[0]) => Promise<CartResult>; isPending: boolean } {
    const client = useQueryClient();
    const locale = useLocale();
    const add = useCallback(
        async (input: Parameters<typeof addToCart>[0]) => {
            await openCartIfNone(client, locale);
            const result = await addToCart(input);
            /** The visit's adds to cart: the recommendation experiment's outcome (`lib/recs/measure.ts`). */
            if (result.ok) noteCartAdd(input.productId);
            return result;
        },
        [client, locale],
    );
    return useCartAction(add);
}

/**
 * Every cart write, bound to the cache. Each entry is a {@link useCartAction} — `run(...)` resolves
 * to the action's `CartResult`, `isPending` is per action.
 */
export function useCartActions() {
    return {
        add: useAddToCart(),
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
 *
 * Taps that land while a save is in flight queue the next save; the optimistic value is only
 * dropped by the save of the LATEST tap (a sequence number), so the stepper never flashes back and
 * `isSyncing` (which holds checkout) stays true until the last value is saved. A value still queued
 * when the line unmounts (navigating to checkout mid-burst) is sent, not dropped.
 */
export function useLineQuantity(line: { id: number; quantity: number } & Pick<LineStateLike, "max_quantity">) {
    const update = useCartAction(updateCartLine);
    const removeAction = useCartAction(removeCartLine);
    const [pending, setPending] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** The value waiting for the settle timer (sent on unmount if the timer never fires). */
    const queued = useRef<number | null>(null);
    /** Bumped on every tap and removal: only the newest operation may clear `pending`. */
    const seq = useRef(0);
    /** The latest props/actions, read by timers scheduled under older renders. */
    const latest = useRef({ lineId: line.id, quantity: line.quantity, update });
    useEffect(() => {
        latest.current = { lineId: line.id, quantity: line.quantity, update };
    });
    const value = pending ?? line.quantity;

    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current);
            const next = queued.current;
            const { lineId, quantity, update: send } = latest.current;
            if (next !== null && next !== quantity) void send.run(lineId, next);
        },
        [],
    );

    const commit = useCallback(async (next: number, ticket: number) => {
        timer.current = null;
        queued.current = null;
        const { lineId, quantity, update: send } = latest.current;
        if (next === quantity) {
            if (ticket === seq.current) setPending(null);
            return;
        }
        const result = await send.run(lineId, next);
        if (ticket !== seq.current) return;
        setPending(null);
        setError(result.ok ? null : result.error);
    }, []);

    const setValue = useCallback(
        (requested: number) => {
            const next = clampToLimit(requested, line);
            const ticket = ++seq.current;
            setPending(next);
            setError(null);
            if (timer.current) clearTimeout(timer.current);
            queued.current = next;
            timer.current = setTimeout(() => void commit(next, ticket), QUANTITY_SETTLE_MS);
        },
        [commit, line],
    );

    const remove = useCallback(async () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        queued.current = null;
        const ticket = ++seq.current;
        const result = await removeAction.run(line.id);
        if (ticket === seq.current) setPending(null);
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
