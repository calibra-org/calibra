"use client";

import dynamic from "next/dynamic";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { KeyboardShortcuts } from "#/components/KeyboardShortcuts";
import type { ShopActionRequest } from "#/components/shop/ShopActionDialogs";

interface PaletteApi {
    /** Open the command palette from anywhere under the provider (Topbar search, ⌘K hint, …). */
    open: () => void;
    /** Open the keyboard-shortcuts cheatsheet. */
    openShortcuts: () => void;
}

const PaletteContext = createContext<PaletteApi | null>(null);

/**
 * The palette (its commands, ranking and memory) and the reason dialogs are chunks of their own, out of
 * every page's first load: fetched once the page is idle, or at once when ⌘K, the search button or an
 * action asks first.
 */
const CommandMenu = dynamic(() => import("./command-menu").then((module) => module.CommandMenu), { ssr: false });
const ShopActionDialogs = dynamic(
    () => import("#/components/shop/ShopActionDialogs").then((module) => module.ShopActionDialogs),
    { ssr: false },
);

/** Runs `fn` when the browser is idle (a short timeout where `requestIdleCallback` is missing). */
function whenIdle(fn: () => void): () => void {
    if (typeof window.requestIdleCallback === "function") {
        const id = window.requestIdleCallback(fn, { timeout: 3000 });
        return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(fn, 1500);
    return () => window.clearTimeout(id);
}

/** Access the command palette opener. Throws outside {@link CommandProvider}. */
export function useCommandPalette(): PaletteApi {
    const ctx = useContext(PaletteContext);
    if (ctx === null) throw new Error("useCommandPalette must be used within <CommandProvider>");
    return ctx;
}

/**
 * Mounts the ⌘K command palette, the global keyboard manager and the palette's reason dialogs once,
 * and exposes an `open()` opener to the authenticated shell. Wrap the console layout in this so every
 * route gets the palette. `userId` scopes the palette's per-device recents.
 */
export function CommandProvider({ userId, children }: { userId: number | string; children: ReactNode }) {
    const [isOpen, setIsOpen] = useState(false);
    const [session, setSession] = useState(0);
    const [helpOpen, setHelpOpen] = useState(false);
    /** Lifecycle + impersonation never fire straight from the palette (C10) — each opens its reason dialog. */
    const [action, setAction] = useState<ShopActionRequest | null>(null);
    const [mounted, setMounted] = useState(false);
    useEffect(() => whenIdle(() => setMounted(true)), []);

    const open = useCallback(() => {
        setIsOpen((current) => {
            if (!current) setSession((s) => s + 1);
            return true;
        });
    }, []);
    const toggle = useCallback(() => {
        setIsOpen((current) => {
            if (!current) setSession((s) => s + 1);
            return !current;
        });
    }, []);
    const openShortcuts = useCallback(() => setHelpOpen(true), []);

    const api = useMemo<PaletteApi>(() => ({ open, openShortcuts }), [open, openShortcuts]);

    return (
        <PaletteContext.Provider value={api}>
            {children}
            {mounted || isOpen ? (
                <CommandMenu
                    open={isOpen}
                    onOpenChange={setIsOpen}
                    userId={userId}
                    session={session}
                    onAction={setAction}
                    onShortcuts={openShortcuts}
                />
            ) : null}
            <KeyboardShortcuts onOpenPalette={open} onTogglePalette={toggle} helpOpen={helpOpen} onHelpOpenChange={setHelpOpen} />
            {mounted || action !== null ? <ShopActionDialogs request={action} onClose={() => setAction(null)} /> : null}
        </PaletteContext.Provider>
    );
}
