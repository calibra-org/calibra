"use client";

import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { Maximize2, X } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";

import type { PostBodyGalleryItem as Picture } from "#/lib/content/post-body";
import { cn } from "#/templates/bazaar/lib/cn";
import { ChevronBack, ChevronForward } from "#/templates/bazaar/ui/layout";
import { type OverlayController, useOverlay } from "#/templates/bazaar/ui/overlay";
import { FOCUS_RING } from "#/templates/bazaar/ui/styles";

import { PostImage } from "./post-image";

/** The lightbox's copy, prepared on the server (this island ships no messages). */
export interface LightboxLabels {
    /** Each picture's dialog title («تصویر ۲ از ۵»). */
    titles: readonly string[];
    /** Each picture's counter («۲ از ۵»); only shown with more than one picture. */
    counters: readonly string[];
    previous: string;
    next: string;
    close: string;
}

/** The viewer's round controls: light glyphs on a translucent dark disc. */
const VIEWER_BUTTON = cn(
    "grid size-11 shrink-0 place-items-center rounded-full bg-surface/10 text-surface transition-colors hover:bg-surface/20",
    FOCUS_RING,
    "focus-visible:ring-offset-0",
);

/**
 * A post picture shown large in an immersive viewer (Base UI Dialog): the page dims to near black,
 * the picture fills the screen at its own ratio, the caption and the «۲ از ۵» counter sit under it in
 * light ink, and a gallery steps with previous / next (buttons, and the arrow keys without a
 * modifier, in the post's own direction). Opened through {@link useOverlay} with the index to show.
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

/** The arrow keys' step in a writing direction; `undefined` for any other key or with a modifier (Alt+← is the browser's back). */
export function arrowStep(event: Pick<KeyboardEvent, "key" | "altKey" | "metaKey" | "ctrlKey" | "shiftKey">, rtl: boolean) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return undefined;
    if (event.key === "ArrowLeft") return rtl ? 1 : -1;
    if (event.key === "ArrowRight") return rtl ? -1 : 1;
    return undefined;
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
    /** The post's own direction (an English page may show a Persian post), read from what opened the viewer. */
    const [dir] = useState<"rtl" | "ltr">(() => {
        const from = document.activeElement?.closest("[dir]")?.getAttribute("dir") ?? document.documentElement.dir;
        return from === "rtl" ? "rtl" : "ltr";
    });
    const picture = items[index] ?? items[0];
    if (!picture) return null;
    const step = (by: number) => setIndex((current) => (current + by + items.length) % items.length);
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (!many) return;
        const by = arrowStep(event, dir === "rtl");
        if (by === undefined) return;
        event.preventDefault();
        step(by);
    };
    return (
        <BaseDialog.Root {...overlay.props}>
            <BaseDialog.Portal>
                <BaseDialog.Backdrop className="fixed inset-0 z-overlay bg-foreground/95 motion-backdrop" />
                <BaseDialog.Popup
                    dir={dir}
                    onKeyDown={onKeyDown}
                    className="fixed inset-0 z-overlay flex flex-col text-surface outline-none motion-dialog"
                >
                    <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
                        <BaseDialog.Title className="text-meta font-medium text-surface/70 tabular-nums">
                            {many ? labels.counters[index] : <span className="sr-only">{labels.titles[index]}</span>}
                            {many ? <span className="sr-only"> {labels.titles[index]}</span> : null}
                        </BaseDialog.Title>
                        <BaseDialog.Close aria-label={labels.close} className={VIEWER_BUTTON}>
                            <X aria-hidden="true" className="size-5" />
                        </BaseDialog.Close>
                    </div>
                    <figure className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-4 py-4 sm:px-20">
                        <div className="grid min-h-0 w-full flex-1 place-items-center">
                            <PostImage
                                key={picture.mediaId + "-" + index}
                                src={picture.url}
                                alt={picture.alt}
                                width={picture.width}
                                height={picture.height}
                                sizes="100vw"
                                className="max-h-[calc(100dvh-11rem)] w-auto max-w-full rounded-card object-contain"
                            />
                        </div>
                        {picture.caption ? (
                            <figcaption className="max-w-[40rem] text-center text-meta text-pretty text-surface/75">
                                {picture.caption}
                            </figcaption>
                        ) : null}
                    </figure>
                    {many ? (
                        <div className="flex shrink-0 items-center justify-center gap-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pointer-events-none sm:absolute sm:inset-x-4 sm:top-1/2 sm:-translate-y-1/2 sm:justify-between sm:pb-0">
                            <button
                                type="button"
                                aria-label={labels.previous}
                                onClick={() => step(-1)}
                                className={cn(VIEWER_BUTTON, "sm:pointer-events-auto")}
                            >
                                <ChevronBack className="size-5" />
                            </button>
                            <button
                                type="button"
                                aria-label={labels.next}
                                onClick={() => step(1)}
                                className={cn(VIEWER_BUTTON, "sm:pointer-events-auto")}
                            >
                                <ChevronForward className="size-5" />
                            </button>
                        </div>
                    ) : null}
                </BaseDialog.Popup>
            </BaseDialog.Portal>
        </BaseDialog.Root>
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
 * One body picture that opens itself in the lightbox: the whole picture is the button, named by the
 * picture's alt followed by the zoom label (so the writer's alt is still announced), the caption
 * stays outside it in the figure.
 */
export function ZoomablePicture({
    picture,
    zoomLabel,
    labels,
    sizes,
    priority,
    className,
    imageClassName,
}: {
    picture: Picture;
    zoomLabel: string;
    labels: LightboxLabels;
    sizes: string;
    priority?: boolean;
    className?: string;
    /** Classes for the picture itself (a product shot's height cap). */
    imageClassName?: string;
}): ReactNode {
    const zoom = useOverlay<number>();
    return (
        <>
            <button
                type="button"
                aria-label={zoomName(picture.alt, zoomLabel)}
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
                    className={imageClassName}
                />
                <ZoomHint />
            </button>
            <ImageLightbox items={[picture]} overlay={zoom} labels={labels} />
        </>
    );
}

/** A zoom button's accessible name: the picture's alt, then the zoom label («…، بزرگ‌نمایی تصویر»). */
export function zoomName(alt: string, label: string): string {
    const text = alt.trim();
    return text ? `${text}، ${label}` : label;
}
