"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";

import { parseScrollMemory, rememberScroll, restoreStep, SCROLL_MEMORY_LIMIT, scrollKey } from "./scroll-memory";
import { keyboardInset } from "./touch";

/** sessionStorage key of the remembered scroll positions. */
const STORE = "bazaar:scroll";
/** How long a back/forward restore keeps waiting for the page to grow tall enough. */
const RESTORE_WINDOW_MS = 2500;

/**
 * iOS Safari only paints `:active` on elements when the page listens for `touchstart`; an empty
 * passive listener is the documented switch, and costs nothing (it never blocks scrolling).
 */
function useActiveStatesOnIos(): void {
    useEffect(() => {
        const noop = () => undefined;
        document.addEventListener("touchstart", noop, { passive: true });
        return () => document.removeEventListener("touchstart", noop);
    }, []);
}

/**
 * Publishes `--keyboard-inset` on the root: how far the on-screen keyboard covers the layout
 * viewport (`visualViewport`), so fixed full-screen layers can end above it. A focused field that
 * the keyboard would cover scrolls into view. Bottom sheets get the same from Base UI's
 * `Drawer.VirtualKeyboardProvider` (see `ui/sheet.tsx`).
 */
function useKeyboardInset(): void {
    useEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) return;
        const root = document.documentElement.style;
        let frame = 0;
        const update = () => {
            frame = 0;
            const inset = keyboardInset(window.innerHeight, viewport.height, viewport.offsetTop);
            if (inset > 0) root.setProperty("--keyboard-inset", `${inset}px`);
            else root.removeProperty("--keyboard-inset");
            const field = document.activeElement;
            if (inset > 0 && field instanceof HTMLElement && field.matches("input, textarea, select, [contenteditable]")) {
                const rect = field.getBoundingClientRect();
                if (rect.bottom > viewport.height + viewport.offsetTop - 8 || rect.top < viewport.offsetTop) {
                    field.scrollIntoView({ block: "center", behavior: "smooth" });
                }
            }
        };
        const schedule = () => {
            if (frame === 0) frame = requestAnimationFrame(update);
        };
        viewport.addEventListener("resize", schedule);
        viewport.addEventListener("scroll", schedule);
        return () => {
            cancelAnimationFrame(frame);
            viewport.removeEventListener("resize", schedule);
            viewport.removeEventListener("scroll", schedule);
            root.removeProperty("--keyboard-inset");
        };
    }, []);
}

/**
 * Back/forward lands where the shopper left the page, in every engine. The App Router re-renders the
 * previous page from its cache a moment AFTER `popstate`; whether the browser's own restoration
 * waits for that render or runs against the page being left (too short, so it clamps the offset)
 * is engine timing, not a contract (Chromium happens to wait; nothing promises Safari does). So the
 * restoration is ours and deterministic: the
 * position is remembered per URL as the shopper scrolls (frozen at the moment a link is followed,
 * so the next page's loading state can't overwrite it), the browser's restoration is switched to
 * `manual`, and on `popstate` the remembered offset is re-applied once the new page has rendered
 * and grown tall enough (an infinite list re-renders every loaded page from the query cache). Any
 * touch, wheel or key press cancels a pending restore. A reload restores from sessionStorage.
 * bfcache restores need nothing: the whole page comes back as it was.
 *
 * A page opened from a link starts at the top. The router does that too, but it can miss it when the
 * browser is busy, so the first commit of the new path makes sure before it paints (a link that asks
 * to keep the offset carries `data-keep-scroll`).
 */
