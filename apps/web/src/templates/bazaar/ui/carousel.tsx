"use client";

import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { directionFor, type Locale } from "@raayti/shared/i18n";
import Autoplay from "embla-carousel-autoplay";
import useEmblaCarousel from "embla-carousel-react";
import { Pause, Play } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Children, type ReactNode, useEffect, useState, useSyncExternalStore } from "react";

import { directDrag, warmNeighbours } from "#/templates/bazaar/lib/carousel-drag";
import { cn } from "#/templates/bazaar/lib/cn";
import { edgeSafeWatchDrag } from "#/templates/bazaar/lib/touch";

import { ChevronBack, ChevronForward } from "./layout";
import { FOCUS_RING, iconButtonClasses } from "./styles";

/** Swipes start anywhere but the screen's edge strips, which belong to the system back gesture. */
const EDGE_SAFE_DRAG = edgeSafeWatchDrag();

/** A dot's fill: light dots over a slide, accent dots under it. */
function dotTone(controls: "overlay" | "below", active: boolean): string {
    if (controls === "overlay") return active ? "bg-surface" : "bg-surface/55";
    return active ? "bg-accent" : "bg-border-strong";
}

/** What a custom footer ({@link Carousel} `renderFooter`) draws from: the slide in view and the two moves. */
export interface CarouselFooterState {
    selected: number;
    count: number;
    previous: () => void;
    next: () => void;
}

/** Copy the carousel needs that is specific to its caller (slide names differ per use). */
export interface CarouselLabels {
    /**
     * One "Slide {index} of {count}" name per slide, in slide order. A list rather than a formatter so
     * a server component can pass it across the client boundary.
     */
    slide: readonly string[];
    pause: string;
    play: string;
}

/**
 * A paged carousel (embla underneath): one slide per view by default, RTL-aware, swipeable (never
 * from the screen's edge strips, so the platform's back swipe always wins there), with dots (a Base
 * UI toggle group: one pressed dot, arrow keys move between them), desktop arrows, and
 * an optional autoplay that holds on hover/focus, stops for good once the
 * shopper swipes, never runs under `prefers-reduced-motion`, and has a visible pause/play
 * control (a Base UI toggle, pressed while paused — WCAG 2.2.2). Embla drives the slide track itself
 * (Base UI has no carousel); the arrows are plain buttons because they are one-shot actions. Slides are server-rendered children — the first one is visible in the server
 * HTML with no layout shift; the parent sets the height (e.g. an aspect ratio on `slideClassName`).
 *
 * ```tsx
 * <Carousel label={t("hero")} labels={labels} autoplay={5000} slideClassName="aspect-[2/1]">
 *     {slides}
 * </Carousel>
 * ```
 */
