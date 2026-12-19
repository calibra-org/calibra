"use client";

import { getImageProps } from "next/image";

import { trimSrcSet } from "#/lib/image-srcset";
import { cn } from "#/templates/bazaar/lib/cn";

/**
 * A post picture through the Next image optimizer at its own aspect ratio (the media row's width and
 * height; a row without them falls back to 3:2), lazy unless `priority`. Rendered from
 * `getImageProps()` so the `srcSet` keeps only the widths `sizes` can pick (`trimSrcSet`), like
 * `ProductImage`; a client component for the same reason: the RSC payload carries only these props.
 */
export function PostImage({
    src,
    alt,
    width,
    height,
    sizes,
    priority = false,
    className,
}: {
    src: string;
    alt: string;
    width: number | null;
    height: number | null;
    sizes: string;
    priority?: boolean;
    className?: string;
}) {
    const w = width && width > 0 ? width : 1200;
    const h = height && height > 0 ? height : Math.round((w * 2) / 3);
    const { props } = getImageProps({ src, alt, width: w, height: h, sizes });
    return (
        // oxlint-disable-next-line nextjs/no-img-element -- next/image's own props via getImageProps(), only the srcSet trimmed
        <img
            {...props}
            alt={alt}
            srcSet={trimSrcSet(props.srcSet, sizes)}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : undefined}
            className={cn("h-auto w-full", className)}
        />
    );
}
