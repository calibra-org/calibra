"use client";

import { NavigationMenu } from "@base-ui/react/navigation-menu";
import { Menu as MenuIcon, PackageSearch } from "lucide-react";
import { useTranslations } from "next-intl";
import {
    createContext,
    type KeyboardEvent as ReactKeyboardEvent,
    type ReactNode,
    use,
    useCallback,
    useEffect,
    useId,
    useRef,
    useState,
} from "react";

import type { CardProduct } from "#/lib/client/card-product";
import { useProductList } from "#/lib/client/use-infinite-products";
import { Link, usePathname, useRouter } from "#/lib/i18n/navigation";
import { productImageSrc } from "#/lib/product-image";
import { cn } from "#/templates/bazaar/lib/cn";

import type { CategoryNode } from "../lib/category-tree";
import { isCurrentPath, type MenuLayout, type MenuSection, menuLayout, rootForPath } from "../lib/mega-menu";
import { railKeyTarget, towardPanelKey } from "../lib/menu-aim";
import { isSoldOut, productHref } from "../lib/product";
import { PriceBlock } from "../product/price-block";
import { ProductImage } from "../product/product-image";
import { CategoryIcon } from "../ui/category-icon";
import { Skeleton } from "../ui/feedback";
import { ChevronForward } from "../ui/layout";
import { ScrollArea } from "../ui/scroll-area";
import { buttonClasses, FOCUS_RING } from "../ui/styles";

import { MEGA_TRIGGER_CLASS } from "./desktop-lazy";
import { useMenuAim } from "./use-menu-aim";

/** Hover-intent delay (ms) before the menu opens: a pointer passing over the trigger does not open it. */
const OPEN_DELAY = 150;
/** Grace period (ms) before the menu closes once the pointer leaves it: a wobble past the edge is forgiven. */
const CLOSE_DELAY = 220;
/** Page scroll (px) while open that closes the menu (the nav row is about to tuck away under it). */
const SCROLL_CLOSE = 64;
/** Best sellers shown for a root without sub-categories, and beside a sparse one. */
const LEAF_PRODUCTS = 8;
const ASIDE_PRODUCTS = 4;

/** Masonry column classes per count (Tailwind needs literal class names). */
const COLUMNS: Record<1 | 2 | 3 | 4, string> = {
    1: "columns-1",
    2: "columns-2",
    3: "columns-3",
    4: "columns-4",
};

/** The `value` of the menu's only item (Base UI NavigationMenu is keyed by item value). */
const ITEM = "categories";

/**
 * A category's icon in a fixed box (so a different glyph can never shift the row): the rail's
 * 24px slot, or a 36px muted well on a tile. The icon is the category's {@link CategoryIcon} (the
 * merchant's pick, else a name-based default), ~20px either way.
 */
function CategoryGlyph({ node, size = "sm" }: { node: CategoryNode; size?: "sm" | "md" }) {
    return (
        <span
            data-category-id={node.id}
            className={cn(
                "grid shrink-0 place-items-center text-muted-foreground",
                size === "sm" ? "size-6" : "size-9 rounded-control bg-muted",
            )}
        >
            <CategoryIcon node={node} className="size-5" />
        </span>
    );
}

/**
 * Prefetches a route once, on the shopper's intent (pointer over or focus on its link) rather than
 * the moment a menu full of links enters the viewport, so a click lands on an already-warm route
 * without the menu fetching dozens of pages nobody visits.
 */
function useIntentPrefetch() {
    const router = useRouter();
    const done = useRef(new Set<string>());
    return useCallback(
        (href: string) => {
            if (done.current.has(href)) return;
            done.current.add(href);
            router.prefetch(href);
        },
        [router],
    );
}

type Prefetch = (href: string) => void;

/**
 * The panel's key handler (the back arrow returns to the root rail), handed to every link inside
 * the panel so the keys are handled on the focused link itself.
 */
const PanelKeysContext = createContext<((event: ReactKeyboardEvent<HTMLElement>) => void) | null>(null);

