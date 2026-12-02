"use client";

import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { Kbd } from "#/components/ui/command-palette";
import { Search } from "#/icons";
import { cn } from "#/lib/utils";

import { useModKeyLabel } from "./use-mod-key";

interface CommandMenuApi {
    /** Opens the palette at a fresh root page. */
    open: () => void;
}

const CommandMenuContext = createContext<CommandMenuApi | null>(null);

/**
 * The palette (its commands, fuzzy ranking and memory) is its own chunk, out of every page's first
 * load: it is fetched once the page is idle, or at once when ⌘K / the search field asks for it
 * first. Client-only; it renders nothing until opened.
 */
const loadCommandMenu = () => import("./command-menu").then((m) => m.CommandMenu);
const CommandMenu = dynamic(loadCommandMenu, { ssr: false });

/** Runs `fn` when the browser is idle (a short timeout where `requestIdleCallback` is missing). */
function whenIdle(fn: () => void): () => void {
    if (typeof window.requestIdleCallback === "function") {
        const id = window.requestIdleCallback(fn, { timeout: 3000 });
        return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(fn, 1500);
    return () => window.clearTimeout(id);
}

/** The palette opener. Throws outside {@link CommandMenuProvider}. */
export function useCommandMenu(): CommandMenuApi {
    const ctx = useContext(CommandMenuContext);
    if (ctx === null) throw new Error("useCommandMenu must be used within <CommandMenuProvider>");
    return ctx;
}

/**
 * Mounts the command palette once for the authenticated shell and binds ⌘K / Ctrl K globally (it
 * toggles, and works from inside text fields — the chord can't collide with typing). The palette
 * stays mounted so Base UI can animate each open; `session` resets it to the root per opening. It
 * mounts once the page is idle (so its chunk loads after hydration, never inside it), or on the
 * first open if that comes sooner.
 */
export function CommandMenuProvider({ userId, children }: { userId: number | string; children: ReactNode }) {
    const [isOpen, setIsOpen] = useState(false);
    const [session, setSession] = useState(0);
    const [mounted, setMounted] = useState(false);
    useEffect(() => whenIdle(() => setMounted(true)), []);

    const open = useCallback(() => {
        setMounted(true);
        setSession((s) => s + 1);
        setIsOpen(true);
    }, []);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.key ?? "").toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey)
                return;
            event.preventDefault();
            setMounted(true);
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
            {mounted ? <CommandMenu open={isOpen} onOpenChange={setIsOpen} userId={userId} session={session} /> : null}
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
                "flex h-7 items-center gap-2 rounded-md text-muted-foreground text-ui outline-none pointer-coarse:h-8",
                "transition-[color,border-color,box-shadow] duration-150 hover:duration-0 motion-reduce:transition-none",
                /** Below `sm`: a ghost icon button like the rest of the bar. From `sm`: the filled field of the approved prototype (spec §4.4). */
                "w-7 justify-center hover:bg-accent hover:text-accent-foreground",
                "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:outline-offset-2",
                "sm:h-[34px] sm:w-auto sm:justify-start sm:gap-2 sm:border sm:border-input sm:bg-field sm:px-2.5 sm:text-faint sm:shadow-xs",
                "sm:hover:border-input-hover sm:hover:bg-field sm:hover:text-faint",
                "sm:focus-visible:border-ring sm:focus-visible:outline-none sm:focus-visible:ring-[3px] sm:focus-visible:ring-focus-halo",
                className,
            )}
        >
            <Search className="size-4 shrink-0 text-faint" aria-hidden="true" />
            <span className="hidden flex-1 truncate text-start sm:inline">{t("trigger")}</span>
            <span dir="ltr" className="ms-auto hidden items-center gap-[3px] sm:flex" aria-hidden="true">
                <Kbd className="h-[18px] min-w-5 rounded-sm border-table-rule bg-card px-1 font-semibold text-[10.5px] text-faint">
                    {mod}
                </Kbd>
                <Kbd className="h-[18px] min-w-5 rounded-sm border-table-rule bg-card px-1 font-semibold text-[10.5px] text-faint">
                    K
                </Kbd>
            </span>
        </button>
    );
}
