"use client";

import { ArrowUpLeft, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { FOCUS_RING } from "#/templates/bazaar/ui/styles";

/**
 * A video in a post (blog spec §5.11): a dark poster (the provider's mark and name at the top, the
 * caption as its title at the bottom, a round play button in the middle) until the reader asks for
 * it, then the provider's player in a sandboxed 16:9 frame, with the caption moving under it. No
 * third-party request happens before the click, so the page needs no new image host and sets no
 * third-party cookie on load. `src` is built from the stored provider and id (`embedSrc`), never a
 * merchant-typed URL, and autoplays, so one press plays the video; focus moves from the pressed
 * button into the player. The sandbox lets the player open its own links in a new tab. Copy comes
 * in as props: this island ships no messages.
 */
export function EmbedFacade({
    src,
    pageUrl,
    title,
    caption,
    provider,
    playLabel,
    openLabel,
    logoSrc,
}: {
    src: string;
    /** The provider's own page for the video («دیدن در آپارات»). */
    pageUrl: string;
    /** The frame's accessible name («ویدیو در آپارات» or the caption). */
    title: string;
    caption?: string;
    /** The provider's name as shown on the poster. */
    provider: string;
    playLabel: string;
    openLabel: string;
    /** The provider's mono mark (painted white through a CSS mask). */
    logoSrc?: string;
}) {
    const [playing, setPlaying] = useState(false);
    const frame = useRef<HTMLIFrameElement>(null);
    useEffect(() => {
        if (playing) frame.current?.focus();
    }, [playing]);
    const mask = logoSrc ? `url("${logoSrc}") center / contain no-repeat` : undefined;
    return (
        <>
            <div className="relative isolate aspect-video overflow-hidden rounded-card bg-foreground text-background">
                {playing ? (
                    <iframe
                        ref={frame}
                        src={src}
                        title={title}
                        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                        allowFullScreen
                        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
                        referrerPolicy="strict-origin-when-cross-origin"
                        className="absolute inset-0 size-full border-0"
                    />
                ) : (
                    <button
                        type="button"
                        onClick={() => setPlaying(true)}
                        aria-label={caption ? `${playLabel}: ${caption}` : playLabel}
                        className={cn("group absolute inset-0 size-full text-start", FOCUS_RING, "focus-visible:ring-inset")}
                    >
                        <span
                            aria-hidden="true"
                            className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,color-mix(in_oklch,var(--color-background)_10%,transparent),transparent_70%)]"
                        />
                        <span className="absolute start-4 top-4 flex items-center gap-2 text-meta font-bold text-background/90 lg:start-5 lg:top-5">
                            {mask ? (
                                <span aria-hidden="true" className="block size-5 bg-current" style={{ mask, WebkitMask: mask }} />
                            ) : null}
                            {provider}
                        </span>
                        <span className="absolute inset-0 grid place-items-center">
                            <span className="grid size-16 place-items-center rounded-full bg-background/95 text-foreground shadow-float transition-transform duration-300 ease-out-expo group-hover:scale-105 motion-reduce:transition-none">
                                <Play aria-hidden="true" className="size-6 translate-x-0.5 fill-current" />
                            </span>
                        </span>
                        {caption ? (
                            <span className="absolute inset-x-4 bottom-4 line-clamp-2 text-[1rem] leading-7 font-bold text-pretty text-background lg:inset-x-5 lg:bottom-5 lg:text-[1.125rem]">
                                {caption}
                            </span>
                        ) : null}
                    </button>
                )}
            </div>
            <figcaption className="mt-3 flex items-start justify-between gap-4 text-meta text-muted-foreground">
                <span className="min-w-0 flex-1 text-pretty">{playing ? caption : null}</span>
                <a
                    href={pageUrl}
                    target="_blank"
                    rel="nofollow noopener noreferrer"
                    className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-control font-medium hover:text-accent-ink",
                        FOCUS_RING,
                    )}
                >
                    {openLabel}
                    <ArrowUpLeft aria-hidden="true" className="size-3.5 ltr:-scale-x-100" />
                </a>
            </figcaption>
        </>
    );
}
