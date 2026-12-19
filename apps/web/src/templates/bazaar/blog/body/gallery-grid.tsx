"use client";

import type { PostBodyGalleryItem as GalleryPicture } from "#/lib/content/post-body";
import { cn } from "#/templates/bazaar/lib/cn";
import { Carousel, type CarouselLabels } from "#/templates/bazaar/ui/carousel";
import { ChevronBack, ChevronForward } from "#/templates/bazaar/ui/layout";
import { useOverlay } from "#/templates/bazaar/ui/overlay";
import { FOCUS_RING, iconButtonClasses } from "#/templates/bazaar/ui/styles";

import { ImageLightbox, type LightboxLabels, ZoomHint, zoomName } from "./image-lightbox";
import { PostImage } from "./post-image";

/** A tile's `sizes`: a third or a half of the 40rem column (48rem wide at `xl` without a side panel), the whole phone width for a wide lead tile. */
function tileSizes(columns: 2 | 3, wide: boolean): string {
    const phone = wide ? "100vw" : "50vw";
    return columns === 3 ? `(min-width: 1280px) 16rem, (min-width: 768px) 30vw, ${phone}` : `(min-width: 768px) 20rem, ${phone}`;
}

/**
 * A post gallery as a grid of square tiles (2 columns, or 3 from `md`), each with its caption under
 * it; an odd count in two columns opens with one wide tile; a tile opens the lightbox on its picture, from where the reader steps through the gallery.
 * Copy comes in as props (`zoomLabels`, `lightbox`): this island ships no messages of its own.
 */
export function GalleryGrid({
    items,
    columns,
    zoomLabels,
    lightbox,
}: {
    items: GalleryPicture[];
    columns: 2 | 3;
    /** Each tile's accessible name («بزرگ‌نمایی تصویر ۲ از ۵»). */
    zoomLabels: string[];
    lightbox: LightboxLabels;
}) {
    const zoom = useOverlay<number>();
    /** An odd count in two columns opens with one wide tile, so the last row is never half empty. */
    const lead = items.length % 2 === 1 && items.length > 1;
    return (
        <>
            <ul
                className={cn(
                    "grid grid-cols-2 gap-x-2 gap-y-4 lg:gap-x-3",
                    columns === 3 && "md:grid-cols-3",
                    lead && "[&>li:first-child]:col-span-2 [&>li:first-child>button]:aspect-[2/1]",
                    lead && columns === 3 && "md:[&>li:first-child]:col-span-1 md:[&>li:first-child>button]:aspect-square",
                )}
            >
                {items.map((item, index) => (
                    <li key={`${item.mediaId}-${index}`} className="flex flex-col gap-2">
                        <button
                            type="button"
                            aria-label={zoomName(item.alt, zoomLabels[index] ?? "")}
                            onClick={() => zoom.open(index)}
                            className={cn(
                                "group/zoom relative isolate block aspect-square w-full cursor-zoom-in overflow-hidden rounded-card bg-muted media-shimmer",
                                FOCUS_RING,
                            )}
                        >
                            <PostImage
                                src={item.url}
                                alt={item.alt}
                                width={item.width}
                                height={item.height}
                                sizes={tileSizes(columns, lead && index === 0)}
                                className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out-expo group-hover/zoom:scale-[1.03] motion-reduce:transition-none motion-reduce:transform-none"
                            />
                            <ZoomHint />
                        </button>
                        {item.caption ? (
                            <p className="line-clamp-2 text-meta text-pretty text-muted-foreground">{item.caption}</p>
                        ) : null}
                    </li>
                ))}
            </ul>
            <ImageLightbox items={items} overlay={zoom} labels={lightbox} />
        </>
    );
}

/**
 * A post gallery as a carousel: one 16:10 slide at a time, and one row under it with the slide's
 * caption at the start and the «۲ / ۵» counter with round previous / next buttons at the end (no
 * dots, so the caption never floats apart from its controls).
 */
export function GalleryCarousel({
    items,
    label,
    labels,
    counters,
    previous,
    next,
}: {
    items: GalleryPicture[];
    label: string;
    labels: CarouselLabels;
    /** «۲ / ۵» per slide. */
    counters: string[];
    previous: string;
    next: string;
}) {
    return (
        <Carousel
            label={label}
            labels={labels}
            slideClassName="aspect-[16/10]"
            loop={false}
            renderFooter={({ selected, count, previous: goBack, next: goOn }) => (
                <div className="mt-3 flex items-start gap-4">
                    <p className="line-clamp-2 min-w-0 flex-1 pt-2 text-meta text-pretty text-muted-foreground">
                        {items[selected]?.caption}
                    </p>
                    {count > 1 ? (
                        <div className="flex shrink-0 items-center gap-2">
                            <span className="text-meta text-muted-foreground tabular-nums">{counters[selected]}</span>
                            <button
                                type="button"
                                aria-label={previous}
                                disabled={selected === 0}
                                onClick={goBack}
                                className={iconButtonClasses({ variant: "muted", size: "md" })}
                            >
                                <ChevronBack className="size-5" />
                            </button>
                            <button
                                type="button"
                                aria-label={next}
                                disabled={selected === count - 1}
                                onClick={goOn}
                                className={iconButtonClasses({ variant: "muted", size: "md" })}
                            >
                                <ChevronForward className="size-5" />
                            </button>
                        </div>
                    ) : null}
                </div>
            )}
        >
            {items.map((item, index) => (
                <div
                    key={`${item.mediaId}-${index}`}
                    className="relative isolate size-full overflow-hidden rounded-card bg-muted media-shimmer"
                >
                    <PostImage
                        src={item.url}
                        alt={item.alt}
                        width={item.width}
                        height={item.height}
                        sizes="(min-width: 768px) 40rem, 100vw"
                        className="absolute inset-0 size-full object-cover"
                    />
                </div>
            ))}
        </Carousel>
    );
}
