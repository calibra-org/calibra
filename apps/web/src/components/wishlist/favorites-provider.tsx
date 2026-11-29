"use client";

import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

interface FavoritesState {
    /** Whether a shopper is signed in (guests are sent to sign in on their first heart). */
    signedIn: boolean;
    /** Products the server holds on the default list (updated once a heart change is saved). */
    has: (productId: number) => boolean;
    /** Record a saved change so every heart for the product agrees. */
    commit: (productId: number, on: boolean) => void;
}

const FavoritesContext = createContext<FavoritesState>({ signedIn: false, has: () => false, commit: () => {} });

/**
 * The hearts' shared source of truth: the default list's product ids, loaded once per request by the
 * layout. Every heart on the page (card, product page, rail) reads it, so tapping one updates the
 * others once the change is saved.
 */
export function FavoritesProvider({ initial, children }: { initial: number[] | null; children: ReactNode }) {
    const [ids, setIds] = useState<Set<number>>(() => new Set(initial ?? []));
    const commit = useCallback((productId: number, on: boolean) => {
        setIds((current) => {
            if (current.has(productId) === on) return current;
            const next = new Set(current);
            if (on) next.add(productId);
            else next.delete(productId);
            return next;
        });
    }, []);
    const value = useMemo<FavoritesState>(
        () => ({ signedIn: initial !== null, has: (productId) => ids.has(productId), commit }),
        [ids, initial, commit],
    );
    return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites(): FavoritesState {
    return useContext(FavoritesContext);
}
