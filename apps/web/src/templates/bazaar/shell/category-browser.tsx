"use client";

import { useTranslations } from "next-intl";
import Image from "next/image";
import { type ReactElement, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import type { CategoryNode } from "../lib/category-tree";
import { CategoryIcon } from "../ui/category-icon";
import { ChevronForward } from "../ui/layout";
import { Sheet } from "../ui/sheet";
import { FOCUS_RING } from "../ui/styles";

function Tile({ node, onNavigate }: { node: CategoryNode; onNavigate?: () => void }) {
    return (
        <ShopLink
            href={node.href}
            onClick={onNavigate}
            className={cn("flex flex-col items-center gap-1.5 rounded-tile p-1 text-center", FOCUS_RING)}
        >
            <span className="relative grid size-16 place-items-center overflow-hidden rounded-tile bg-accent-soft text-accent-ink">
                {node.image ? (
                    <Image src={node.image} alt="" fill sizes="64px" className="object-contain p-1.5 mix-blend-multiply" />
                ) : (
                    <CategoryIcon node={node} strokeWidth={1.75} className="size-7" />
                )}
            </span>
            <span className="line-clamp-2 text-caption leading-5 font-medium text-foreground">{node.name}</span>
        </ShopLink>
    );
}

/**
 * The two-pane category browser (the mobile "categories" screen): root categories in a narrow rail
 * at the start (active one marked with an accent bar), the selected root's level-2 groups at the end:
 * childless groups as one tile grid, the others as titled sections of level-3 tiles. Used by the `/categories` page and by {@link CategorySheet}.
 */
export function CategoryBrowser({
    tree,
    onNavigate,
    className,
}: {
    tree: CategoryNode[];
    onNavigate?: () => void;
    className?: string;
}) {
    const t = useTranslations("bazaar.shell");
    const [activeId, setActiveId] = useState<number | null>(tree[0]?.id ?? null);
    const active = tree.find((node) => node.id === activeId) ?? tree[0];
    if (!active) return null;
    /** Level-2 groups without children read best as one tile grid; a root without groups tiles itself. */
    const leaves = active.children.length === 0 ? [active] : active.children.filter((group) => group.children.length === 0);
    const branches = active.children.filter((group) => group.children.length > 0);
    return (
        <div className={cn("flex min-h-0", className)}>
            <ul
                role="tablist"
                aria-orientation="vertical"
                aria-label={t("categories")}
                className="w-22 shrink-0 overflow-y-auto border-e border-divider bg-muted"
            >
                {tree.map((node) => {
                    const selected = node.id === active.id;
                    return (
                        <li key={node.id} role="presentation">
                            <button
                                type="button"
                                role="tab"
                                aria-selected={selected}
                                onClick={() => setActiveId(node.id)}
                                className={cn(
                                    "relative flex min-h-18 w-full flex-col items-center justify-center gap-1 px-1 py-2 text-center text-caption leading-5",
                                    FOCUS_RING,
                                    selected
                                        ? "bg-surface font-bold text-accent-ink before:absolute before:inset-y-2 before:start-0 before:w-1 before:rounded-e-pill before:bg-accent"
                                        : "text-muted-foreground",
                                )}
                            >
                                {node.image ? (
                                    <span className="relative size-7">
                                        <Image src={node.image} alt="" fill sizes="28px" className="object-contain" />
                                    </span>
                                ) : (
                                    <CategoryIcon node={node} className="size-5" />
                                )}
                                <span className="line-clamp-2">{node.name}</span>
                            </button>
                        </li>
                    );
                })}
            </ul>
            <div role="tabpanel" aria-label={active.name} className="min-w-0 flex-1 overflow-y-auto px-3 py-3">
                <ShopLink
                    href={active.href}
                    onClick={onNavigate}
                    className={cn(
                        "mb-3 flex items-center gap-1 rounded-control text-body-sm font-bold text-accent-ink",
                        FOCUS_RING,
                    )}
                >
                    {t("allOf", { name: active.name })}
                    <ChevronForward className="size-3.5" />
                </ShopLink>
                <div className="flex flex-col gap-5">
                    {leaves.length > 0 ? (
                        <div className="grid grid-cols-3 gap-x-2 gap-y-3">
                            {leaves.map((leaf) => (
                                <Tile key={leaf.id} node={leaf} onNavigate={onNavigate} />
                            ))}
                        </div>
                    ) : null}
                    {branches.map((group) => (
                        <section key={group.id} aria-label={group.name}>
                            <ShopLink
                                href={group.href}
                                onClick={onNavigate}
                                className={cn(
                                    "mb-2 flex items-center justify-between rounded-control text-body font-bold",
                                    FOCUS_RING,
                                )}
                            >
                                {group.name}
                                <ChevronForward className="size-3.5 text-muted-foreground" />
                            </ShopLink>
                            <div className="grid grid-cols-3 gap-x-2 gap-y-3">
                                {group.children.map((leaf) => (
                                    <Tile key={leaf.id} node={leaf} onNavigate={onNavigate} />
                                ))}
                            </div>
                        </section>
                    ))}
                </div>
            </div>
        </div>
    );
}

/** The category browser in a full-screen sheet, opened by `trigger` (any element). */
export function CategorySheet({ tree, trigger }: { tree: CategoryNode[]; trigger: ReactElement }) {
    const t = useTranslations("bazaar.shell");
    const [open, setOpen] = useState(false);
    return (
        <Sheet side="full" open={open} onOpenChange={setOpen} trigger={trigger} title={t("categories")} bodyClassName="flex p-0">
            <CategoryBrowser tree={tree} onNavigate={() => setOpen(false)} className="flex-1" />
        </Sheet>
    );
}
