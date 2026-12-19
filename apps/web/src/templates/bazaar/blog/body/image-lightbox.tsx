"use client";

import { Maximize2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import type { PostBodyGalleryItem as Picture } from "#/lib/content/post-body";
import { cn } from "#/templates/bazaar/lib/cn";
import { Dialog } from "#/templates/bazaar/ui/dialog";
import { ChevronBack, ChevronForward } from "#/templates/bazaar/ui/layout";
import { type OverlayController, useOverlay } from "#/templates/bazaar/ui/overlay";
import { FOCUS_RING, iconButtonClasses } from "#/templates/bazaar/ui/styles";

import { PostImage } from "./post-image";

/** The lightbox's copy, prepared on the server (this island ships no messages). */
export interface LightboxLabels {
    /** Each picture's dialog title («تصویر ۲ از ۵»). */
    titles: readonly string[];
    /** Each picture's counter («۲ از ۵»); only shown with more than one picture. */
    counters: readonly string[];
    previous: string;
    next: string;
}

/**
 * A post picture shown large in a Base UI dialog, with its caption under it and, for a gallery, the
 * «۲ از ۵» counter with previous / next (buttons and the arrow keys, in the page's direction). Opened
 * through {@link useOverlay} with the index to show.
 */
export function ImageLightbox({
    items,
    overlay,
    labels,
}: {
    items: readonly Picture[];
    overlay: OverlayController<number>;
    labels: LightboxLabels;
}) {
    if (overlay.payload === null) return null;
    return <LightboxDialog key={overlay.session} items={items} overlay={overlay} labels={labels} initial={overlay.payload} />;
}

/** One opening of the lightbox: it starts on the picture it was opened for and steps from there. */
function LightboxDialog({
    items,
    overlay,
    labels,
    initial,
}: {
    items: readonly Picture[];
    overlay: OverlayController<number>;
    labels: LightboxLabels;
    initial: number;
}) {
    const [index, setIndex] = useState(initial);
    const many = items.length > 1;
    const open = overlay.isOpen;
    useEffect(() => {
        if (!many || !open) return;
        const onKey = (event: KeyboardEvent) => {
            const rtl = document.documentElement.dir === "rtl";
            const by = { ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1 }[event.key];
            if (by !== undefined) setIndex((current) => (current + by + items.length) % items.length);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [many, open, items.length]);
    const picture = items[index] ?? items[0];
    if (!picture) return null;
    const step = (by: number) => setIndex((current) => (current + by + items.length) % items.length);
    return (
        <Dialog {...overlay.props} title={labels.titles[index]} size="xl">
            <figure className="flex flex-col gap-4">
                <div className="grid place-items-center overflow-hidden rounded-card bg-muted">
                    <PostImage
                        key={picture.mediaId + "-" + index}
                        src={picture.url}
                        alt={picture.alt}
                        width={picture.width}
                        height={picture.height}
                        sizes="(min-width: 1024px) 64rem, 100vw"
                        className="max-h-[min(70dvh,40rem)] w-auto max-w-full object-contain"
                    />
                </div>
                {picture.caption || many ? (
                    <div className="flex items-center gap-4">
                        <figcaption className="min-w-0 flex-1 text-meta text-pretty text-muted-foreground">
                            {picture.caption}
                        </figcaption>
                        {many ? (
                            <div className="flex shrink-0 items-center gap-2">
                                <span className="text-meta text-muted-foreground tabular-nums">{labels.counters[index]}</span>
                                <button
                                    type="button"
                                    aria-label={labels.previous}
                                    onClick={() => step(-1)}
                                    className={iconButtonClasses({ variant: "muted", size: "md" })}
                                >
                                    <ChevronBack className="size-5" />
                                </button>
                                <button
                                    type="button"
                                    aria-label={labels.next}
                                    onClick={() => step(1)}
                                    className={iconButtonClasses({ variant: "muted", size: "md" })}
                                >
                                    <ChevronForward className="size-5" />
                                </button>
                            </div>
                        ) : null}
                    </div>
                ) : null}
            </figure>
        </Dialog>
    );
}

/** The quiet zoom hint in the corner of a picture that opens the lightbox (shown on hover and focus). */
export function ZoomHint() {
    return (
        <span
            aria-hidden="true"
            className="pointer-events-none absolute end-3 top-3 grid size-9 place-items-center rounded-full bg-surface/90 text-foreground opacity-0 shadow-float transition-opacity group-hover/zoom:opacity-100 group-focus-visible/zoom:opacity-100"
        >
            <Maximize2 className="size-4" />
        </span>
    );
}

/**
 * One body picture that opens itself in the lightbox: the whole picture is the button (its name is
 * the zoom label), the caption stays outside it in the figure.
 */
export function ZoomablePicture({
    picture,
    zoomLabel,
    labels,
    sizes,
    priority,
    className,
}: {
    picture: Picture;
    zoomLabel: string;
    labels: LightboxLabels;
    sizes: string;
    priority?: boolean;
    className?: string;
}): ReactNode {
    const zoom = useOverlay<number>();
    return (
        <>
            <button
                type="button"
                aria-label={zoomLabel}
                onClick={() => zoom.open(0)}
                className={cn(
                    "group/zoom relative block w-full cursor-zoom-in overflow-hidden bg-muted media-shimmer",
                    FOCUS_RING,
                    className,
                )}
            >
                <PostImage
                    src={picture.url}
                    alt={picture.alt}
                    width={picture.width}
                    height={picture.height}
                    sizes={sizes}
                    priority={priority}
                />
                <ZoomHint />
            </button>
            <ImageLightbox items={[picture]} overlay={zoom} labels={labels} />
        </>
    );
}