export function Carousel({
    label,
    labels,
    children,
    autoplay,
    loop = true,
    className,
    slideClassName,
    controls = "overlay",
    arrowClassName,
    controlsClassName,
    renderFooter,
}: {
    label: string;
    labels: CarouselLabels;
    children: ReactNode;
    /** Autoplay delay in ms; omit for a manual carousel. */
    autoplay?: number;
    loop?: boolean;
    className?: string;
    /** Classes for every slide (width defaults to one full view: `basis-full`). */
    slideClassName?: string;
    /** `overlay`: dots over the slide's bottom edge; `below`: dots under the carousel. */
    controls?: "overlay" | "below";
    /** Extra classes for the previous / next arrows, as `{ start, end }` (e.g. inset them on a full-width carousel). */
    arrowClassName?: { start: string; end: string };
    /** Extra classes for the dots + pause row. */
    controlsClassName?: string;
    /**
     * Replaces the arrows and dots with the caller's own row under the slides (a caption with a
     * «۲ / ۵» counter and round buttons). Client callers only: a function cannot cross from the server.
     */
    renderFooter?: (state: CarouselFooterState) => ReactNode;
}) {
    const t = useTranslations("bazaar.common");
    const rtl = directionFor(useLocale() as Locale) === "rtl";
    const slides = Children.toArray(children);
    const count = slides.length;

    /** Created once per mount: embla re-initialises whenever the plugin array's identity changes. */
    const [plugins] = useState(() =>
        autoplay && count > 1
            ? [
                  Autoplay({
                      delay: autoplay,
                      stopOnInteraction: true,
                      stopOnMouseEnter: false,
                      stopOnFocusIn: false,
                      playOnInit: false,
                  }),
              ]
            : [],
    );
    const [viewportRef, api] = useEmblaCarousel(
        { loop: loop && count > 1, direction: rtl ? "rtl" : "ltr", align: "start", watchDrag: EDGE_SAFE_DRAG },
        plugins,
    );
    const subscribe = (onChange: () => void) => {
        if (!api) return () => undefined;
        const events = ["select", "reInit", "autoplay:play", "autoplay:stop"] as const;
        for (const event of events) api.on(event, onChange);
        return () => {
            for (const event of events) api.off(event, onChange);
        };
    };
    const selected = useSyncExternalStore(
        subscribe,
        () => api?.selectedScrollSnap() ?? 0,
        () => 0,
    );
    const playing = useSyncExternalStore(
        subscribe,
        () => api?.plugins().autoplay?.isPlaying() ?? false,
        () => false,
    );

    useEffect(() => {
        if (!api) return;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        /** In the Composer's canvas frame (`?_cmp=frame`) the slides hold still while the merchant edits them. */
        const editing = new URLSearchParams(window.location.search).get("_cmp") === "frame";
        if (!reduced && !editing) api.plugins().autoplay?.play();
    }, [api]);

    useEffect(() => (api ? directDrag(api) : undefined), [api]);

    /** The neighbours' pictures, once the page itself has loaded, so a slide never comes in empty. */
    useEffect(() => {
        if (!api) return;
        const warm = () => warmNeighbours(api);
        const start = () => {
            warm();
            api.on("select", warm);
        };
        if (document.readyState === "complete") start();
        else window.addEventListener("load", start, { once: true });
        return () => {
            window.removeEventListener("load", start);
            api.off("select", warm);
        };
    }, [api]);

    /** The Composer's slides editor asks the canvas to show the slide being edited (`cmp:slide` with its index). */
    useEffect(() => {
        const root = api?.rootNode();
        if (!api || !root) return;
        const onSlide = (event: Event) => {
            const index = (event as CustomEvent<{ index: number }>).detail?.index;
            if (typeof index === "number") api.scrollTo(index, true);
        };
        root.addEventListener("cmp:slide", onSlide);
        return () => root.removeEventListener("cmp:slide", onSlide);
    }, [api]);

    /**
     * Hovering or focusing a slide holds autoplay (`held`) and leaving resumes it — unless the shopper
     * paused it with the control, which wins until they press play. A swipe stops it for good.
     */
    const [held, setHeld] = useState(false);
    const [userPaused, setUserPaused] = useState(false);
    const hold = () => {
        const plugin = api?.plugins().autoplay;
        if (!plugin?.isPlaying()) return;
        plugin.stop();
        setHeld(true);
    };
    const release = () => {
        if (!held) return;
        setHeld(false);
        if (!userPaused) api?.plugins().autoplay?.play();
    };
    /** A drag that leaves the banner must not start autoplay under the shopper's hand. */
    useEffect(() => {
        if (!api) return;
        const drop = () => setHeld(false);
        api.on("pointerDown", drop);
        return () => {
            api.off("pointerDown", drop);
        };
    }, [api]);
    const running = playing || held;
    const togglePlay = () => {
        const plugin = api?.plugins().autoplay;
        if (!plugin) return;
        setHeld(false);
        if (running) {
            plugin.stop();
            setUserPaused(true);
        } else {
            plugin.play();
            setUserPaused(false);
        }
    };

    if (count === 0) return null;
    const arrow = cn(
        iconButtonClasses({ variant: "surface", size: "md" }),
        "absolute top-1/2 z-10 hidden -translate-y-1/2 shadow-float transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover/carousel:opacity-100 focus-visible:opacity-100 lg:inline-grid",
    );
    return (
        <section aria-roledescription="carousel" aria-label={label} className={cn("group/carousel relative", className)}>
            <div
                ref={viewportRef}
                data-carousel=""
                className="overflow-hidden"
                onMouseEnter={hold}
                onMouseLeave={release}
                onFocus={hold}
                onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) release();
                }}
            >
                <div className="flex touch-pan-y">
                    {slides.map((slide, index) => (
                        <div
                            key={index}
                            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the APG carousel pattern names each slide a group with aria-roledescription="slide"; no native element carries that role
                            role="group"
                            aria-roledescription="slide"
                            aria-label={labels.slide[index]}
                            aria-hidden={api ? index !== selected : index !== 0}
                            inert={api ? index !== selected : index !== 0}
                            className={cn("min-w-0 shrink-0 grow-0 basis-full", slideClassName)}
                        >
                            {slide}
                        </div>
                    ))}
                </div>
            </div>
            {renderFooter
                ? renderFooter({
                      selected,
                      count,
                      previous: () => api?.scrollPrev(),
                      next: () => api?.scrollNext(),
                  })
                : null}
            {count > 1 && !renderFooter ? (
                <>
                    <button
                        type="button"
                        onClick={() => api?.scrollPrev()}
                        aria-label={t("previous")}
                        className={cn(arrow, "start-4", arrowClassName?.start)}
                    >
                        <ChevronBack className="size-5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => api?.scrollNext()}
                        aria-label={t("next")}
                        className={cn(arrow, "end-4", arrowClassName?.end)}
                    >
                        <ChevronForward className="size-5" />
                    </button>
                    <div
                        className={cn(
                            "flex items-center justify-center gap-1",
                            controls === "overlay"
                                ? "absolute end-2 bottom-2 lg:end-1/2 lg:bottom-4 lg:translate-x-1/2 rtl:lg:-translate-x-1/2"
                                : "mt-2",
                            controlsClassName,
                        )}
                    >
                        {autoplay ? (
                            <Toggle
                                pressed={!running}
                                onPressedChange={togglePlay}
                                aria-label={labels.pause}
                                title={running ? labels.pause : labels.play}
                                className={cn(
                                    "pressable -m-2.5 grid size-11 place-items-center rounded-full bg-clip-content p-2.5",
                                    controls === "overlay" ? "bg-scrim text-surface" : "text-muted-foreground hover:bg-muted",
                                    FOCUS_RING,
                                )}
                            >
                                {running ? (
                                    <Pause aria-hidden="true" className="size-3" />
                                ) : (
                                    <Play aria-hidden="true" className="size-3" />
                                )}
                            </Toggle>
                        ) : null}
                        <ToggleGroup
                            value={[String(selected)]}
                            onValueChange={(value) => {
                                const next = value[0];
                                if (next !== undefined) api?.scrollTo(Number(next));
                            }}
                            aria-label={label}
                            className={cn("flex items-center rounded-pill px-1 py-1.5", controls === "overlay" && "bg-scrim")}
                        >
                            {slides.map((_, index) => (
                                <Toggle
                                    key={index}
                                    value={String(index)}
                                    aria-label={labels.slide[index]}
                                    className={cn(
                                        "pressable -my-4.5 grid h-11 min-w-6 place-items-center rounded-pill",
                                        FOCUS_RING,
                                    )}
                                >
                                    <span
                                        aria-hidden="true"
                                        className={cn(
                                            "block h-1.5 rounded-pill transition-all",
                                            index === selected ? "w-4" : "w-1.5",
                                            dotTone(controls, index === selected),
                                        )}
                                    />
                                </Toggle>
                            ))}
                        </ToggleGroup>
                    </div>
                </>
            ) : null}
        </section>
    );
}
