import { useTranslations } from "next-intl";

import { routes } from "#/lib/routes";
import { brandMonogram } from "#/lib/tenant/branding";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { FOCUS_RING } from "../ui/styles";

/** The shop identity the shell renders (from the tenant's branding). */
export interface ShopBrand {
    name: string;
    logoUrl: string | null;
    tagline: string | null;
}

/**
 * The shop's logo, or its monogram on an accent tile with the name beside it when it has no logo.
 * A plain `<img>` on purpose: logos are often SVG on an arbitrary host `next/image` cannot list.
 */
export function BrandMark({
    brand,
    size = "md",
    showName = true,
    className,
}: {
    brand: ShopBrand;
    size?: "sm" | "md";
    showName?: boolean;
    className?: string;
}) {
    if (brand.logoUrl) {
        return (
            // oxlint-disable-next-line nextjs/no-img-element -- shop logos are often SVG on an arbitrary host; next/image would need every host in remotePatterns
            <img
                src={brand.logoUrl}
                alt={brand.name}
                className={cn("w-auto object-contain", size === "sm" ? "h-7 max-w-28" : "h-9 max-w-40", className)}
            />
        );
    }
    return (
        <span className={cn("inline-flex min-w-0 items-center gap-2", className)}>
            <span
                aria-hidden="true"
                className={cn(
                    "grid shrink-0 place-items-center rounded-control bg-accent font-black text-accent-foreground",
                    size === "sm" ? "size-7 text-body" : "size-9 text-title-sm",
                )}
            >
                {brandMonogram(brand.name)}
            </span>
            {showName ? (
                <span className={cn("truncate font-black text-foreground", size === "sm" ? "text-body" : "text-title-sm")}>
                    {brand.name}
                </span>
            ) : (
                <span className="sr-only">{brand.name}</span>
            )}
        </span>
    );
}

/** The brand mark as the home link. */
export function BrandLink({
    brand,
    size,
    showName,
    className,
}: {
    brand: ShopBrand;
    size?: "sm" | "md";
    showName?: boolean;
    className?: string;
}) {
    const t = useTranslations("bazaar.shell");
    return (
        <ShopLink
            href={routes.home.generate()}
            prefetch="eager"
            aria-label={t("homeOf", { name: brand.name })}
            className={cn("inline-flex shrink-0 items-center rounded-control", FOCUS_RING, className)}
        >
            <BrandMark brand={brand} size={size} showName={showName} />
        </ShopLink>
    );
}