/** A menu link: closes the menu on click (Base UI), prefetches on intent, marks the current page. */
function MenuLink({
    href,
    prefetch,
    current = false,
    className,
    children,
    ...rest
}: {
    href: string;
    prefetch: Prefetch;
    current?: boolean;
    className?: string;
    children: ReactNode;
} & Omit<NavigationMenu.Link.Props, "href" | "className" | "children" | "render">) {
    const panelKeys = use(PanelKeysContext);
    return (
        <NavigationMenu.Link
            closeOnClick
            onKeyDown={panelKeys ?? undefined}
            {...rest}
            render={<Link href={href} prefetch={false} />}
            aria-current={current ? "page" : undefined}
            onPointerEnter={(event) => {
                prefetch(href);
                rest.onPointerEnter?.(event);
            }}
            onFocus={(event) => {
                prefetch(href);
                rest.onFocus?.(event);
            }}
            className={cn("rounded-control", FOCUS_RING, className)}
        >
            {children}
        </NavigationMenu.Link>
    );
}

/** The "all of ‹root›" link that heads a panel. */
function AllOfLink({ root, prefetch }: { root: CategoryNode; prefetch: Prefetch }) {
    const t = useTranslations("bazaar.shell");
    return (
        <MenuLink
            href={root.href}
            prefetch={prefetch}
            className="inline-flex items-center gap-1 text-body-sm font-bold text-accent-ink hover:underline"
        >
            {t("allOf", { name: root.name })}
            <ChevronForward className="size-3.5" />
        </MenuLink>
    );
}

/** One level-2 heading (straight accent bar) with its capped level-3 links and "N more". */
function Section({ section, pathname, prefetch }: { section: MenuSection; pathname: string; prefetch: Prefetch }) {
    const t = useTranslations("bazaar.shell");
    const { node, links, hidden } = section;
    return (
        <section className="mb-6 break-inside-avoid">
            <MenuLink
                href={node.href}
                prefetch={prefetch}
                current={isCurrentPath(node.href, pathname)}
                className="flex items-center gap-1 text-body font-bold text-foreground before:me-1 before:h-4 before:w-0.5 before:shrink-0 before:bg-accent before:content-[''] hover:text-accent-ink aria-[current=page]:text-accent-ink"
            >
                <span className="min-w-0">{node.name}</span>
                <ChevronForward className="size-3.5 text-muted-foreground" />
            </MenuLink>
            {links.length > 0 ? (
                <ul className="mt-1.5">
                    {links.map((leaf) => (
                        <li key={leaf.id}>
                            <MenuLink
                                href={leaf.href}
                                prefetch={prefetch}
                                current={isCurrentPath(leaf.href, pathname)}
                                className="block py-1.5 ps-2.5 text-body-sm text-muted-foreground transition-colors hover:text-accent-ink aria-[current=page]:font-bold aria-[current=page]:text-accent-ink"
                            >
                                {leaf.name}
                            </MenuLink>
                        </li>
                    ))}
                    {hidden > 0 ? (
                        <li>
                            <MenuLink
                                href={node.href}
                                prefetch={prefetch}
                                className="inline-flex items-center gap-1 py-1.5 ps-2.5 text-body-sm font-medium text-accent-ink hover:underline"
                            >
                                {t("moreCount", { count: hidden })}
                                <ChevronForward className="size-3" />
                            </MenuLink>
                        </li>
                    ) : null}
                </ul>
            ) : null}
        </section>
    );
}

/** A compact best-seller row: photo, two lines of name, price. */
function ProductRow({ product, prefetch }: { product: CardProduct; prefetch: Prefetch }) {
    const soldOut = isSoldOut(product);
    return (
        <MenuLink
            href={productHref(product)}
            prefetch={prefetch}
            className="group flex items-center gap-3 rounded-tile p-1.5 transition-colors hover:bg-muted"
        >
            <span
                className={cn(
                    "relative size-14 shrink-0 overflow-hidden rounded-card border border-divider bg-surface",
                    soldOut && "opacity-55 grayscale",
                )}
            >
                <ProductImage src={productImageSrc(product)} alt="" sizes="56px" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="line-clamp-2 text-body-sm leading-5 text-foreground group-hover:text-accent-ink">
                    <bdi>{product.name}</bdi>
                </span>
                <PriceBlock
                    effective={product.effective_price}
                    regular={product.regular_price}
                    onSale={product.on_sale}
                    soldOut={soldOut}
                    size="sm"
                    layout="inline"
                    align="start"
                />
            </span>
        </MenuLink>
    );
}

