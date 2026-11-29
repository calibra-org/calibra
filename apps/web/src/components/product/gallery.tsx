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
            <div className="relative aspect-square overflow-hidden rounded-[1.75rem] border border-border">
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
            <div className="group relative aspect-square overflow-hidden rounded-[1.75rem] border border-border bg-surface">
                <Image
                    key={current.url}
                    src={current.url}
                    alt={current.alt || name}
                    fill
                    priority
                    sizes="(min-width: 1024px) 45vw, 100vw"
                    className="object-contain"
                />
                {images.length > 1 ? (
                    <>
                        <button
                            type="button"
                            onClick={() => step(-1)}
                            aria-label={t("previousImage")}
                            className="absolute start-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-background/90 text-foreground shadow-(--shadow-card) transition hover:bg-background"
                        >
                            <PrevIcon aria-hidden="true" className="size-5" />
                        </button>
                        <button
                            type="button"
                            onClick={() => step(1)}
                            aria-label={t("nextImage")}
                            className="absolute end-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-background/90 text-foreground shadow-(--shadow-card) transition hover:bg-background"
                        >
                            <NextIcon aria-hidden="true" className="size-5" />
                        </button>
                    </>
                ) : null}
            </div>
            {images.length > 1 ? (
                <ul className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
                    {images.map((img, i) => (
                        <li key={img.mediaId} className="shrink-0">
                            <button
                                type="button"
                                onClick={() => setIndex(i)}
                                aria-label={t("showImage", { index: i + 1 })}
                                aria-current={i === index ? "true" : undefined}
                                className={cn(
                                    "relative block size-18 overflow-hidden rounded-2xl border-2 bg-surface transition",
                                    i === index ? "border-accent" : "border-transparent opacity-70 hover:opacity-100",
                                )}
                            >
                                <Image src={img.thumb} alt="" fill sizes="72px" className="object-cover" />
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}
        </section>
    );
}