function useScrollRestoration(): void {
    const pathname = usePathname();
    /** A link of this shop was followed and its page is not on screen yet. */
    const opening = useRef(false);
    const shownPath = useRef(pathname);
    useLayoutEffect(() => {
        if (shownPath.current === pathname) return;
        shownPath.current = pathname;
        const opened = opening.current;
        opening.current = false;
        if (opened && location.hash === "" && window.scrollY > 0) window.scrollTo({ top: 0, behavior: "instant" });
    }, [pathname]);

    useEffect(() => {
        const history = window.history;
        const previous = history.scrollRestoration;
        history.scrollRestoration = "manual";

        let memory = new Map(parseScrollMemory(safeRead()));
        let frozenKey: string | null = null;
        let restoring = false;
        let cancelRestore: (() => void) | null = null;
        let saveFrame = 0;

        const persist = () => {
            try {
                sessionStorage.setItem(STORE, JSON.stringify([...memory]));
            } catch {
                /** Storage can be unavailable (private mode, quota); the in-memory map still works in this tab. */
            }
        };
        /** The element each URL's page starts with, and the URL last seen on screen. */
        const pages = new Map<string, WeakRef<Element>>();
        let lastKey: string | null = null;
        /**
         * Next keeps the last pages in the document, hidden (`<Activity>`): going back to one adds no
         * node, it only shows it again, sometimes before `popstate` even fires. A step within one page
         * (another filter) keeps its element, so there only new nodes tell.
         */
        const keptPageShown = (key: string) => {
            const page = pages.get(key)?.deref();
            const left = lastKey === null ? undefined : pages.get(lastKey)?.deref();
            return page !== undefined && page !== left && page === shownPage();
        };
        const save = (key: string, y: number) => {
            const page = shownPage();
            if (page) pages.set(key, new WeakRef(page));
            if (pages.size > SCROLL_MEMORY_LIMIT) pages.delete(pages.keys().next().value!);
            lastKey = key;
            memory = new Map(rememberScroll([...memory], key, y));
        };

        const onScroll = () => {
            if (saveFrame !== 0) return;
            saveFrame = requestAnimationFrame(() => {
                saveFrame = 0;
                const key = scrollKey(location);
                if (restoring) return;
                if (frozenKey !== null) {
                    if (frozenKey === key) return;
                    frozenKey = null;
                }
                save(key, window.scrollY);
            });
        };

        const onClick = (event: MouseEvent) => {
            const link = (event.target as Element | null)?.closest?.("a[href]");
            if (!link || event.defaultPrevented) return;
            if (link instanceof HTMLAnchorElement && isInPageAnchor(link, location)) return;
            /** A restore still waiting for the page being left would scroll the page being opened. */
            cancelRestore?.();
            const key = scrollKey(location);
            save(key, window.scrollY);
            frozenKey = key;
            opening.current =
                link instanceof HTMLAnchorElement && !link.hasAttribute("data-keep-scroll") && plainClick(event, link);
        };

        /**
         * In-page anchors, after every other handler (bubble phase, so a component that scrolls on
         * its own and calls `preventDefault`, like the product page's section tabs, keeps it).
         */
        const onAnchorClick = (event: MouseEvent) => {
            const link = (event.target as Element | null)?.closest?.("a[href]");
            if (!link || event.defaultPrevented) return;
            if (link instanceof HTMLAnchorElement && isInPageAnchor(link, location) && plainClick(event, link)) {
                const target = document.getElementById(decodeURIComponent(link.hash.slice(1)));
                if (!target) return;
                /**
                 * The browser's own fragment entry carries no router state, so Next ignores it on a
                 * later back/forward and leaves another page on screen. Push it through the router's
                 * history instead (Next keeps its state on `pushState`) and scroll ourselves.
                 */
                event.preventDefault();
                save(scrollKey(location), window.scrollY);
                history.pushState(null, "", link.hash);
                target.scrollIntoView({ block: "start" });
            }
        };

        const restore = (target: number, waitForRender: boolean) => {
            cancelRestore?.();
            restoring = true;
            const main = document.getElementById("main") ?? document.body;
            const restoredKey = scrollKey(location);
            let rendered = !waitForRender;
            const observer = new MutationObserver(() => {
                rendered = true;
            });
            observer.observe(main, { childList: true, subtree: true });
            /** A step between two hashes of one page renders nothing; the browser says so with `hashchange`. */
            const onHash = (event: HashChangeEvent) => {
                if (samePageAndQuery(event.oldURL, event.newURL)) rendered = true;
            };
            window.addEventListener("hashchange", onHash);
            const started = performance.now();
            let frame = 0;
            const stop = () => {
                cancelAnimationFrame(frame);
                observer.disconnect();
                window.removeEventListener("hashchange", onHash);
                window.removeEventListener("touchstart", stop);
                window.removeEventListener("wheel", stop);
                window.removeEventListener("keydown", stop);
                restoring = false;
                cancelRestore = null;
            };
            const tick = () => {
                if (performance.now() - started > RESTORE_WINDOW_MS || scrollKey(location) !== restoredKey) {
                    stop();
                    return;
                }
                rendered ||= keptPageShown(scrollKey(location));
                if (rendered) {
                    const max = document.documentElement.scrollHeight - window.innerHeight;
                    const step = restoreStep(target, window.scrollY, max);
                    if (step === "done") {
                        stop();
                        return;
                    }
                    if (step === "scroll") window.scrollTo({ top: target, behavior: "instant" });
                }
                frame = requestAnimationFrame(tick);
            };
            window.addEventListener("touchstart", stop, { passive: true });
            window.addEventListener("wheel", stop, { passive: true });
            window.addEventListener("keydown", stop);
            cancelRestore = stop;
            frame = requestAnimationFrame(tick);
        };

        const onPopState = () => {
            frozenKey = null;
            opening.current = false;
            /** A page never scrolled has no entry: it was at the top. */
            restore(memory.get(scrollKey(location)) ?? 0, true);
        };

        const onPageHide = () => persist();

        const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
        if (entry && (entry.type === "reload" || entry.type === "back_forward")) {
            const target = memory.get(scrollKey(location));
            if (target !== undefined && target > 0) restore(target, false);
        }

        if (!restoring) save(scrollKey(location), window.scrollY);
        window.addEventListener("scroll", onScroll, { passive: true });
        document.addEventListener("click", onClick, true);
        document.addEventListener("click", onAnchorClick);
        window.addEventListener("popstate", onPopState);
        window.addEventListener("pagehide", onPageHide);
        return () => {
            cancelRestore?.();
            cancelAnimationFrame(saveFrame);
            window.removeEventListener("scroll", onScroll);
            document.removeEventListener("click", onClick, true);
            document.removeEventListener("click", onAnchorClick);
            window.removeEventListener("popstate", onPopState);
            window.removeEventListener("pagehide", onPageHide);
            persist();
            history.scrollRestoration = previous;
        };
    }, []);
}

