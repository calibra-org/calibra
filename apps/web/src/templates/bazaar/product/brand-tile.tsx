import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/templates/bazaar/lib/cn";

import { type BrandTileData, brandListingHref } from "../lib/brands";
import { FOCUS_RING } from "../ui/styles";

import { ProductImage } from "./product-image";

/**
 * One brand as a tile linking to its products: the logo when the API sends one, else the name set as
 * a wordmark (up to two lines). `label` is the link's accessible name ("‹brand› products"). Used by
 * the home brand row and the brands directory.
 */
export function BrandTile({
    brand,
    label,
    className,
}: {
    brand: BrandTileData;
    label: string;
    className?: string;
}) {
    return (
        <Link
            href={brandListingHref(brand)}
            aria-label={label}
            className={cn(
                "flex h-full flex-col items-center gap-2 rounded-tile border border-divider bg-surface px-2 py-2.5 text-center transition-colors hover:border-border-strong",
                FOCUS_RING,
                className,
            )}
        >
            {brand.image ? (
                <span className="relative h-12 w-full lg:h-14">
                    <ProductImage src={brand.image} alt="" sizes="128px" className="p-0" />
                </span>
            ) : (
                <span
                    aria-hidden="true"
                    className="grid h-12 w-full place-items-center text-body-sm leading-5 font-black text-foreground lg:h-14 lg:text-body lg:leading-6"
                >
                    <bdi className="line-clamp-2 break-words">{brand.name}</bdi>
                </span>
            )}
        </Link>
    );
}