/** A best-seller card for a root without sub-categories: a larger photo, name, price. */
function ProductTile({ product, prefetch }: { product: CardProduct; prefetch: Prefetch }) {
    const soldOut = isSoldOut(product);
    return (
        <MenuLink
            href={productHref(product)}
            prefetch={prefetch}
            className="group flex h-full flex-col gap-2 rounded-tile border border-divider p-3 transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-card-hover"
        >
            <span
                className={cn(
                    "relative mx-auto aspect-square w-full max-w-32 overflow-hidden rounded-card bg-surface",
                    soldOut && "opacity-55 grayscale",
                )}
            >
                <ProductImage src={productImageSrc(product)} alt="" sizes="128px" />
            </span>
            <span className="line-clamp-2 min-h-10 text-body-sm leading-5 text-foreground group-hover:text-accent-ink">
                <bdi>{product.name}</bdi>
            </span>
            <PriceBlock
                effective={product.effective_price}
                regular={product.regular_price}
                onSale={product.on_sale}
                soldOut={soldOut}
                size="sm"
                className="mt-auto"
            />
        </MenuLink>
    );
}

/** The best sellers of `root` (loaded when the root is first shown, cached per visit). */
function useBestSellers(root: CategoryNode, limit: number) {
    return useProductList({ category: String(root.id), sort: "popularity" }, { limit });
}

/**
 * The panel for a root without sub-categories: its best sellers as larger cards under a header
 * with a prominent "all of ‹root›" button (at the top, so it is never below the fold).
 */
function ProductsPanel({ root, prefetch }: { root: CategoryNode; prefetch: Prefetch }) {
    const t = useTranslations("bazaar.shell");
    const { products, isLoading } = useBestSellers(root, LEAF_PRODUCTS);
    return (
        <ScrollArea className="h-full" fade focusable={false} size="md">
            <div className="flex flex-col gap-4 p-6">
                <div className="flex items-center justify-between gap-4">
                    <h3 className="text-title-sm font-bold text-foreground">{t("bestSellersIn", { name: root.name })}</h3>
                    <MenuLink
                        href={root.href}
                        prefetch={prefetch}
                        className={buttonClasses({ variant: "secondary", size: "sm", className: "gap-1" })}
                    >
                        {t("allOf", { name: root.name })}
                        <ChevronForward className="size-3.5" />
                    </MenuLink>
                </div>
                {!isLoading && products.length === 0 ? (
                    <EmptyBrowse root={root} prefetch={prefetch} />
                ) : (
                    <ul className="grid grid-cols-4 gap-3">
                        {isLoading
                            ? Array.from({ length: LEAF_PRODUCTS }, (_, i) => (
                                  <li key={i} aria-hidden="true">
                                      <Skeleton className="h-60 w-full rounded-tile" />
                                  </li>
                              ))
                            : products.map((product) => (
                                  <li key={product.id}>
                                      <ProductTile product={product} prefetch={prefetch} />
                                  </li>
                              ))}
                    </ul>
                )}
            </div>
        </ScrollArea>
    );
}

/** What a best-seller slot shows when the root has no products of its own yet: a way in, not a blank. */
function EmptyBrowse({ root, prefetch }: { root: CategoryNode; prefetch: Prefetch }) {
    const t = useTranslations("bazaar.shell");
    return (
        <div className="flex flex-col items-center gap-3 rounded-tile bg-background px-4 py-8 text-center">
            <PackageSearch aria-hidden="true" strokeWidth={1.5} className="size-8 text-muted-foreground" />
            <p className="text-body-sm text-muted-foreground">{t("browseHint", { name: root.name })}</p>
            <MenuLink
                href={root.href}
                prefetch={prefetch}
                className={buttonClasses({ variant: "outline", size: "sm", className: "gap-1" })}
            >
                {t("browseCategory", { name: root.name })}
                <ChevronForward className="size-3.5" />
            </MenuLink>
        </div>
    );
}

