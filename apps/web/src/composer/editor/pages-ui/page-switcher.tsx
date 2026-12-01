"use client";

import { Combobox } from "@base-ui/react/combobox";
import { pageDefinitionOf } from "@calibra/composer";
import type { DesignTarget } from "@calibra/shared/composer-target";
import { Check, ChevronsUpDown, FilePlus2, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { useLabel } from "../a11y/labels";
import { useEditor, useEditorStore } from "../state/context";
import type { PageSummary } from "../state/store";
import { cn, fieldClasses, ScrollArea } from "../ui";

import { NewPageDialog } from "./new-page-dialog";
import { pageLabel, SEARCH_FROM, type SwitcherItem, switcherGroups } from "./switcher-model";

/**
 * The editor's page switcher (docs/pages.md §7.4): the template's own pages ("Store pages"), then
 * the merchant's content pages ("Your pages", each with its status and an unpublished-changes dot),
 * then "New page…". A Base UI Combobox; its search box shows once there are more than eight pages.
 * Switching flushes pending saves first and keeps `?page=` in the address bar. On a template that
 * cannot compose pages it is the fixed-page list only.
 */
const STATUS_DOT: Record<PageSummary["display_status"], string> = {
    published: "bg-success",
    hidden: "bg-muted-foreground",
    draft: "bg-warning",
    scheduled: "bg-info",
    trashed: "bg-danger",
};

const NEW_PAGE = "__new__";

function StatusDots({ item }: { item: SwitcherItem }) {
    const t = useTranslations("composer.editor.pages");
    if (!item.status) return null;
    return (
        <span className="flex shrink-0 items-center gap-1">
            {item.unpublished ? (
                <span className="rounded-pill bg-warning-soft px-1.5 text-caption font-bold text-warning-ink">
                    {t("unpublished")}
                </span>
            ) : null}
            <span aria-hidden="true" className={cn("size-2 rounded-full", STATUS_DOT[item.status])} />
            <span className="sr-only">{t(`status.${item.status}`)}</span>
        </span>
    );
}

export function PageSwitcher({ onSwitch }: { onSwitch?: () => void }) {
    const t = useTranslations("composer.editor.pages");
    const label = useLabel();
    const locale = useLocale();
    const store = useEditorStore();
    const manifest = useEditor((s) => s.manifest);
    const target = useEditor((s) => s.target);
    const pageTarget = useEditor((s) => s.pageTarget);
    const pages = useEditor((s) => s.pages);
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [creating, setCreating] = useState(false);
    const composable = manifest.contentPage !== undefined;

    useEffect(() => {
        if (composable && pages === null) void store.loadPages();
    }, [composable, pages, store]);

    const fixed = useMemo(
        () => Object.values(manifest.pages).map((definition) => ({ key: definition.key, label: label(definition.label) })),
        [manifest, label],
    );
    const groups = useMemo(
        () => switcherGroups({ fixed, pages: pages ?? [], locale, query: open ? query : "" }),
        [fixed, pages, locale, query, open],
    );
    const searchable = (pages?.length ?? 0) > SEARCH_FROM;

    const current =
        target.kind === "page"
            ? pageTarget
                ? pageLabel(pageTarget.meta, locale)
                : label(pageDefinitionOf(manifest, "content")?.label ?? "")
            : (fixed.find((page) => page.key === target.key)?.label ?? "");

    const go = async (next: DesignTarget) => {
        setOpen(false);
        setQuery("");
        onSwitch?.();
        const ok = await store.openTarget(next);
        if (!ok) return;
        const url = new URL(window.location.href);
        url.searchParams.set("page", next.kind === "page" ? `page:${next.id}` : next.key);
        window.history.replaceState(window.history.state, "", url);
    };

    const itemClass =
        "flex min-h-10 cursor-default items-center gap-2 rounded-control px-2 text-body-sm outline-none select-none data-highlighted:bg-muted";

    const row = (item: SwitcherItem) => (
        <Combobox.Item key={item.value} value={item} className={itemClass} data-testid={`composer-page-${item.value}`}>
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            <StatusDots item={item} />
            {(item.target.kind === "page" && target.kind === "page" && item.target.id === target.id) ||
            (item.target.kind === "fixed" && target.kind === "fixed" && item.target.key === target.key) ? (
                <Check aria-hidden="true" className="size-4 shrink-0 text-accent-ink" />
            ) : null}
        </Combobox.Item>
    );

    return (
        <>
            <Combobox.Root
                open={open}
                onOpenChange={setOpen}
                inputValue={query}
                onInputValueChange={(next) => setQuery(next)}
                value={null}
                onValueChange={(next) => {
                    const item = next as SwitcherItem | typeof NEW_PAGE | null;
                    if (item === NEW_PAGE) {
                        setOpen(false);
                        setCreating(true);
                        return;
                    }
                    if (item) void go(item.target);
                }}
            >
                <Combobox.Trigger
                    aria-label={t("switch", { page: current })}
                    className={fieldClasses({ className: "flex h-9 w-full min-w-0 items-center gap-2 text-start" })}
                    data-testid="composer-page-switcher"
                >
                    <span className="min-w-0 flex-1 truncate">{current}</span>
                    <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 opacity-60" />
                </Combobox.Trigger>
                <Combobox.Portal>
                    <Combobox.Positioner sideOffset={6} align="start" collisionPadding={12} className="z-toast">
                        <Combobox.Popup className="w-72 overflow-hidden rounded-tile border border-divider bg-surface text-foreground shadow-popover outline-none motion-popover">
                            {searchable ? (
                                <div className="flex items-center gap-2 border-b border-divider px-3 py-2">
                                    <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                                    <Combobox.Input
                                        placeholder={t("search")}
                                        className="h-8 min-w-0 flex-1 bg-transparent text-field outline-none placeholder:text-muted-foreground"
                                        data-testid="composer-page-search"
                                    />
                                </div>
                            ) : null}
                            <ScrollArea className="max-h-[min(24rem,60dvh)]">
                                <Combobox.List className="flex flex-col p-1">
                                    {groups.fixed.length > 0 ? (
                                        <Combobox.Group>
                                            <Combobox.GroupLabel className="px-2 pt-2 pb-1 text-caption font-bold text-muted-foreground">
                                                {t("storePages")}
                                            </Combobox.GroupLabel>
                                            {groups.fixed.map(row)}
                                        </Combobox.Group>
                                    ) : null}
                                    {composable ? (
                                        <Combobox.Group>
                                            <Combobox.GroupLabel className="px-2 pt-3 pb-1 text-caption font-bold text-muted-foreground">
                                                {t("yourPages")}
                                            </Combobox.GroupLabel>
                                            {groups.pages.length > 0 ? (
                                                groups.pages.map(row)
                                            ) : (
                                                <div className="px-2 py-2 text-body-sm text-muted-foreground">
                                                    {query ? t("noResults") : t("none")}
                                                </div>
                                            )}
                                        </Combobox.Group>
                                    ) : null}
                                    {composable && writable ? (
                                        <Combobox.Item
                                            value={NEW_PAGE}
                                            className={cn(
                                                itemClass,
                                                "mt-1 border-t border-divider pt-1 font-bold text-accent-ink",
                                            )}
                                            data-testid="composer-page-new"
                                        >
                                            <FilePlus2 aria-hidden="true" className="size-4 shrink-0" />
                                            {t("new")}
                                        </Combobox.Item>
                                    ) : null}
                                </Combobox.List>
                            </ScrollArea>
                        </Combobox.Popup>
                    </Combobox.Positioner>
                </Combobox.Portal>
            </Combobox.Root>
            <NewPageDialog open={creating} onOpenChange={setCreating} />
        </>
    );
}
