import { toPersianDigits } from "@raayti/shared/digits";
import type { ReactNode } from "react";

import { buttonClass } from "#/hero/admin-ui";
import { HeroIcon, type HeroIconName } from "#/hero/hero-icon";
import { cn } from "#/lib/cn";
import { money } from "#/mocks/dashboard-format";
import { bannerArt, productArt, products, type ProductKey, shop, storefrontHome } from "#/mocks/demo-shop";
import { IsolatedText } from "#/mocks/isolated-text";

import { type ComposerStringKey, composerString } from "./composer-strings";

/** The editor's square icon button (`iconButtonClasses({ size: "sm" })`), drawn static. */
const ICON_BUTTON = "grid size-8 place-items-center rounded-md text-muted-foreground";

function IconButton({ icon }: { icon: HeroIconName }) {
    return (
        <span className={ICON_BUTTON}>
            <HeroIcon name={icon} className="size-4" />
        </span>
    );
}

/**
 * One row of the outline (`apps/web/src/composer/editor/outline/outline.tsx`): the grip, then the
 * section's name. `flip` rows take part in the reorder; `locked` rows are the template's own
 * (header and footer), drawn muted with a lock.
 */
function OutlineRow({ label, kind, className }: { label: ComposerStringKey; kind: "flip" | "locked"; className?: string }) {
    const locked = kind === "locked";
    return (
        <li
            data-flip={locked ? undefined : ""}
            className={cn(
                "relative flex h-9 shrink-0 items-center gap-2 rounded-md px-2 text-ui",
                locked ? "bg-muted text-muted-foreground" : "bg-card text-foreground",
                className,
            )}
        >
            <HeroIcon name={locked ? "lock" : "gripVertical"} className="size-3.5 shrink-0 text-faint" />
            {composerString(label)}
        </li>
    );
}

/** A storefront product card on the canvas: photo, name, price. */
function ProductCard({ product }: { product: ProductKey }) {
    const item = products[product];
    const art = productArt[product];
    return (
        <div className="flex min-w-0 flex-col gap-1.5 max-md:[&:nth-child(n+3)]:hidden">
            <div className="grid h-24 place-items-center overflow-clip rounded-md bg-inset max-md:h-20">
                {art === null ? (
                    <HeroIcon name="package" className="size-6 text-disabled" strokeWidth={1.25} />
                ) : (
                    // oxlint-disable-next-line nextjs/no-img-element -- a decorative photo inside an inert mock; next/image's loader adds bytes for no visible gain
                    <img
                        src={art}
                        alt=""
                        width={120}
                        height={96}
                        loading="lazy"
                        decoding="async"
                        className="size-full object-cover"
                    />
                )}
            </div>
            <p className="truncate text-foreground text-ui">
                <IsolatedText text={item.name} />
            </p>
            <p className="font-semibold text-foreground text-ui">{money(item.price)}</p>
        </div>
    );
}

/**
 * A home section on the canvas: its title (and a trailing badge), then four product cards. `chip`
 * is the selection chip the editor pins to a selected section's corner.
 */
function CanvasSection({
    title,
    badge,
    items,
    className,
    chip,
}: {
    title: ComposerStringKey;
    badge?: ReactNode;
    items: readonly ProductKey[];
    className: string;
    chip?: string;
}) {
    return (
        <section data-flip="" className={cn("cmp-section relative flex flex-col gap-3 px-6 pt-6 pb-4 max-md:px-4", className)}>
            {chip !== undefined && <span className="cmp-chip">{chip}</span>}
            <div className="flex items-center gap-3">
                <h3 className="font-semibold text-body text-foreground-heading">{composerString(title)}</h3>
                {badge}
            </div>
            <div className="grid grid-cols-4 gap-4 max-md:grid-cols-2 max-md:gap-3">
                {items.map((product) => (
                    <ProductCard key={product} product={product} />
                ))}
            </div>
        </section>
    );
}

/**
 * Chapter 1's shot (PLAN §3.1 row 5, craft §2.6 ۱٫۰): the storefront Composer on «ولتا»'s home
 * page, as the editor draws it (`apps/web/src/composer/editor/shell.tsx`). A top bar (shop, page
 * picker, draft state, undo / redo, the desktop / phone toggle, «انتشار»), the outline at the start
 * side (header and footer locked, the four home sections draggable), and the canvas: the shop's
 * header, banner and two product sections, in the shop's own colour (`--cmp-accent`), never violet.
 *
 * Every state is in `composer.css`, read from the stage's `data-seen` (beats in `beats.ts`): the
 * banner's hover outline, «پرفروش‌ترین‌ها» lifted and moved above «پیشنهاد شگفت‌انگیز» (a WAAPI FLIP
 * over a stylesheet `order`, so the final order needs no JS), the theme switch and the publish.
 *
 * From 768 to 1023 the column crops the shot to the outline and the canvas's start half: the theme
 * card and the toast stand down (they would cover the banner), and the top bar's draft line still
 * turns to «همه‌چیز منتشر شده». Under 768 the same DOM is the canvas alone: the shop's header, banner and the first section's
 * two cards, 358 wide (PLAN §3.3 "Mobile shots"). Server markup, decorative (the stage is
 * `aria-hidden` and `inert`).
 */