/** The best-seller column beside a sparse root's sub-categories. */
function BestSellerAside({ root, prefetch }: { root: CategoryNode; prefetch: Prefetch }) {
    const t = useTranslations("bazaar.shell");
    const { products, isLoading } = useBestSellers(root, ASIDE_PRODUCTS);
    return (
        <aside className="flex w-72 shrink-0 flex-col border-s border-divider bg-background/60">
            <ScrollArea className="h-full" fade focusable={false}>
                <div className="flex flex-col gap-2 p-4">
                    <h3 className="px-1.5 text-body-sm font-bold text-muted-foreground">{t("bestSellers")}</h3>
                    {!isLoading && products.length === 0 ? (
                        <EmptyBrowse root={root} prefetch={prefetch} />
                    ) : (
                        <ul className="flex flex-col gap-1">
                            {isLoading
                                ? Array.from({ length: ASIDE_PRODUCTS }, (_, i) => (
                                      <li key={i} aria-hidden="true" className="flex items-center gap-3 p-1.5">
                                          <Skeleton className="size-14 shrink-0 rounded-card" />
                                          <span className="flex flex-1 flex-col gap-2">
                                              <Skeleton shape="line" className="w-full" />
                                              <Skeleton shape="line" className="w-1/2" />
                                          </span>
                                      </li>
                                  ))
                                : products.map((product) => (
                                      <li key={product.id}>
                                          <ProductRow product={product} prefetch={prefetch} />
                                      </li>
                                  ))}
                        </ul>
                    )}
                </div>
            </ScrollArea>
        </aside>
    );
}

