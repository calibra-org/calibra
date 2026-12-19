"use client";

import type { PostBodyGalleryItem as GalleryPicture } from "#/lib/content/post-body";
import { cn } from "#/templates/bazaar/lib/cn";
import { Dialog } from "#/templates/bazaar/ui/dialog";
import { useOverlay } from "#/templates/bazaar/ui/overlay";
import { FOCUS_RING, PRESSABLE } from "#/templates/bazaar/ui/styles";

import { PostImage } from "./post-image";

/**
 * A post gallery as a grid of tiles (2 or 3 columns; 2 on phones); a tile opens the picture large in
 * a Base UI dialog with its caption. Copy comes in as props (`zoomLabels`, `titles`): this island
 * ships no messages of its own.
 */
export function GalleryGrid({
    items,
    columns,
    zoomLabels,
    titles,
}: {
    items: GalleryPicture[];
    columns: 2 | 3;
    /** Each tile's accessible name («بزرگ‌نمایی تصویر ۲ از ۵»). */
    zoomLabels: string[];
    /** Each picture's dialog title («تصویر ۲ از ۵»). */
    titles: string[];
}) {
    const zoom = useOverlay<number>();
    const open = zoom.payload === null ? null : items[zoom.payload];
    return (
        <>
            <ul className={cn("grid grid-cols-2 gap-2", columns === 3 && "md:grid-cols-3")}>
                {items.map((item, index) => (
                    <li key={`${item.mediaId}-${index}`}>
                        <button
                            type="button"
                            aria-label={zoomLabels[index]}
                            onClick={() => zoom.open(index)}
                            className={cn(
                                "block aspect-square w-full overflow-hidden rounded-card bg-muted",
                                PRESSABLE.card,
                                FOCUS_RING,
                            )}
                        >
                            <PostImage
                                src={item.url}
                                alt={item.alt}
                                width={item.width}
                                height={item.height}
                                sizes={columns === 3 ? "(min-width: 768px) 240px, 50vw" : "(min-width: 768px) 360px, 50vw"}
                                className="size-full object-cover"
                            />
                        </button>
                    </li>
                ))}
            </ul>
            {zoom.payload !== null && open ? (
                <Dialog {...zoom.props} title={titles[zoom.payload]} size="xl">
                    <figure className="flex flex-col gap-3 p-4">
                        <PostImage
                            src={open.url}
                            alt={open.alt}
                            width={open.width}
                            height={open.height}
                            sizes="(min-width: 1024px) 1024px, 100vw"
                            className="max-h-[70dvh] object-contain"
                        />
                        {open.caption ? (
                            <figcaption className="text-body-sm text-muted-foreground">{open.caption}</figcaption>
                        ) : null}
                    </figure>
                </Dialog>
            ) : null}
        </>
    );
}
