"use client";

import { NavigationMenu } from "@base-ui/react/navigation-menu";
import { LayoutGrid, Menu as MenuIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { useState } from "react";

import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/templates/bazaar/lib/cn";

import type { CategoryNode } from "../lib/category-tree";
import { ChevronForward } from "../ui/layout";
import { FOCUS_RING } from "../ui/styles";

/** A root category's icon: its image thumbnail when the API sends one, else a neutral grid glyph. */
function CategoryGlyph({ node }: { node: CategoryNode }) {
    if (node.image) {
        return (
            <span className="relative size-6 shrink-0 overflow-hidden rounded-[0.3rem]">
                <Image src={node.image} alt="" fill sizes="24px" className="object-contain" />
            </span>
        );
    }
    return <LayoutGrid aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />;
}

function MenuLink({
    href,
    className,
    children,
    onActivate,
}: {
    href: string;
    className?: string;
    children: React.ReactNode;
    onActivate?: () => void;
}) {
    return (
        <NavigationMenu.Link
            render={<Link href={href} />}
            onPointerEnter={onActivate}
            onFocus={onActivate}
            className={cn("rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
        >
            {children}
        </NavigationMenu.Link>
    );
}

/**
 * The desktop category mega menu on Base UI NavigationMenu (hover with a short delay, click, and full
 * keyboard support; Esc closes). A ~1100px panel under the nav row: the root categories down the
 * start edge (hover or focus switches the content), and the active root's "all of ‹root›" link, level-2
 * headings and level-3 links flowing in four columns. Built from the server's category tree.
 */
export function MegaMenu({ tree }: { tree: CategoryNode[] }) {
    const t = useTranslations("bazaar.shell");
    const [activeId, setActiveId] = useState<number | null>(tree[0]?.id ?? null);
    const active = tree.find((node) => node.id === activeId) ?? tree[0];
    if (!active) return null;

    return (
        <NavigationMenu.Root delay={120} closeDelay={150} className="relative">
            <NavigationMenu.List className="flex">
                <NavigationMenu.Item>
                    <NavigationMenu.Trigger
                        className={cn(
                            "relative flex h-11 items-center gap-2 px-1 text-body font-bold text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:scale-x-0 after:bg-accent after:transition-transform data-popup-open:after:scale-x-100",
                            FOCUS_RING,
                        )}
                    >
                        <MenuIcon aria-hidden="true" className="size-5" />
                        {t("categories")}
                    </NavigationMenu.Trigger>
                    <NavigationMenu.Content className="flex h-[min(70dvh,35rem)] w-[min(68rem,calc(100vw-3rem))]">
                        <ul className="w-56 shrink-0 overflow-y-auto border-e border-divider py-2">
                            {tree.map((node) => {
                                const isActive = node.id === active.id;
                                return (
                                    <li key={node.id}>
                                        <MenuLink
                                            href={node.href}
                                            onActivate={() => setActiveId(node.id)}
                                            className={cn(
                                                "flex h-11 items-center gap-3 px-4 text-body",
                                                isActive
                                                    ? "bg-muted font-bold text-accent-ink"
                                                    : "text-foreground hover:bg-muted",
                                            )}
                                        >
                                            <CategoryGlyph node={node} />
                                            <span className="min-w-0 flex-1 truncate">{node.name}</span>
                                        </MenuLink>
                                    </li>
                                );
                            })}
                        </ul>
                        <div className="min-w-0 flex-1 overflow-y-auto p-5">
                            <MenuLink
                                href={active.href}
                                className="mb-4 inline-flex items-center gap-1 text-body-sm font-bold text-accent-ink hover:underline"
                            >
                                {t("allOf", { name: active.name })}
                                <ChevronForward className="size-3.5" />
                            </MenuLink>
                            {active.children.length > 0 ? (
                                <div className="columns-4 gap-6">
                                    {active.children.map((child) => (
                                        <section key={child.id} className="mb-5 break-inside-avoid">
                                            <MenuLink
                                                href={child.href}
                                                className="flex items-center gap-1 border-s-2 border-accent ps-2 text-body font-bold text-foreground hover:text-accent-ink"
                                            >
                                                {child.name}
                                                <ChevronForward className="size-3.5 text-muted-foreground" />
                                            </MenuLink>
                                            {child.children.length > 0 ? (
                                                <ul className="mt-1">
                                                    {child.children.map((leaf) => (
                                                        <li key={leaf.id}>
                                                            <MenuLink
                                                                href={leaf.href}
                                                                className="block py-1.5 ps-2.5 text-body-sm text-muted-foreground hover:text-accent-ink"
                                                            >
                                                                {leaf.name}
                                                            </MenuLink>
                                                        </li>
                                                    ))}
                                                </ul>
                                            ) : null}
                                        </section>
                                    ))}
                                </div>
                            ) : (
                                <MenuLink
                                    href={active.href}
                                    className="flex h-40 flex-col items-center justify-center gap-3 rounded-banner bg-muted text-body font-bold text-foreground hover:text-accent-ink"
                                >
                                    <CategoryGlyph node={active} />
                                    {t("browseCategory", { name: active.name })}
                                </MenuLink>
                            )}
                        </div>
                    </NavigationMenu.Content>
                </NavigationMenu.Item>
            </NavigationMenu.List>
            <NavigationMenu.Portal>
                <NavigationMenu.Backdrop className="fixed inset-x-0 top-(--sticky-top) bottom-0 z-header bg-scrim transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
                <NavigationMenu.Positioner side="bottom" align="start" sideOffset={0} collisionPadding={24} className="z-overlay">
                    <NavigationMenu.Popup className="overflow-hidden rounded-b-tile border border-t-0 border-divider bg-surface shadow-popover outline-none transition-[opacity,translate] duration-150 data-ending-style:-translate-y-1 data-ending-style:opacity-0 data-starting-style:-translate-y-1 data-starting-style:opacity-0">
                        <NavigationMenu.Viewport />
                    </NavigationMenu.Popup>
                </NavigationMenu.Positioner>
            </NavigationMenu.Portal>
        </NavigationMenu.Root>
    );
}