/** The content pane for one root, laid out by `menuLayout()`. */
function RootPanel({
    root,
    layout,
    pathname,
    prefetch,
}: {
    root: CategoryNode;
    layout: MenuLayout;
    pathname: string;
    prefetch: Prefetch;
}) {
    if (layout.kind === "products") return <ProductsPanel root={root} prefetch={prefetch} />;
    const aside = layout.kind === "tiles" || layout.aside;
    return (
        <div className="flex h-full">
            <ScrollArea className="h-full min-w-0 flex-1" fade focusable={false} size="md">
                <div className="flex flex-col gap-5 p-6">
                    <AllOfLink root={root} prefetch={prefetch} />
                    {layout.kind === "tiles" ? (
                        <ul className="grid grid-cols-2 gap-2 xl:grid-cols-3">
                            {layout.tiles.map((tile) => (
                                <li key={tile.id}>
                                    <MenuLink
                                        href={tile.href}
                                        prefetch={prefetch}
                                        current={isCurrentPath(tile.href, pathname)}
                                        className="group flex h-14 items-center gap-3 rounded-tile border border-divider px-3 transition-colors hover:border-border-strong hover:bg-muted aria-[current=page]:border-accent-ink/40 aria-[current=page]:bg-accent-soft"
                                    >
                                        <CategoryGlyph node={tile} size="md" />
                                        <span className="line-clamp-2 min-w-0 flex-1 text-body-sm leading-5 font-medium text-foreground group-hover:text-accent-ink">
                                            {tile.name}
                                        </span>
                                        <ChevronForward className="size-3.5 text-muted-foreground" />
                                    </MenuLink>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <div className={cn(COLUMNS[layout.columns], "gap-8")}>
                            {layout.sections.map((section) => (
                                <Section key={section.node.id} section={section} pathname={pathname} prefetch={prefetch} />
                            ))}
                        </div>
                    )}
                </div>
            </ScrollArea>
            {aside ? <BestSellerAside root={root} prefetch={prefetch} /> : null}
        </div>
    );
}

/** Focuses the first link inside `container`. */
function focusFirstLink(container: HTMLElement | null) {
    container?.querySelector<HTMLElement>("a[href]")?.focus();
}

/**
 * The desktop category mega menu on Base UI NavigationMenu, modelled on the reference marketplace.
 *
 * - **Opening:** hover intent (`OPEN_DELAY`) with a closing grace period, click toggles, ArrowDown
 *   on the trigger opens, Esc closes and returns focus to the trigger. It opens on the root of the
 *   category being browsed, else the first. Scrolling the page closes it.
 * - **Root rail:** hovering switches the panel at once, except while the pointer is aiming
 *   diagonally at the panel (`useMenuAim`). Keyboard: the rail is one tab stop; ArrowUp/Down,
 *   Home/End move through roots (switching the panel), the forward arrow or Tab enters the panel,
 *   the back arrow returns. Touch: the first tap on a root shows it, a second opens its page.
 * - **Panel:** fixed to the viewport height left under the nav (never clipped), both columns on the
 *   template's ScrollArea; the content cross-fades on a switch at a stable height. Layout per root
 *   from `menuLayout()`: masonry headings, category tiles, or best sellers.
 * - **Motion:** the template's overlay motion system: the panel drops in with a fade
 *   (`motion-panel`) in step with the scrim (`motion-backdrop`). The content fades out on the
 *   exit timing so Base UI keeps it mounted until the panel has gone (otherwise the panel would
 *   collapse to nothing mid-fade). Root switches cross-fade in place.
 * - **Links** prefetch on intent, not on sight (`useIntentPrefetch`).
 */
export function MegaMenu({ tree }: { tree: CategoryNode[] }) {
    const t = useTranslations("bazaar.shell");
    const pathname = usePathname();
    const prefetch = useIntentPrefetch();
    const panelId = useId();
    const [value, setValue] = useState<string | null>(null);
    const [activeId, setActiveId] = useState<number | null>(tree[0]?.id ?? null);
    const railRef = useRef<HTMLDivElement>(null);
    const panelRef = useRef<HTMLElement>(null);
    const rowRefs = useRef(new Map<number, HTMLAnchorElement>());
    /** A touch tap on a root that was not showing yet: it shows the root instead of following the link. */
    const touchPreview = useRef(false);
    const active = tree.find((node) => node.id === activeId) ?? tree[0];
    const aim = useMenuAim({
        activeId: active?.id ?? -1,
        onActivate: setActiveId,
        railRef,
        panelRef,
    });

    const open = value !== null;

    /** A navigation (a link click, back/forward) always leaves the menu closed on the new page. */
    const [openedOn, setOpenedOn] = useState(pathname);
    if (openedOn !== pathname) {
        setOpenedOn(pathname);
        setValue(null);
    }
    useEffect(() => {
        if (!open) return;
        const start = window.scrollY;
        const onScroll = () => {
            if (Math.abs(window.scrollY - start) > SCROLL_CLOSE) setValue(null);
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, [open]);

    if (!active) return null;
    const layout = menuLayout(active);

    const onValueChange = (next: string | null) => {
        if (next !== null && value === null) {
            setActiveId((rootForPath(tree, pathname) ?? tree[0])?.id ?? null);
        }
        if (next === null) aim.cancel();
        setValue(next);
    };

    /**
     * The rail's roving focus is hand-rolled on top of NavigationMenu: its rows are real links to
     * the root pages (so Base UI Tabs, whose triggers are buttons, does not fit), and a nested
     * NavigationMenu would bring its own hover timers that fight the menu aim.
     */
    const onRailKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
        const index = tree.findIndex((node) => node.id === active.id);
        const target = railKeyTarget(event.key, index, tree.length);
        const direction = getComputedStyle(event.currentTarget).direction === "rtl" ? "rtl" : "ltr";
        if (target !== null) {
            const node = tree[target]!;
            setActiveId(node.id);
            rowRefs.current.get(node.id)?.focus();
        } else if (event.key === towardPanelKey(direction)) {
            focusFirstLink(panelRef.current);
        } else {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
    };

    const onPanelKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
        const direction = getComputedStyle(event.currentTarget).direction === "rtl" ? "rtl" : "ltr";
        const back = towardPanelKey(direction) === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
        if (event.key !== back) return;
        event.preventDefault();
        event.stopPropagation();
        rowRefs.current.get(active.id)?.focus();
    };

    return (
        <NavigationMenu.Root
            value={value}
            onValueChange={onValueChange}
            delay={OPEN_DELAY}
            closeDelay={CLOSE_DELAY}
            className="relative"
        >
            <NavigationMenu.List className="flex">
                <NavigationMenu.Item value={ITEM}>
                    <NavigationMenu.Trigger className={MEGA_TRIGGER_CLASS}>
                        <MenuIcon aria-hidden="true" className="size-5" />
                        {t("categories")}
                    </NavigationMenu.Trigger>
                    <NavigationMenu.Content className="flex h-[min(44rem,calc(100dvh-var(--sticky-top)-1rem))] w-[min(72rem,calc(100vw-3rem))] transition-opacity duration-(--motion-exit) ease-(--motion-ease-exit) data-ending-style:opacity-0 motion-reduce:duration-(--motion-fade)!">
                        <div
                            ref={railRef}
                            onPointerMove={aim.onRailPointerMove}
                            onPointerLeave={aim.onRailPointerLeave}
                            className="flex w-64 shrink-0 flex-col border-e border-divider bg-background"
                        >
                            <ScrollArea className="h-full" fade focusable={false}>
                                <ul data-mega-rail="" aria-label={t("rootCategories")} className="py-2">
                                    {tree.map((node) => {
                                        const isActive = node.id === active.id;
                                        return (
                                            <li key={node.id}>
                                                <MenuLink
                                                    ref={(element: HTMLAnchorElement | null) => {
                                                        if (element) rowRefs.current.set(node.id, element);
                                                        else rowRefs.current.delete(node.id);
                                                    }}
                                                    href={node.href}
                                                    prefetch={prefetch}
                                                    current={isCurrentPath(node.href, pathname)}
                                                    tabIndex={isActive ? 0 : -1}
                                                    aria-controls={panelId}
                                                    data-active={isActive || undefined}
                                                    onPointerDown={(event) => {
                                                        touchPreview.current = event.pointerType === "touch" && !isActive;
                                                    }}
                                                    onPointerEnter={(event) => aim.onRowPointerEnter(node.id, event)}
                                                    onFocus={() => setActiveId(node.id)}
                                                    onKeyDown={onRailKeyDown}
                                                    onClick={(event) => {
                                                        if (!touchPreview.current) return;
                                                        touchPreview.current = false;
                                                        event.preventDefault();
                                                        event.preventBaseUIHandler();
                                                        setActiveId(node.id);
                                                    }}
                                                    className={cn(
                                                        "relative flex h-11 items-center gap-3 rounded-none ps-4 pe-3 text-body transition-colors duration-150",
                                                        "before:absolute before:inset-y-2 before:start-0 before:w-0.75 before:bg-accent before:opacity-0 before:transition-opacity before:content-['']",
                                                        isActive
                                                            ? "bg-surface font-bold text-accent-ink before:opacity-100"
                                                            : "text-foreground hover:bg-muted",
                                                    )}
                                                >
                                                    <CategoryGlyph node={node} />
                                                    <span className="min-w-0 flex-1 truncate">{node.name}</span>
                                                    <ChevronForward
                                                        className={cn(
                                                            "size-3.5 text-muted-foreground transition-opacity",
                                                            isActive ? "opacity-100" : "opacity-0",
                                                        )}
                                                    />
                                                </MenuLink>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </ScrollArea>
                        </div>
                        <section
                            ref={panelRef}
                            id={panelId}
                            data-mega-panel=""
                            aria-label={active.name}
                            className="relative min-w-0 flex-1"
                        >
                            <PanelKeysContext value={onPanelKeyDown}>
                                <div key={active.id} className="h-full motion-safe:animate-fade-in">
                                    <RootPanel root={active} layout={layout} pathname={pathname} prefetch={prefetch} />
                                </div>
                            </PanelKeysContext>
                        </section>
                    </NavigationMenu.Content>
                </NavigationMenu.Item>
            </NavigationMenu.List>
            <NavigationMenu.Portal>
                <NavigationMenu.Backdrop className="fixed inset-x-0 top-(--sticky-top) bottom-0 z-header bg-scrim motion-backdrop" />
                <NavigationMenu.Positioner side="bottom" align="start" sideOffset={0} collisionPadding={24} className="z-overlay">
                    <NavigationMenu.Popup className="overflow-hidden rounded-b-tile border border-t-0 border-divider bg-surface shadow-popover outline-none motion-panel">
                        <NavigationMenu.Viewport />
                    </NavigationMenu.Popup>
                </NavigationMenu.Positioner>
            </NavigationMenu.Portal>
        </NavigationMenu.Root>
    );
}
