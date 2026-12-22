"use client";

import { directionFor, type Locale } from "@raayti/shared/i18n";
import useEmblaCarousel from "embla-carousel-react";
import { Images, ZoomIn } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { formatNumber } from "#/lib/format";
import type { GalleryImage } from "#/lib/page-models/product";
import { directDrag } from "#/templates/bazaar/lib/carousel-drag";
import { cn } from "#/templates/bazaar/lib/cn";
import { edgeSafeWatchDrag } from "#/templates/bazaar/lib/touch";

import { ProductImage } from "../product/product-image";
import { ChevronBack, ChevronForward } from "../ui/layout";
import { type OverlayController, useOverlay } from "../ui/overlay";
import { Sheet } from "../ui/sheet";
import { FOCUS_RING, iconButtonClasses } from "../ui/styles";

import { useVariationImage } from "./purchase";

/** How many thumbnails the desktop strip shows before the "+N" tile. */
const THUMBS = 5;

/** An embla carousel in the page direction, with its selected index kept in state. */
function useCarousel(startIndex = 0, canDrag?: () => boolean) {
    const locale = useLocale();
    const direction = directionFor(locale as Locale);
    const [ref, api] = useEmblaCarousel({
        direction,
        startIndex,
        loop: false,
        containScroll: "trimSnaps",
        watchDrag: edgeSafeWatchDrag(canDrag),
    });
    useEffect(() => (api ? directDrag(api) : undefined), [api]);
    const [index, setIndex] = useState(startIndex);
    useEffect(() => {
        if (!api) return;
        const onSelect = () => setIndex(api.selectedScrollSnap());
        onSelect();
        api.on("select", onSelect);
        api.on("reInit", onSelect);
        return () => {
            api.off("select", onSelect);
            api.off("reInit", onSelect);
        };
    }, [api]);
    return { ref, api, index };
}

/**
 * The product gallery. **Phones:** a swipeable full-width carousel (embla, page direction) with a
 * counter pill; a tap opens the zoom viewer. **Desktop:** the stage image (click → zoom viewer), a
 * thumbnail strip with a "+N" tile, and an action rail (`actions`: heart, share) beside the stage.
 * Picking a variation with its own image jumps to it. The first image is the LCP (`priority`).
 */
