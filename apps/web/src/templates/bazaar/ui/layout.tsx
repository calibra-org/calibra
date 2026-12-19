import { ChevronLeft, ChevronRight } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { FOCUS_RING } from "./styles";

/**
 * The page container: `max-w-shop` (84rem) with the 16px gutter (24px from `lg`). Every bazaar page
 * section sits in one so edges line up with the header.
 */
export function Container({
    className,
    children,
    as: Tag = "div",
}: {
    className?: string;
    children: ReactNode;
    as?: "div" | "section" | "main" | "nav";
}) {
    return <Tag className={cn("mx-auto w-full max-w-shop px-4 lg:px-6", className)}>{children}</Tag>;
}

/** A forward-pointing chevron (› in LTR, ‹ in RTL) — "see all", list rows, breadcrumbs. */
export function ChevronForward({ className }: { className?: string }) {
    return <ChevronRight aria-hidden="true" className={cn("size-4 shrink-0 rtl:-scale-x-100", className)} />;
}

/** A back-pointing chevron (‹ in LTR, › in RTL). */
export function ChevronBack({ className }: { className?: string }) {
    return <ChevronLeft aria-hidden="true" className={cn("size-4 shrink-0 rtl:-scale-x-100", className)} />;
}

/**
 * The heading row above every rail and grid: optional icon, title (+ subtitle), an optional slot
 * (a countdown), and "see all ›" when `href` is set. `tone="onDeal"` for the accent deal band.
 */
export function SectionHeader({
    title,
    subtitle,
    icon: Icon,
    href,
    linkLabel,
    slot,
    tone = "plain",
    as: Heading = "h2",
    className,
}: {
    title: ReactNode;
    subtitle?: ReactNode;
    icon?: LucideIcon;
    href?: string;
    /** Overrides the default "see all" label. */
    linkLabel?: string;
    /** Extra content after the title (e.g. `<Countdown/>`). */
    slot?: ReactNode;
    tone?: "plain" | "onDeal";
    as?: "h2" | "h3";
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const onDeal = tone === "onDeal";
    return (
        <div className={cn("flex min-h-10 items-center gap-3", className)}>
            {Icon ? (
                <Icon aria-hidden="true" className={cn("size-6 shrink-0", onDeal ? "text-deal-foreground" : "text-accent-ink")} />
            ) : null}
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Heading
                        className={cn(
                            "font-heading text-title-sm font-bold lg:text-title",
                            onDeal ? "text-deal-foreground" : "text-foreground",
                        )}
                    >
                        {title}
                    </Heading>
                    {slot}
                </div>
                {subtitle ? (
                    <p className={cn("text-body-sm", onDeal ? "text-deal-foreground/80" : "text-muted-foreground")}>{subtitle}</p>
                ) : null}
            </div>
            {href ? (
                <ShopLink
                    href={href}
                    className={cn(
                        "inline-flex shrink-0 items-center gap-0.5 rounded-control px-1 py-1 text-body-sm font-bold",
                        FOCUS_RING,
                        onDeal ? "text-deal-foreground" : "text-accent-ink hover:underline",
                    )}
                >
                    {linkLabel ?? t("seeAll")}
                    <ChevronForward className="size-3.5" />
                </ShopLink>
            ) : null}
        </div>
    );
}

/**
 * A section separator. `hairline`: a 1px divider. `band`: the 8px muted band between sections on
 * phones — full-bleed across the 16px gutter, and gone from `lg` where whitespace separates.
 */
export function Separator({ variant = "hairline", className }: { variant?: "hairline" | "band"; className?: string }) {
    if (variant === "band") return <div aria-hidden="true" className={cn("band -mx-4 my-4 lg:hidden", className)} />;
    return <hr className={cn("border-0 border-t border-divider", className)} />;
}

export interface Crumb {
    label: string;
    href?: string;
}

/**
 * Home › … › current. Scrolls horizontally on phones instead of wrapping; the last crumb carries
 * `aria-current="page"`. `size="meta"` is the magazine's 13px (nothing in the blog is smaller).
 * `currentClassName` styles the current crumb (a long post title truncated).
 */
export function Breadcrumbs({
    items,
    size = "sm",
    className,
    currentClassName,
}: {
    items: Crumb[];
    size?: "sm" | "meta";
    className?: string;
    currentClassName?: string;
}) {
    const t = useTranslations("bazaar.common");
    const locale = useLocale();
    const all: Crumb[] = [{ label: t("home"), href: routes.home.generate() }, ...items];
    return (
        <nav aria-label={t("breadcrumb")} className={cn("overflow-x-auto scrollbar-none", className)} lang={locale}>
            <ol
                className={cn(
                    "flex items-center gap-1 whitespace-nowrap text-muted-foreground",
                    size === "meta" ? "text-meta" : "text-body-sm",
                )}
            >
                {all.map((crumb, index) => {
                    const last = index === all.length - 1;
                    return (
                        <li key={`${crumb.label}-${index}`} className="flex items-center gap-1">
                            {crumb.href && !last ? (
                                <ShopLink
                                    href={crumb.href}
                                    prefetch="viewport"
                                    className="rounded-control px-0.5 hover:text-accent-ink"
                                >
                                    {crumb.label}
                                </ShopLink>
                            ) : (
                                <span
                                    aria-current={last ? "page" : undefined}
                                    className={last ? cn("font-medium text-foreground", currentClassName) : undefined}
                                >
                                    {crumb.label}
                                </span>
                            )}
                            {!last ? <ChevronForward className="size-3 text-border-strong" /> : null}
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}

/**
 * The mobile sticky bottom bar (PDP buy bar, cart and checkout CTAs): fixed to the bottom with the
 * safe-area inset and an upward shadow, hidden from `lg`. `above` is an optional hint row (urgency,
 * "free delivery" notes). Pair it with `<HideBottomNav/>` so the floating nav steps aside, and pad
 * the page end (`pb-28`) so the last row stays reachable.
 */
export function StickyActionBar({ children, above, className }: { children: ReactNode; above?: ReactNode; className?: string }) {
    return (
        <div
            className={cn(
                "fixed inset-x-0 bottom-0 z-sticky-bar border-t border-divider bg-surface px-safe shadow-bar lg:hidden",
                className,
            )}
        >
            {above ? <div className="border-b border-divider px-4 py-1.5 text-body-sm">{above}</div> : null}
            <div className="flex items-center gap-3 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">{children}</div>
        </div>
    );
}
