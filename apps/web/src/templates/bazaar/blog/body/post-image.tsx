"use client";

import { getImageProps } from "next/image";
import { useEffect, useRef, useState } from "react";

import { trimSrcSet } from "#/lib/image-srcset";
import { cn } from "#/templates/bazaar/lib/cn";

/**
 * The picture's loading phase: `painted` (server HTML before hydration, or already decoded when it
 * hydrated: shown as is), `loading` (still downloading after hydration: hidden, its box pulses) and
 * `loaded` (faded in).
 */
type Phase = "painted" | "loading" | "loaded";

/**
 * A post picture through the Next image optimizer at its own aspect ratio (the media row's width and
 * height; a row without them falls back to 3:2), lazy unless `priority`. Rendered from
 * `getImageProps()` so the `srcSet` keeps only the widths `sizes` can pick (`trimSrcSet`), like
 * `ProductImage`; a client component for the same reason: the RSC payload carries only these props.
 *
 * A picture still downloading after hydration is transparent and marked `data-loading`, so a box
 * with the `media-shimmer` utility pulses under it; it fades in (300ms) once loaded. One that was
 * already painted keeps showing, never re-faded.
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
    const ref = useRef<HTMLImageElement>(null);
    const [phase, setPhase] = useState<Phase>("painted");
    useEffect(() => {
        const img = ref.current;
        if (img && !img.complete) setPhase("loading");
    }, []);
    const w = width && width > 0 ? width : 1200;
    const h = height && height > 0 ? height : Math.round((w * 2) / 3);
    const { props } = getImageProps({ src, alt, width: w, height: h, sizes });
    const settle = () => setPhase((current) => (current === "loading" ? "loaded" : current));
    return (
        // oxlint-disable-next-line nextjs/no-img-element -- next/image's own props via getImageProps(), only the srcSet trimmed
        <img
            {...props}
            ref={ref}
            alt={alt}
            srcSet={trimSrcSet(props.srcSet, sizes)}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : undefined}
            data-loading={phase === "loading" ? "" : undefined}
            onLoad={settle}
            onError={settle}
            className={cn(
                "h-auto w-full",
                phase === "loading" && "opacity-0",
                phase === "loaded" && "transition-opacity duration-300 ease-out motion-reduce:transition-none",
                className,
            )}
        />
    );
}
