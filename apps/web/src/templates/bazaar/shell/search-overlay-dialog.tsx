"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId } from "react";

import { useEnterAnimatedOpen } from "../lib/overlay";
import { iconButtonClasses } from "../ui/styles";

import { type SearchData, SearchInput, SearchResults, useCurrentQuery } from "./search";
import { useSearchController } from "./use-search-controller";

/**
 * The mobile search overlay itself (loaded on first open by `SearchOverlay`): a full-screen dialog
 * with the input focused, idle chips and live suggestions. Back/Esc closes it.
 */
export function SearchOverlayDialog({
    tree,
    brands,
    open,
    onOpenChange,
}: SearchData & { open: boolean; onOpenChange: (open: boolean) => void }) {
    const t = useTranslations("bazaar.shell");
    const listId = useId();
    const current = useCurrentQuery();
    const controller = useSearchController({ tree, brands, initialQuery: current, onDone: () => onOpenChange(false) });
    const { setQuery } = controller;
    /** Mounted by the first tap already open: defer one frame so the enter animation plays. */
    const shownOpen = useEnterAnimatedOpen(open) ?? false;

    useEffect(() => {
        if (open) setQuery(current);
    }, [open, current, setQuery]);

    return (
        <Dialog.Root open={shownOpen} onOpenChange={onOpenChange}>
            <Dialog.Portal>
                <Dialog.Popup className="fixed inset-0 z-overlay flex flex-col bg-surface px-safe pt-[env(safe-area-inset-top,0px)] pb-(--keyboard-inset) outline-none motion-layer">
                    <Dialog.Title className="sr-only">{t("search")}</Dialog.Title>
                    <div className="flex shrink-0 items-center gap-2 border-b border-divider px-2 py-2">
                        <Dialog.Close aria-label={t("closeSearch")} className={iconButtonClasses({ size: "lg" })}>
                            <ArrowRight aria-hidden="true" className="size-5 ltr:-scale-x-100" />
                        </Dialog.Close>
                        <SearchInput controller={controller} listId={listId} expanded focusOnMount className="flex-1" />
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
                        <SearchResults controller={controller} tree={tree} listId={listId} open={open} />
                    </div>
                </Dialog.Popup>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