/** The first child of `<main>` that belongs to the page on screen (a kept page's are `display: none`). */
function shownPage(): Element | null {
    const main = document.getElementById("main");
    return [...(main?.children ?? [])].find((child) => (child as HTMLElement).style.display !== "none") ?? null;
}

function safeRead(): string | null {
    try {
        return sessionStorage.getItem(STORE);
    } catch {
        return null;
    }
}

/**
 * The bazaar's app-like touch plumbing, mounted once by `BazaarProviders`: `:active` press states
 * on iOS, the on-screen keyboard inset, and back/forward scroll restoration.
 */
export function useNativeFeel(): void {
    useActiveStatesOnIos();
    useKeyboardInset();
    useScrollRestoration();
}

/** A primary click with no modifier on a link that opens in this tab. */
function plainClick(event: MouseEvent, link: HTMLAnchorElement): boolean {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
    return (link.target === "" || link.target === "_self") && !link.hasAttribute("download");
}

/**
 * Whether a link only moves within the current page (same origin, path and query, with a fragment):
 * the scroll restoration follows it itself (see `useScrollRestoration`).
 */
export function isInPageAnchor(
    link: Pick<HTMLAnchorElement, "origin" | "pathname" | "search" | "hash">,
    here: Pick<Location, "origin" | "pathname" | "search">,
): boolean {
    return link.hash.length > 1 && link.origin === here.origin && link.pathname === here.pathname && link.search === here.search;
}

/** Whether two absolute URLs differ only in their hash. */
function samePageAndQuery(a: string, b: string): boolean {
    const x = new URL(a);
    const y = new URL(b);
    return x.origin === y.origin && x.pathname === y.pathname && x.search === y.search;
}
