"use client";

import { Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { FOCUS_RING } from "#/templates/bazaar/ui/styles";

/**
 * A video in a post (blog spec §6.8): a neutral poster (the provider's mark, the caption, a play
 * button) until the shopper asks for it, then the provider's player in a sandboxed 16:9 frame. No
 * third-party request happens before the click, so the page needs no new image host and sets no
 * third-party cookie on load. `src` is built from the stored provider and id (`embedSrc`), never a
 * merchant-typed URL, and autoplays, so one press plays the video; focus moves from the pressed
 * button into the player. The sandbox lets the player open its own links («Watch on YouTube») in a
 * new tab. Copy comes in as props: this island ships no messages.
 */
export function EmbedFacade({
    src,
    title,
    caption,
    playLabel,
    logoSrc,
}: {
    src: string;
    /** The frame's accessible name («ویدیو در آپارات» or the caption). */
    title: string;
    caption?: string;
    playLabel: string;
    /** The provider's mono mark (painted with the text colour through a CSS mask). */
    logoSrc?: string;
}) {
    const [playing, setPlaying] = useState(false);
    const frame = useRef<HTMLIFrameElement>(null);
    useEffect(() => {
        if (playing) frame.current?.focus();
    }, [playing]);
    if (playing) {
        return (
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
        );
    }
    const mask = logoSrc ? `url("${logoSrc}") center / contain no-repeat` : undefined;
    return (
        <button
            type="button"
            onClick={() => setPlaying(true)}
            className={cn(
                "group absolute inset-0 flex size-full flex-col items-center justify-center gap-3 bg-muted p-4 text-center text-foreground",
                FOCUS_RING,
            )}
        >
            <span className="grid size-16 place-items-center rounded-pill bg-accent text-accent-foreground shadow-float transition-transform group-hover:scale-105">
                <Play aria-hidden="true" className="size-7 translate-x-px fill-current" />
            </span>
            <span className="text-body font-bold">{playLabel}</span>
            {caption ? <span className="line-clamp-2 max-w-md text-body-sm text-muted-foreground">{caption}</span> : null}
            {mask ? (
                <span
                    aria-hidden="true"
                    className="absolute end-3 bottom-3 block size-6 bg-current text-muted-foreground"
                    style={{ mask, WebkitMask: mask }}
                />
            ) : null}
        </button>
    );
}
