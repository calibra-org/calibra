import { type LogoAsset, logoUrl, providerBrands } from "@raayti/shared/provider-logos";
import type { ReactNode } from "react";

import { cn } from "#/lib/cn";
import { adminString } from "#/mocks/admin-strings";
import { type OrderStatus, productArt, type ProductKey } from "#/mocks/demo-shop";

import { HeroIcon } from "./hero-icon";

/**
 * The admin primitives the hero mock is built from, re-drawn as static server markup (marketing never
 * imports panel-kit). Every class string is copied from its source, named on each export, and
 * stripped of what a decorative, `inert` mock cannot use: hover, focus and pointer-coarse sizes.
 */

/** A beat name from `stage.css` (`data-beat`): the switch an element follows. */
export type Beat =
    | "s1"
    | "s1b"
    | "s2"
    | "s3"
    | "s4"
    | "s5"
    | "s5b"
    | "s5c"
    | "s5d"
    | "s6"
    | "s1-s3b"
    | "s1b-s6"
    | "s3-s6"
    | "s2-s3";

/**
 * A value the story changes: both renderings stacked in one grid cell (`stage.css` `.hx-swap`), the
 * `after` shown once `beat` is on. Both always take part in layout, so the box never resizes.
 */
export function Swap({
    beat,
    before,
    after,
    className,
}: {
    beat: Beat;
    before: ReactNode;
    after: ReactNode;
    className?: string;
}) {
    return (
        <span data-beat={beat} className={cn("hx-swap", className)}>
            <span data-v="before">{before}</span>
            <span data-v="after">{after}</span>
        </span>
    );
}

/** `packages/panel-kit/src/card/card.variants.ts` root, with the admin's `--card-shadow: none`. */
export const CARD = "flex flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground";

/**
 * A dashboard card (`apps/admin/src/views/dashboard/dashboard-card.tsx`): title, optional subtitle and
 * an action at the inline end; `ruled` draws the subtle rule under the header.
 */
export function AdminCard({
    title,
    subtitle,
    action,
    ruled = false,
    className,
    children,
}: {
    title: ReactNode;
    subtitle?: ReactNode;
    action?: ReactNode;
    ruled?: boolean;
    className?: string;
    children: ReactNode;
}) {
    return (
        <div className={cn(CARD, className)}>
            <div
                className={cn(
                    "flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4",
                    ruled ? "border-border-subtle border-b pb-3.5" : "pb-1",
                )}
            >
                <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="font-semibold text-body text-foreground-heading">{title}</div>
                    {subtitle !== undefined && <div className="hx-card-sub text-faint text-meta">{subtitle}</div>}
                </div>
                {action !== undefined && <div className="flex shrink-0 items-center gap-2">{action}</div>}
            </div>
            {children}
        </div>
    );
}

/** Button anatomy from `packages/panel-kit/src/button/button.variants.ts` (base, variants, sizes). */
const BUTTON_BASE =
    "inline-flex items-center justify-center whitespace-nowrap rounded-md font-medium text-ui [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0";

const BUTTON_VARIANT = {
    primary: "bg-primary text-primary-foreground",
    secondary: "bg-secondary text-secondary-foreground",
    outline: "border border-border-strong bg-card text-foreground",
    ghost: "text-foreground",
} as const;

const BUTTON_SIZE = {
    xs: "h-6 gap-1 px-2 text-meta has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3.5",
    sm: "h-7 gap-1.5 px-2.5 has-[>svg]:px-2",
    md: "h-8 gap-1.5 px-3 has-[>svg]:px-2.5",
    "icon-sm": "size-7",
} as const;

/** The class list of an admin button (`variant` × `size`). */
export function buttonClass(variant: keyof typeof BUTTON_VARIANT, size: keyof typeof BUTTON_SIZE): string {
    return cn(BUTTON_BASE, BUTTON_VARIANT[variant], BUTTON_SIZE[size]);
}

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

/** `apps/admin/src/components/StatusBadge.tsx`: the pale tone fill, the dark same-hue text, a 6px dot. */
const PILL: Record<StatusTone, string> = {
    neutral: "bg-secondary text-muted-foreground",
    info: "bg-info-subtle text-info",
    success: "bg-success-subtle text-success",
    warning: "bg-warning-subtle text-warning",
    danger: "bg-danger-subtle text-danger",
};