export function ComposerShot() {
    const { banner } = storefrontHome;
    return (
        <div data-admin-mock="" className="cmp relative flex h-full w-[1344px] flex-col bg-card max-md:w-full">
            <div className="flex h-14 shrink-0 items-center gap-2 border-border border-b px-3 max-md:hidden">
                <span className="font-semibold text-body text-foreground">{shop.name}</span>
                <span className="mx-1 h-6 w-px bg-border" />
                <span className="flex h-8 w-52 items-center justify-between rounded-md border border-border bg-field px-2.5 text-foreground text-ui">
                    {composerString("common:pages.home")}
                    <HeroIcon name="chevronDown" className="size-3.5 text-faint" />
                </span>
                <span className="ms-1 grid text-faint text-meta">
                    <span className="cmp-draft col-start-1 row-start-1">{composerString("editor:save.unpublished")}</span>
                    <span className="cmp-live col-start-1 row-start-1">{composerString("editor:save.published")}</span>
                </span>
                <span className="ms-auto flex items-center gap-1.5">
                    <IconButton icon="undo" />
                    <IconButton icon="redo" />
                    <span className="flex items-center gap-0.5 rounded-md bg-muted p-0.5">
                        <span className="grid h-7 w-8 place-items-center rounded-[5px] bg-card text-foreground shadow-xs">
                            <HeroIcon name="monitor" className="size-4" />
                        </span>
                        <span className="grid h-7 w-8 place-items-center text-muted-foreground">
                            <HeroIcon name="smartphone" className="size-4" />
                        </span>
                    </span>
                    <span className="mx-1 h-6 w-px bg-border" />
                    <span className={cn(buttonClass("primary", "md"), "cmp-publish px-4")}>
                        {composerString("editor:topbar.publish")}
                    </span>
                </span>
            </div>

            <div className="flex min-h-0 flex-1">
                <div className="flex w-70 shrink-0 flex-col border-border border-e max-md:hidden">
                    <p className="flex h-12 shrink-0 items-center border-border-subtle border-b px-4 font-semibold text-body text-foreground-heading">
                        {composerString("editor:outline.title")}
                    </p>
                    <ol className="flex flex-col gap-1 p-2">
                        <OutlineRow label="common:zones.header" kind="locked" />
                        <li className="px-2 pt-2 pb-0.5 font-semibold text-faint text-meta">
                            {composerString("common:zones.main")}
                        </li>
                        <OutlineRow label="banners:hero.label" kind="flip" className="order-1" />
                        <OutlineRow label="sections-home:deals_rail.label" kind="flip" className="cmp-row-deals order-3" />
                        <OutlineRow label="sections-home:best_sellers.label" kind="flip" className="cmp-row-best order-4" />
                        <OutlineRow label="sections-home:story.label" kind="flip" className="order-5" />
                        <OutlineRow label="common:zones.footer" kind="locked" className="order-6 mt-2" />
                    </ol>
                </div>

                <div className="min-w-0 flex-1 bg-muted px-6 pt-4 max-md:p-0">
                    <div className="cmp-page flex flex-col rounded-t-lg bg-background shadow-xs max-md:rounded-none">
                        <div className="flex h-12 shrink-0 items-center gap-6 border-border-subtle border-b px-6 max-md:px-4">
                            <span className="flex items-center gap-2 font-semibold text-body text-foreground">
                                <span className="cmp-accent-fill grid size-7 place-items-center rounded-lg text-on-swatch text-ui">
                                    {shop.name.slice(0, 1)}
                                </span>
                                {shop.name}
                            </span>
                            <span className="flex gap-5 text-muted-foreground text-ui max-md:hidden">
                                {storefrontHome.menu.map((item) => (
                                    <span key={item}>{item}</span>
                                ))}
                            </span>
                            <HeroIcon name="shoppingBag" className="ms-auto size-5 text-foreground" strokeWidth={1.75} />
                        </div>

                        <div className="flex flex-col">
                            <div className="cmp-banner relative order-1 mx-6 mt-4 mb-1 flex h-32 flex-col items-start justify-center gap-1.5 rounded-lg bg-inset px-8 max-md:mx-3 max-md:mt-3 max-md:h-24 max-md:gap-1 max-md:px-5">
                                <span className="cmp-chip">{composerString("banners:hero.label")}</span>
                                <p className="font-semibold text-[22px] text-foreground-heading leading-9 max-md:text-[18px]">
                                    {banner.title}
                                </p>
                                <p className="text-muted-foreground text-ui max-md:hidden">{banner.sub}</p>
                                <span className="cmp-accent-fill mt-1 rounded-md max-md:mt-0 px-4 py-1.5 font-semibold text-on-swatch text-ui">
                                    {banner.cta}
                                </span>
                                {bannerArt === null ? null : (
                                    // oxlint-disable-next-line nextjs/no-img-element -- a decorative banner photo inside an inert mock; next/image's loader adds bytes for no visible gain
                                    <img
                                        src={bannerArt}
                                        alt=""
                                        width={560}
                                        height={160}
                                        loading="lazy"
                                        decoding="async"
                                        className="absolute inset-y-0 end-0 h-full w-1/2 rounded-e-lg object-cover"
                                    />
                                )}
                            </div>
                            <CanvasSection
                                title="sections-home:deals_rail.label"
                                className="cmp-deals order-3"
                                items={storefrontHome.deals}
                                badge={
                                    <span
                                        dir="ltr"
                                        className="cmp-accent-soft rounded-full px-2 font-semibold text-meta tabular-nums"
                                    >
                                        {toPersianDigits(storefrontHome.dealsEndIn)}
                                    </span>
                                }
                            />
                            <CanvasSection
                                title="sections-home:best_sellers.label"
                                className="cmp-best order-4"
                                items={storefrontHome.bestSellers}
                                chip={composerString("sections-home:best_sellers.label")}
                            />
                        </div>
                    </div>
                </div>
            </div>

            <div className="cmp-toast absolute start-[700px] top-[66px] flex items-center gap-2 rounded-lg border border-border bg-popover px-3 py-2.5 text-popover-foreground text-ui shadow-popover max-lg:hidden">
                <HeroIcon name="circleCheck" className="size-4 text-success" />
                {composerString("common:shell.published")}
            </div>
        </div>
    );
}
