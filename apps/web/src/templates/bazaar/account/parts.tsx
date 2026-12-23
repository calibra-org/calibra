import { ImageOff, Pencil, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import type { ReactNode } from "react";

import { RETURN_STATUS_TONE, type ReturnStatus } from "#/lib/account-orders";
import { localDigits } from "#/lib/format";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { Badge } from "../ui/badge";
import { Skeleton, SkeletonText } from "../ui/feedback";
import { FOCUS_RING, iconButtonClasses } from "../ui/styles";
import type { BadgeTone } from "../ui/styles";

import { AccountTopBar } from "./nav";

/**
 * The frame of every account page: the phone toolbar (back + title + cart, replacing the shop's
 * mobile header) and, from `lg`, the page heading with optional actions at the end. `title` is the
 * visible heading on desktop and the toolbar title on phones; `barTitle` overrides the toolbar only.
 */
export function AccountPage({
    title,
    barTitle,
    subtitle,
    actions,
    children,
    className,
}: {
    /** A placeholder element while the page is loading. */
    title?: ReactNode;
    barTitle?: ReactNode;
    subtitle?: ReactNode;
    actions?: ReactNode;
    children: ReactNode;
    className?: string;
}) {
    const Title = typeof title === "string" ? "h1" : "div";
    return (
        <>
            <AccountTopBar title={barTitle ?? title} />
            <div className={cn("flex flex-col gap-4 px-4 pt-4 lg:gap-5 lg:px-0 lg:pt-0", className)}>
                {title || actions ? (
                    <div className={cn("flex flex-wrap items-center gap-3", !actions && "max-lg:hidden")}>
                        {title ? (
                            <div className="min-w-0 flex-1 max-lg:hidden">
                                <Title className="text-headline font-bold text-foreground">{title}</Title>
                                {subtitle ? <p className="text-body text-muted-foreground">{subtitle}</p> : null}
                            </div>
                        ) : null}
                        {actions ? <div className="flex flex-wrap items-center gap-2 max-lg:w-full">{actions}</div> : null}
                    </div>
                ) : null}
                {subtitle ? <p className="text-body text-muted-foreground lg:hidden">{subtitle}</p> : null}
                {children}
            </div>
        </>
    );
}

/**
 * A content card (hairline border on white, `rounded-tile`) with an optional heading row. On phones
 * account content is mostly full-width cards stacked with 16px gaps.
 */
export function Panel({
    title,
    icon,
    action,
    children,
    className,
    bodyClassName,
    as: Tag = "section",
}: {
    title?: ReactNode;
    icon?: ReactNode;
    action?: ReactNode;
    children: ReactNode;
    className?: string;
    bodyClassName?: string;
    as?: "section" | "div" | "article";
}) {
    return (
        <Tag className={cn("rounded-tile border border-divider bg-surface", className)}>
            {title || action ? (
                <div className="flex min-h-13 items-center gap-2 border-b border-divider px-4">
                    {icon}
                    {title ? <h2 className="min-w-0 flex-1 text-title-sm font-bold text-foreground">{title}</h2> : null}
                    {action}
                </div>
            ) : null}
            <div className={cn("p-4", bodyClassName)}>{children}</div>
        </Tag>
    );
}

/** A square item thumbnail on white (contain), or a quiet placeholder when the item has no image. */
export function ItemThumb({
    src,
    alt,
    size = 64,
    className,
}: {
    src: string | null | undefined;
    alt: string;
    size?: number;
    className?: string;
}) {
    return (
        <span
            className={cn(
                "relative grid shrink-0 place-items-center overflow-hidden rounded-card border border-divider bg-surface",
                className,
            )}
            style={{ width: size, height: size }}
        >
            {src ? (
                <Image src={src} alt={alt} fill sizes={`${size}px`} className="object-contain p-1 mix-blend-multiply" />
            ) : (
                <ImageOff aria-hidden="true" className="size-5 text-muted-foreground" />
            )}
        </span>
    );
}

/** {@link ItemThumb} while its image is not known yet. */
export function ItemThumbSkeleton({ size = 64 }: { size?: number }) {
    return (
        <span
            aria-hidden="true"
            className="block shrink-0 overflow-hidden rounded-card border border-divider bg-surface"
            style={{ width: size, height: size }}
        >
            <Skeleton className="size-full rounded-none" />
        </span>
    );
}

/** A status badge while the status is not known yet (`size="sm"`, as every account badge). */
export function BadgeSkeleton({ className = "w-18" }: { className?: string }) {
    return <Skeleton className={cn("h-6 shrink-0 rounded-pill", className)} />;
}

const ORDER_TONE: Record<string, BadgeTone> = {
    pending: "warning",
    on_hold: "warning",
    processing: "accent",
    completed: "success",
    cancelled: "neutral",
    refunded: "neutral",
    failed: "danger",
    draft: "neutral",
};

/** An order status as a toned, translated badge (shared `status.*` vocabulary). */
export function OrderStatusBadge({ status }: { status: string }) {
    const t = useTranslations("status");
    return (
        <Badge tone={ORDER_TONE[status] ?? "neutral"} size="sm">
            {t.has(status) ? t(status) : status}
        </Badge>
    );
}

const PAYMENT_TONE: Record<string, BadgeTone> = {
    paid: "success",
    awaiting_payment: "warning",
    awaiting_collection: "neutral",
    awaiting_transfer: "warning",
    failed: "danger",
    cancelled: "neutral",
    refunded: "neutral",
    partially_refunded: "neutral",
};

/**
 * Where the order's money stands, exactly as the API decided it (cash on delivery reads as a normal
 * wait, not a warning).
 */
export function PaymentStatusBadge({ status }: { status: string }) {
    const t = useTranslations("paymentStatus");
    return (
        <Badge tone={PAYMENT_TONE[status] ?? "neutral"} size="sm">
            {t.has(status) ? t(status) : status}
        </Badge>
    );
}

const RETURN_TONE: Record<string, BadgeTone> = {
    warning: "warning",
    info: "fast",
    accent: "accent",
    success: "success",
    danger: "danger",
    neutral: "neutral",
};

/** A return request's status badge (tones from the shared `RETURN_STATUS_TONE`). */
export function ReturnStatusBadge({ status }: { status: string }) {
    const t = useTranslations("returns");
    const tone = RETURN_STATUS_TONE[status as ReturnStatus] ?? "neutral";
    return (
        <Badge tone={RETURN_TONE[tone] ?? "neutral"} size="sm">
            {t.has(`status.${status}`) ? t(`status.${status}`) : status}
        </Badge>
    );
}

/**
 * The shopper's name and phone with the pencil to personal info (top of the sidebar on desktop, the
 * overview's header on phones). Falls back to a neutral name before the profile has one.
 */
export function AccountIdentity({
    firstName,
    lastName,
    phone,
    size = "md",
    className,
}: {
    firstName: string;
    lastName: string;
    phone: string | null;
    size?: "md" | "lg";
    className?: string;
}) {
    const t = useTranslations("accountNav");
    const locale = useLocale();
    const name = [firstName, lastName].filter((part) => part.trim().length > 0).join(" ");
    return (
        <div className={cn("flex items-center gap-3", className)}>
            <span
                className={cn(
                    "grid shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink",
                    size === "lg" ? "size-14" : "size-12",
                )}
            >
                <UserRound aria-hidden="true" className={size === "lg" ? "size-7" : "size-6"} />
            </span>
            <div className="min-w-0 flex-1">
                <p className={cn("truncate font-bold text-foreground", size === "lg" ? "text-title" : "text-title-sm")}>
                    {name || t("guestName")}
                </p>
                {phone ? (
                    <p className="text-body text-muted-foreground tabular-nums">
                        <bdi dir="ltr">{localDigits(phone, locale)}</bdi>
                    </p>
                ) : null}
            </div>
            <EditProfileLink />
        </div>
    );
}

/** The pencil to personal info beside the shopper's name. */
function EditProfileLink() {
    const t = useTranslations("accountNav");
    return (
        <ShopLink
            href={routes.account.profile.generate()}
            aria-label={t("editProfile")}
            title={t("editProfile")}
            className={cn(iconButtonClasses({ size: "md" }), "text-accent-ink hover:bg-accent-soft", FOCUS_RING)}
        >
            <Pencil aria-hidden="true" className="size-4.5" />
        </ShopLink>
    );
}

/**
 * {@link AccountIdentity}'s place while the shopper's name streams in (the account sidebar's live
 * hole): the same avatar, the name's and the phone's own lines, the real pencil.
 */
export function AccountIdentitySkeleton({ size = "md", className }: { size?: "md" | "lg"; className?: string }) {
    return (
        <div className={cn("flex items-center gap-3", className)} aria-busy="true">
            <span
                aria-hidden="true"
                className={cn(
                    "grid shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink",
                    size === "lg" ? "size-14" : "size-12",
                )}
            >
                <UserRound className={size === "lg" ? "size-7" : "size-6"} />
            </span>
            <div className="min-w-0 flex-1">
                <SkeletonText className={size === "lg" ? "text-title" : "text-title-sm"} widths={["w-28"]} />
                <SkeletonText className="text-body" widths={["w-24"]} />
            </div>
            <EditProfileLink />
        </div>
    );
}
