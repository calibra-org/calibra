import { Package } from "lucide-react";
import Image from "next/image";

import { cn } from "#/templates/bazaar/lib/cn";

/**
 * Optimizer quality for product photos. Product shots carry fine print (spec labels, logos) that
 * the default 75 smears; Digikala serves its cards at q90. Must be listed in `images.qualities`.
 */
const PRODUCT_IMAGE_QUALITY = 90;

/**
 * A square product image tile through `next/image` (resized, lazy unless `priority`). Product shots
 * are `contain`ed on white with breathing room and multiplied onto the tile, so white photo
 * backdrops dissolve into one consistent surface. Without an image: a muted tile with a package
 * icon. The parent sets the size; this fills it (`fill`).
 */
export function ProductImage({
    src,
    alt,
    sizes,
    priority = false,
    className,
}: {
    src: string | null | undefined;
    alt: string;
    sizes: string;
    priority?: boolean;
    className?: string;
}) {
    if (!src) {
        return (
            <div className={cn("grid size-full place-items-center bg-muted text-muted-foreground", className)}>
                <Package aria-hidden="true" strokeWidth={1.4} className="size-1/3 max-h-12 max-w-12 opacity-60" />
                <span className="sr-only">{alt}</span>
            </div>
        );
    }
    return (
        <Image
            src={src}
            alt={alt}
            fill
            sizes={sizes}
            quality={PRODUCT_IMAGE_QUALITY}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : undefined}
            className={cn("object-contain p-[6%] mix-blend-multiply", className)}
        />
    );
}
