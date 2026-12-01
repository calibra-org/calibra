"use client";

import { useTranslations } from "next-intl";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { Kbd } from "#/components/ui/command-palette";
import { Search } from "#/icons";
import { cn } from "#/lib/utils";

import { CommandMenu } from "./command-menu";
import { useModKeyLabel } from "./use-mod-key";

interface CommandMenuApi {
    /** Opens the palette at a fresh root page. */
    open: () => void;
}

const CommandMenuContext = createContext<CommandMenuApi | null>(null);

/** The palette opener. Throws outside {@link CommandMenuProvider}. */
export function useCommandMenu(): CommandMenuApi {
    const ctx = useContext(CommandMenuContext);
    if (ctx === null) throw new Error("useCommandMenu must be used within <CommandMenuProvider>");
    return ctx;
}

/**
 * Mounts the command palette once for the authenticated shell and binds ⌘K / Ctrl K globally (it
 * toggles, and works from inside text fields — the chord can't collide with typing). The palette
 * stays mounted so Base UI can animate each open; `session` resets it to the root per opening.
 */
export function CommandMenuProvider({ userId, children }: { userId: number | string; children: ReactNode }) {
    const [isOpen, setIsOpen] = useState(false);
    const [session, setSession] = useState(0);

    const open = useCallback(() => {
        setSession((s) => s + 1);
        setIsOpen(true);
    }, []);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
            event.preventDefault();
            setIsOpen((current) => {
                if (!current) setSession((s) => s + 1);
                return !current;
            });
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    const api = useMemo(() => ({ open }), [open]);

    return (
        <CommandMenuContext.Provider value={api}>
            {children}
            <CommandMenu open={isOpen} onOpenChange={setIsOpen} userId={userId} session={session} />
        </CommandMenuContext.Provider>
    );
}

/**
 * The topbar's search field, now the palette trigger: looks like an input, opens the palette on click
 * and shows the platform's shortcut (⌘K on Apple, Ctrl K elsewhere). Icon-only below `sm`.
 */
export function CommandMenuTrigger({ className }: { className?: string }) {
    const t = useTranslations("Command");
    const { open } = useCommandMenu();
    const mod = useModKeyLabel();
    return (
        <button
            type="button"
            onClick={open}
            aria-label={t("open")}
            aria-keyshortcuts={mod === "⌘" ? "Meta+K" : "Control+K"}
            data-testid="topbar-search"
            className={cn(
                "flex h-9 items-center gap-2 rounded-md text-muted-foreground text-sm outline-none transition-colors motion-reduce:transition-none",
                "focus-visible:ring-[3px] focus-visible:ring-ring/50",
                /** Below `sm`: a ghost icon button like the rest of the bar. From `sm`: a quiet field. */
                "w-9 justify-center hover:bg-accent hover:text-accent-foreground",
                "sm:w-auto sm:justify-start sm:border sm:border-border sm:bg-muted/50 sm:ps-3 sm:pe-1.5 sm:hover:bg-muted sm:hover:text-foreground",
                "sm:focus-visible:border-ring",
                className,
            )}
        >
            <Search className="size-4 shrink-0" aria-hidden="true" />
            <span className="hidden flex-1 truncate text-start sm:inline">{t("trigger")}</span>
            <span dir="ltr" className="ms-auto hidden items-center gap-0.5 sm:flex" aria-hidden="true">
                <Kbd className="h-6 min-w-6 bg-background font-sans text-[0.6875rem]">{mod}</Kbd>
                <Kbd className="h-6 min-w-6 bg-background font-sans text-[0.6875rem]">K</Kbd>
            </span>
        </button>
    );
}
