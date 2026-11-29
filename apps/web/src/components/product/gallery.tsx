"use client";

import { cn } from "@calibra/shared";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { useEffect, useState } from "react";

import { ProductImage } from "#/components/product/product-image";

export interface GalleryImage {
    mediaId: number;
    url: string;
    thumb: string;
    alt: string;
}

/**
 * Product gallery: a large image with previous/next controls and a thumbnail
 * strip. When the picked variation has its own image, `focusMediaId` jumps the gallery to it.
 */
export function Gallery({ images, name, focusMediaId }: { images: GalleryImage[]; name: string; focusMediaId?: number | null }) {
    const t = useTranslations("product");
    const locale = useLocale();
    const [index, setIndex] = useState(0);
    const rtl = locale === "fa";

    useEffect(() => {
        if (focusMediaId === null || focusMediaId === undefined) return;
        const at = images.findIndex((img) => img.mediaId === focusMediaId);
        if (at >= 0) setIndex(at);
    }, [focusMediaId, images]);

    if (images.length === 0) {
        return (
            <div className="relative aspect-square overflow-hidden rounded-2xl bg-muted">
                <ProductImage src={null} alt={name} sizes="50vw" />
            </div>
        );
    }

    const current = images[Math.min(index, images.length - 1)]!;
    const step = (delta: number) => setIndex((i) => (i + delta + images.length) % images.length);
    const PrevIcon = rtl ? ChevronRight : ChevronLeft;
    const NextIcon = rtl ? ChevronLeft : ChevronRight;

    return (
        <section aria-label={t("gallery")} className="space-y-3">
            <div className="group relative aspect-square overflow-hidden rounded-2xl bg-muted">
                <Image
                    key={current.url}
                    src={current.url}
                    alt={current.alt || name}
                    fill
                    loading="eager"
                    fetchPriority="high"
                    sizes="(min-width: 1024px) 45vw, 100vw"
                    className="animate-fade-in object-contain p-[6%] mix-blend-multiply dark:mix-blend-normal"
                />
                {images.length > 1 ? (
                    <>
                        <button
                            type="button"
                            onClick={() => step(-1)}
                            aria-label={t("previousImage")}
                            className="absolute start-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-raised/95 text-foreground opacity-100 shadow-card transition hover:bg-raised md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
                        >
                            <PrevIcon aria-hidden="true" className="size-5" />
                        </button>
                        <button
                            type="button"
                            onClick={() => step(1)}
                            aria-label={t("nextImage")}
                            className="absolute end-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-raised/95 text-foreground opacity-100 shadow-card transition hover:bg-raised md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
                        >
                            <NextIcon aria-hidden="true" className="size-5" />
                        </button>
                    </>
                ) : null}
            </div>
            {images.length > 1 ? (
                <ul className="scrollbar-none flex gap-2 overflow-x-auto pb-1">
                    {images.map((img, i) => (
                        <li key={img.mediaId} className="shrink-0">
                            <button
                                type="button"
                                onClick={() => setIndex(i)}
                                aria-label={t("showImage", { index: i + 1 })}
                                aria-current={i === index ? "true" : undefined}
                                className={cn(
                                    "relative block size-16 overflow-hidden rounded-lg bg-muted ring-offset-2 ring-offset-background transition sm:size-18",
                                    i === index ? "ring-2 ring-accent-ink" : "opacity-75 hover:opacity-100",
                                )}
                            >
                                <Image
                                    src={img.thumb}
                                    alt=""
                                    fill
                                    sizes="72px"
                                    className="object-contain p-1.5 mix-blend-multiply dark:mix-blend-normal"
                                />
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}
        </section>
    );
}