/** The 6px dot, drawn as the pill's `::before` so a pill is one element (the hero's DOM budget). */
const DOT: Record<StatusTone, string> = {
    neutral: "before:bg-control",
    info: "before:bg-info-dot",
    success: "before:bg-success-dot",
    warning: "before:bg-warning-dot",
    danger: "before:bg-danger-dot",
};

/** The status pill; `dot={false}` is the dotless attention pill (payment states). */
export function StatusBadge({ tone, dot = true, children }: { tone: StatusTone; dot?: boolean; children: ReactNode }) {
    return (
        <span
            className={cn(
                "inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full px-2 font-medium text-meta",
                PILL[tone],
                dot && ["before:size-1.5 before:shrink-0 before:rounded-full before:content-['']", DOT[tone]],
            )}
        >
            {children}
        </span>
    );
}

/** `apps/admin/src/components/OrderStatusBadge.tsx`: one status, one tone, everywhere. */
const STATUS_TONE: Record<OrderStatus, StatusTone> = {
    pending: "warning",
    processing: "info",
    completed: "success",
    cancelled: "neutral",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
    return <StatusBadge tone={STATUS_TONE[status]}>{adminString(`OrderStatus.${status}`)}</StatusBadge>;
}

/**
 * A product thumbnail: the owner's photo once it lands in `public/art/products/` (PLAN §5 R1), lazy
 * and fixed-size. `kind` picks the tile: `list` is the dashboard's 36px `bg-inset` tile
 * (`top-products-card.tsx`), `line` the order preview's 44px bordered tile (`preview/sections.tsx`
 * `LineThumb`). Until the photo lands both show the same neutral placeholder, the top-products
 * card's package glyph on `bg-inset`: the admin's crossed-out-picture fallback reads as a broken
 * image at hero scale, so it never appears here.
 */
export function ProductThumb({ product, kind }: { product: ProductKey; kind: "list" | "line" }) {
    const art = productArt[product];
    const line = kind === "line";
    return (
        <span
            className={cn(
                "grid shrink-0 place-items-center overflow-hidden rounded-md",
                line ? "size-11" : "size-9",
                line && art !== null ? "border border-border bg-muted" : "bg-inset",
            )}
        >
            {art === null ? (
                <HeroIcon name="package" className="size-4 text-faint" />
            ) : (
                // oxlint-disable-next-line nextjs/no-img-element -- a fixed-size decorative thumb inside an inert mock; next/image's loader and srcset add bytes for no visible gain
                <img
                    src={art}
                    alt=""
                    width={line ? 44 : 36}
                    height={line ? 44 : 36}
                    loading="lazy"
                    decoding="async"
                    className="size-full object-cover"
                />
            )}
        </span>
    );
}

/**
 * A provider's official logo (`packages/panel-kit/src/provider-logo`, size `xs`): the bundled asset
 * from `@raayti/shared/provider-logos` on a white tile with a hairline ring.
 */
export function ProviderLogo({ code }: { code: "zarinpal" | "zibal" | "tipax" | "kavenegar" }) {
    const asset = providerBrands[code]?.logo as LogoAsset;
    return (
        <span className="inline-flex size-4 shrink-0 select-none items-center justify-center overflow-hidden rounded-[4px] bg-card ring-1 ring-border">
            {/* oxlint-disable-next-line nextjs/no-img-element -- a bundled 16px brand logo inside a fixed tile, as panel-kit draws it; next/image adds a loader for no gain */}
            <img
                src={logoUrl(asset)}
                alt=""
                width={12}
                height={12}
                decoding="async"
                draggable={false}
                className="size-[78%] object-contain"
            />
        </span>
    );
}

/** A shortcut keycap row (`packages/panel-kit/src/kbd`, size `sm`): always left to right. */
export function Kbd({ keys }: { keys: string[] }) {
    return (
        <span className="ms-auto inline-flex shrink-0 align-middle text-[10px]">
            <span dir="ltr" className="inline-flex items-center gap-[0.15em]">
                {keys.map((key) => (
                    <kbd
                        key={key}
                        className="inline-flex h-[1.6em] min-w-[1.6em] items-center justify-center rounded-[0.35em] border border-border bg-card px-[0.35em] font-medium font-mono text-muted-foreground leading-none shadow-[inset_0_-1px_0_0_var(--color-border)]"
                    >
                        {key}
                    </kbd>
                ))}
            </span>
        </span>
    );
}
