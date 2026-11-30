"use client";

import { useTranslations } from "next-intl";

import { ImageOff, Monitor, Phone } from "#/icons";
import { cn } from "#/lib/utils";

import type { BannerCopy } from "./banner-form";

interface ArtworkFrameProps {
    url: string | null;
    aspectRatio: string;
    alt: string;
    className?: string;
    /** Overlay copy, drawn the way the storefront draws it over the artwork's start edge. */
    copy?: BannerCopy | null;
}

/**
 * One artwork box at the placement's real aspect ratio, filled edge to edge (`object-cover`) the
 * way the storefront crops it. Without an image: a muted box with an icon.
 */
export function ArtworkFrame({ url, aspectRatio, alt, className, copy }: ArtworkFrameProps) {
    const hasCopy = copy !== undefined && copy !== null && (copy.title || copy.subtitle || copy.cta);
    return (
        <div
            className={cn("relative overflow-hidden rounded-lg border border-border bg-muted", className)}
            style={{ aspectRatio }}
        >
            {url ? (
                // oxlint-disable-next-line nextjs/no-img-element -- media-bucket preview; the admin has no next/image loader for it
                <img src={url} alt={alt} className="size-full object-cover" loading="lazy" />
            ) : (
                <div className="grid size-full place-items-center text-muted-foreground">
                    <ImageOff className="size-5" aria-hidden="true" />
                </div>
            )}
            {hasCopy ? (
                <div className="absolute inset-y-0 start-0 flex w-3/5 flex-col justify-center gap-0.5 bg-linear-to-r from-foreground/60 to-transparent p-[4%] text-background rtl:bg-linear-to-l">
                    {copy.title ? (
                        <p className="line-clamp-2 font-bold text-[clamp(0.6rem,2.4cqw,1.1rem)]">{copy.title}</p>
                    ) : null}
                    {copy.subtitle ? (
                        <p className="line-clamp-1 text-[clamp(0.5rem,1.6cqw,0.8rem)] opacity-90">{copy.subtitle}</p>
                    ) : null}
                    {copy.cta ? (
                        <span className="mt-1 w-fit rounded-full bg-background px-2 py-0.5 font-medium text-[clamp(0.5rem,1.4cqw,0.75rem)] text-foreground">
                            {copy.cta}
                        </span>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

interface BannerPreviewProps {
    desktopUrl: string | null;
    mobileUrl: string | null;
    desktopAspect: string;
    mobileAspect: string;
    copy: BannerCopy;
}

/**
 * The sheet's live preview: the banner on a wide screen and on a phone, each at its placement
 * ratio. A banner without mobile artwork falls back to the desktop artwork cropped to the phone box.
 */
export function BannerPreview({ desktopUrl, mobileUrl, desktopAspect, mobileAspect, copy }: BannerPreviewProps) {
    const t = useTranslations("Banners.preview");
    return (
        <section aria-label={t("title")} className="grid gap-3 rounded-xl border border-border bg-muted/30 p-3">
            <div className="grid gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground text-xs">
                    <Monitor className="size-3.5" aria-hidden="true" />
                    {t("desktop")}
                </span>
                <div className="@container">
                    <ArtworkFrame url={desktopUrl} aspectRatio={desktopAspect} alt="" copy={copy} />
                </div>
            </div>
            <div className="grid gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground text-xs">
                    <Phone className="size-3.5" aria-hidden="true" />
                    {mobileUrl ? t("mobile") : t("mobileFallback")}
                </span>
                <div className="@container w-1/2 min-w-40">
                    <ArtworkFrame url={mobileUrl ?? desktopUrl} aspectRatio={mobileAspect} alt="" copy={copy} />
                </div>
            </div>
        </section>
    );
}
