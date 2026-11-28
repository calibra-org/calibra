"use client";

import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

import { KeyboardShortcuts } from "#/components/KeyboardShortcuts";
import { ShopActionDialogs, type ShopActionRequest } from "#/components/shop/ShopActionDialogs";

import { CommandMenu } from "./command-menu";

interface PaletteApi {
    /** Open the command palette from anywhere under the provider (Topbar search, ⌘K hint, …). */
    open: () => void;
    /** Open the keyboard-shortcuts cheatsheet. */
    openShortcuts: () => void;
}

const PaletteContext = createContext<PaletteApi | null>(null);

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
            <CommandMenu
                open={isOpen}
                onOpenChange={setIsOpen}
                userId={userId}
                session={session}
                onAction={setAction}
                onShortcuts={openShortcuts}
            />
            <KeyboardShortcuts onOpenPalette={open} onTogglePalette={toggle} helpOpen={helpOpen} onHelpOpenChange={setHelpOpen} />
            <ShopActionDialogs request={action} onClose={() => setAction(null)} />
        </PaletteContext.Provider>
    );
}