export function Gallery({ images, name, actions }: { images: GalleryImage[]; name: string; actions?: ReactNode }) {
    const t = useTranslations("product");
    const tp = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const focusMediaId = useVariationImage();
    const mobile = useCarousel();
    const [active, setActive] = useState(0);
    const viewer = useOverlay<number>();
    const [seenFocus, setSeenFocus] = useState<number | null>(null);
    const focusIndex = focusMediaId === null ? -1 : images.findIndex((img) => img.mediaId === focusMediaId);

    /** A newly picked variation image becomes the stage (state adjusted while rendering, not in an effect). */
    if (focusMediaId !== seenFocus) {
        setSeenFocus(focusMediaId);
        if (focusIndex >= 0) setActive(focusIndex);
    }

    useEffect(() => {
        if (focusIndex >= 0) mobile.api?.scrollTo(focusIndex);
    }, [focusIndex, mobile.api]);

    if (images.length === 0) {
        return (
            <div className="relative aspect-square w-full overflow-hidden rounded-tile bg-muted">
                <ProductImage src={null} alt={name} sizes="(min-width: 1024px) 40vw, 100vw" />
            </div>
        );
    }

    const stage = images[Math.min(active, images.length - 1)]!;
    const more = images.length - THUMBS;

    return (
        <section aria-label={t("gallery")} aria-roledescription="carousel" className="flex flex-col gap-3">
            <div className="relative -mx-4 lg:hidden">
                <div ref={mobile.ref} className="overflow-hidden">
                    <ul className="flex touch-pan-y">
                        {images.map((img, i) => (
                            <li
                                key={img.mediaId}
                                className="min-w-0 shrink-0 grow-0 basis-full px-4"
                                inert={i !== mobile.index}
                                aria-hidden={i !== mobile.index || undefined}
                                aria-roledescription="slide"
                                aria-label={tp("slideOf", { index: i + 1, total: images.length })}
                            >
                                <button
                                    type="button"
                                    onClick={() => viewer.open(i)}
                                    aria-label={tp("zoomImage", { index: i + 1, name: img.alt || name })}
                                    className={cn(
                                        "relative block aspect-square w-full overflow-hidden rounded-tile bg-surface",
                                        FOCUS_RING,
                                    )}
                                >
                                    <Image
                                        src={img.url}
                                        alt=""
                                        fill
                                        sizes="100vw"
                                        priority={i === 0}
                                        loading={i === 0 ? "eager" : "lazy"}
                                        className="object-contain p-[4%] mix-blend-multiply"
                                    />
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
                {images.length > 1 ? (
                    <span
                        aria-hidden="true"
                        className="absolute start-7 bottom-3 inline-flex h-7 items-center gap-1.5 rounded-pill bg-toast/80 px-2.5 text-caption font-bold text-toast-foreground tabular-nums"
                    >
                        <Images className="size-3.5" />
                        {formatNumber(mobile.index + 1, locale)} / {formatNumber(images.length, locale)}
                    </span>
                ) : null}
                {images.length > 1 ? (
                    <div aria-hidden="true" className="mt-2 flex justify-center gap-1">
                        {images.map((img, i) => (
                            <span
                                key={img.mediaId}
                                className={cn(
                                    "h-1.5 rounded-pill transition-all duration-250",
                                    i === mobile.index ? "w-4 bg-accent" : "w-1.5 bg-border-strong",
                                )}
                            />
                        ))}
                    </div>
                ) : null}
            </div>

            <div className="hidden gap-3 lg:flex">
                {actions ? <div className="flex shrink-0 flex-col gap-1">{actions}</div> : null}
                <div className="flex min-w-0 flex-1 flex-col gap-3">
                    <button
                        type="button"
                        onClick={() => viewer.open(active)}
                        aria-label={tp("zoomImage", { index: active + 1, name: stage.alt || name })}
                        className={cn(
                            "group relative block aspect-square w-full cursor-zoom-in overflow-hidden rounded-tile bg-surface",
                            FOCUS_RING,
                        )}
                    >
                        <Image
                            key={stage.url}
                            src={stage.url}
                            alt=""
                            fill
                            sizes="(min-width: 1280px) 34vw, 40vw"
                            priority={active === 0}
                            className="animate-fade-in object-contain p-[5%] mix-blend-multiply"
                        />
                        <span
                            aria-hidden="true"
                            className="absolute end-3 bottom-3 grid size-9 place-items-center rounded-full bg-surface/90 text-muted-foreground opacity-0 shadow-xs transition-opacity group-hover:opacity-100"
                        >
                            <ZoomIn className="size-5" />
                        </span>
                    </button>
                    {images.length > 1 ? (
                        <ul className="flex gap-2">
                            {images.slice(0, THUMBS).map((img, i) => {
                                const last = i === THUMBS - 1 && more > 0;
                                return (
                                    <li key={img.mediaId}>
                                        <button
                                            type="button"
                                            onClick={() => (last ? viewer.open(i) : setActive(i))}
                                            onMouseEnter={() => (last ? undefined : setActive(i))}
                                            aria-label={
                                                last ? tp("moreImages", { count: more + 1 }) : t("showImage", { index: i + 1 })
                                            }
                                            aria-current={i === active && !last ? "true" : undefined}
                                            className={cn(
                                                "relative block size-18 overflow-hidden rounded-card border bg-surface transition-colors",
                                                FOCUS_RING,
                                                i === active && !last
                                                    ? "border-accent"
                                                    : "border-divider hover:border-border-strong",
                                            )}
                                        >
                                            <Image
                                                src={img.thumb}
                                                alt=""
                                                fill
                                                sizes="72px"
                                                className={cn("object-contain p-1.5 mix-blend-multiply", last && "blur-[2px]")}
                                            />
                                            {last ? (
                                                <span className="absolute inset-0 grid place-items-center bg-surface/60 text-title-sm font-bold text-foreground">
                                                    +{formatNumber(more + 1, locale)}
                                                </span>
                                            ) : null}
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    ) : null}
                </div>
            </div>

            <ZoomViewer images={images} name={name} viewer={viewer} />
        </section>
    );
}

/**
 * The full-screen image viewer: a swipeable carousel of the full-size images; tap/click zooms 2.25×
 * around the pointer (tap again to zoom out), arrows on desktop, thumbnails underneath, Esc closes.
 */
function ZoomViewer({ images, name, viewer }: { images: GalleryImage[]; name: string; viewer: OverlayController<number> }) {
    if (viewer.payload === null) return null;
    return (
        <Sheet {...viewer.props} side="full" title={<bdi>{name}</bdi>} bodyClassName="flex flex-col p-0">
            <ZoomCarousel key={viewer.session} images={images} name={name} start={viewer.payload} />
        </Sheet>
    );
}

function ZoomCarousel({ images, name, start }: { images: GalleryImage[]; name: string; start: number }) {
    const t = useTranslations("product");
    const tp = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
    const zoomed = useRef(false);
    useEffect(() => {
        zoomed.current = zoom !== null;
    }, [zoom]);
    /** A zoomed image pans with the pointer instead of swiping to the next one. */
    const canDrag = useCallback(() => !zoomed.current, []);
    const { ref, api, index } = useCarousel(start, canDrag);
    const [zoomIndex, setZoomIndex] = useState(index);

    /** Moving to another image resets the zoom (adjusted while rendering). */
    if (index !== zoomIndex) {
        setZoomIndex(index);
        setZoom(null);
    }

    const toggleZoom = useCallback(
        (event: MouseEvent<HTMLButtonElement>) => {
            if (zoom) {
                setZoom(null);
                return;
            }
            const box = event.currentTarget.getBoundingClientRect();
            setZoom({ x: ((event.clientX - box.left) / box.width) * 100, y: ((event.clientY - box.top) / box.height) * 100 });
        },
        [zoom],
    );

    const moveZoom = (event: MouseEvent<HTMLButtonElement>) => {
        if (!zoom || event.buttons !== 0) return;
        const box = event.currentTarget.getBoundingClientRect();
        setZoom({ x: ((event.clientX - box.left) / box.width) * 100, y: ((event.clientY - box.top) / box.height) * 100 });
    };

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1">
                <div ref={ref} className="h-full overflow-hidden">
                    <ul className="flex h-full">
                        {images.map((img, i) => (
                            <li key={img.mediaId} className="relative h-full min-w-0 shrink-0 grow-0 basis-full">
                                <button
                                    type="button"
                                    onClick={toggleZoom}
                                    onMouseMove={moveZoom}
                                    aria-label={zoom && i === index ? tp("zoomOut") : tp("zoomIn")}
                                    className={cn(
                                        "relative block size-full overflow-hidden outline-none",
                                        zoom && i === index ? "cursor-zoom-out" : "cursor-zoom-in",
                                    )}
                                >
                                    <Image
                                        src={img.full}
                                        alt={img.alt || name}
                                        fill
                                        sizes="100vw"
                                        loading={Math.abs(i - start) <= 1 ? "eager" : "lazy"}
                                        className="object-contain p-4 transition-transform duration-250 ease-(--ease-out-expo) motion-reduce:transition-none"
                                        style={
                                            zoom && i === index
                                                ? { transform: "scale(2.25)", transformOrigin: `${zoom.x}% ${zoom.y}%` }
                                                : undefined
                                        }
                                    />
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
                {images.length > 1 ? (
                    <>
                        <button
                            type="button"
                            onClick={() => api?.scrollPrev()}
                            disabled={index === 0}
                            aria-label={t("previousImage")}
                            className={iconButtonClasses({
                                size: "lg",
                                variant: "surface",
                                className: "absolute start-4 top-1/2 hidden -translate-y-1/2 md:inline-grid",
                            })}
                        >
                            <ChevronBack className="size-5" />
                        </button>
                        <button
                            type="button"
                            onClick={() => api?.scrollNext()}
                            disabled={index === images.length - 1}
                            aria-label={t("nextImage")}
                            className={iconButtonClasses({
                                size: "lg",
                                variant: "surface",
                                className: "absolute end-4 top-1/2 hidden -translate-y-1/2 md:inline-grid",
                            })}
                        >
                            <ChevronForward className="size-5" />
                        </button>
                    </>
                ) : null}
            </div>
            <div className="flex shrink-0 flex-col items-center gap-2 border-t border-divider px-4 py-3">
                <p className="text-body-sm text-muted-foreground tabular-nums" aria-live="polite">
                    {formatNumber(index + 1, locale)} / {formatNumber(images.length, locale)}
                </p>
                {images.length > 1 ? (
                    <ul className="flex max-w-full gap-2 overflow-x-auto scrollbar-none">
                        {images.map((img, i) => (
                            <li key={img.mediaId} className="shrink-0">
                                <button
                                    type="button"
                                    onClick={() => api?.scrollTo(i)}
                                    aria-label={t("showImage", { index: i + 1 })}
                                    aria-current={i === index ? "true" : undefined}
                                    className={cn(
                                        "relative block size-14 overflow-hidden rounded-card border bg-surface",
                                        FOCUS_RING,
                                        i === index ? "border-accent" : "border-divider opacity-70 hover:opacity-100",
                                    )}
                                >
                                    <Image
                                        src={img.thumb}
                                        alt=""
                                        fill
                                        sizes="56px"
                                        className="object-contain p-1 mix-blend-multiply"
                                    />
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </div>
        </div>
    );
}
