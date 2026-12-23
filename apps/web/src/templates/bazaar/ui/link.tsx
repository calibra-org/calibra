"use client";

import { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
    type ComponentProps,
    type FocusEvent,
    type PointerEvent,
    type ReactElement,
    type Ref,
    type TouchEvent,
    useCallback,
    useEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";

import { createPrefetchGate, isConstrained, mayPrefetch, type NetworkHints } from "#/lib/client/prefetch-gate";
import { STALE_STATIC_MS, freshnessKey, markFresh, onRouterInvalidated } from "#/lib/client/router-freshness";
import { Link } from "#/lib/i18n/navigation";

/**
 * - `intent` (default): a full prefetch once the shopper shows intent: a mouse resting on the link
 *   for 80 ms, a finger resting on it for 250 ms, or keyboard focus.
 * - `eager`: a full prefetch when the browser is idle after load, after each navigation and after a
 *   router refresh, while the link is visible. For the few routes every session uses (bottom nav,
 *   header logo, the header deals link).
 * - `viewport`: Next's own prefetch as the link scrolls into view, upgraded to a full one on
 *   intent. Only for short link sets (≤ 8: chips, breadcrumbs).
 * - `none`: never. Forced for cart, checkout, account, login, the editor, `?_cmp` links, external
 *   links and links with a `target`, whatever the prop says.
 */
export type PrefetchPolicy = "intent" | "eager" | "viewport" | "none";

export type ShopLinkProps = Omit<ComponentProps<typeof Link>, "prefetch"> & {
    /** Default `intent`. */
    prefetch?: PrefetchPolicy;
};

/** How long a mouse must rest on a link before it counts as intent (a passing sweep does not). */
const HOVER_DWELL_MS = 80;
/**
 * How long a finger must rest on a link, without moving or lifting, before it counts as intent. A
 * tap lifts sooner and navigates by itself: Next 16.4 does not hand an in-flight full prefetch to
 * the navigation that follows it, so arming on `touchstart` rendered every tapped page twice
 * (measured). A scroll that starts on a card moves first and arms nothing.
 */
const TOUCH_DWELL_MS = 250;

/** One gate per page session: every link shares the concurrency cap and the per-href dedupe. */
const gate = createPrefetchGate();
/** A router refresh dropped every prefetched page: any URL may arm again. */
if (typeof window !== "undefined") onRouterInvalidated(() => gate.reset());

type PrefetchOptions = NonNullable<Parameters<ReturnType<typeof useRouter>["prefetch"]>[1]>;
/** `PrefetchKind.FULL`: the page's data too, kept for `staleTimes.static`, so the click renders without a skeleton. */
const FULL_PREFETCH = { kind: "full" } as unknown as PrefetchOptions;

/** Where prefetching stands for this browser; `pending` until mounted (the server knows none of it). */
type Mode = "pending" | "normal" | "constrained" | "off";

function readMode(): Mode {
    /** The Composer's canvas frame renders drafts: nothing in it may warm the shopper cache. */
    if (window.location.search.includes("_cmp")) return "off";
    const nav = navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
        deviceMemory?: number;
    };
    const hints: NetworkHints = {
        saveData: nav.connection?.saveData,
        effectiveType: nav.connection?.effectiveType,
        deviceMemory: nav.deviceMemory,
    };
    return isConstrained(hints) ? "constrained" : "normal";
}

/** Re-read the mode when the connection changes (Save-Data toggled, a train into a tunnel). */
function subscribeMode(onChange: () => void): () => void {
    const connection = (navigator as Navigator & { connection?: EventTarget }).connection;
    connection?.addEventListener("change", onChange);
    return () => connection?.removeEventListener("change", onChange);
}

const pendingMode = (): Mode => "pending";

/** Run `run` once the browser is idle after the page has loaded. */
function afterLoadIdle(run: () => void): () => void {
    let cancelled = false;
    let idleHandle: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
        if (cancelled) return;
        if (typeof window.requestIdleCallback === "function") {
            idleHandle = window.requestIdleCallback(() => !cancelled && run(), { timeout: 4000 });
        } else {
            timer = setTimeout(() => !cancelled && run(), 1500);
        }
    };
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
    return () => {
        cancelled = true;
        window.removeEventListener("load", schedule);
        if (idleHandle !== undefined) window.cancelIdleCallback(idleHandle);
        if (timer !== undefined) clearTimeout(timer);
    };
}

/** Whether the element is rendered (not `display: none` itself or through an ancestor). */
function isShown(element: HTMLElement): boolean {
    if (typeof element.checkVisibility === "function") return element.checkVisibility();
    return element.getClientRects().length > 0;
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
    if (typeof ref === "function") ref(value);
    else if (ref) ref.current = value;
}

/**
 * The bazaar's only internal link: the locale-aware `Link` with the storefront's prefetch policy
 * ({@link PrefetchPolicy}). Next's default prefetches every link in view, which on a grid of product
 * cards means a server render per card; here a route is fetched in full only when the shopper is
 * about to open it, through one shared gate (at most two at a time, newest intent first, each URL
 * once per five minutes). Save-Data, a slow connection or a low-memory phone turn eager and viewport
 * prefetching off and keep only touch and keyboard intent. Every handler and prop a caller passes still
 * reaches the anchor (Base UI's `render` and the nav's tap handling compose through it).
 */
export function ShopLink({
    prefetch = "intent",
    href,
    target,
    ref,
    onPointerEnter,
    onPointerLeave,
    onTouchStart,
    onFocus,
    children,
    ...rest
}: ShopLinkProps): ReactElement {
    const router = useRouter();
    const anchor = useRef<HTMLAnchorElement | null>(null);
    const dwell = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const mode = useSyncExternalStore(subscribeMode, readMode, pendingMode);
    /** Eager links live in the persistent shell: re-offer them after every navigation (the gate dedupes). */
    const pathname = usePathname();
    const allowed = target === undefined && mayPrefetch(href);
    const policy: PrefetchPolicy = allowed && mode !== "off" ? prefetch : "none";

    /** The URL as the browser will request it (locale prefix and encoding applied by `Link`). */
    const resolvedKey = useCallback((): string | null => {
        const element = anchor.current;
        if (!element || !element.href) return null;
        const url = new URL(element.href);
        return url.origin === window.location.origin ? freshnessKey(element.href) : null;
    }, []);

    const arm = useCallback(() => {
        const key = resolvedKey();
        if (key === null) return;
        markFresh(key, STALE_STATIC_MS);
        router.prefetch(key, FULL_PREFETCH);
    }, [resolvedKey, router]);

    const request = useCallback(
        (lane: "intent" | "idle") => {
            const key = resolvedKey();
            /** The page on screen is already in the router: nothing to warm (and no dedupe to burn). */
            if (key === null || key === freshnessKey(window.location.href)) return;
            gate.request(key, arm, lane);
        },
        [arm, resolvedKey],
    );

    const cancelDwell = useCallback(() => {
        if (dwell.current !== undefined) clearTimeout(dwell.current);
        dwell.current = undefined;
    }, []);

    /** Bumped when a router refresh dropped the cache, so eager links warm their routes again. */
    const [generation, setGeneration] = useState(0);
    useEffect(() => {
        if (policy !== "eager") return;
        return onRouterInvalidated(() => setGeneration((n) => n + 1));
    }, [policy]);

    useEffect(() => {
        if (policy !== "eager" || mode !== "normal") return;
        return afterLoadIdle(() => {
            const element = anchor.current;
            /** A hidden copy (the phone bottom nav on a desktop) has nothing to warm. */
            if (element && isShown(element)) request("idle");
        });
    }, [policy, mode, request, pathname, generation]);

    useEffect(
        () => () => {
            cancelDwell();
            const key = resolvedKey();
            if (key !== null) gate.cancel(key, arm);
        },
        [arm, cancelDwell, resolvedKey],
    );

    /** Stable, so `Link` never re-registers the anchor on a re-render. */
    const setAnchor = useCallback(
        (element: HTMLAnchorElement | null) => {
            anchor.current = element;
            assignRef(ref, element);
        },
        [ref],
    );

    const active = policy !== "none" && mode !== "pending";
    const onHover = mode === "normal";

    return (
        <Link
            {...rest}
            href={href}
            target={target}
            ref={setAnchor}
            prefetch={policy === "viewport" && mode === "normal" ? null : false}
            onPointerEnter={(event: PointerEvent<HTMLAnchorElement>) => {
                onPointerEnter?.(event);
                if (active && onHover && event.pointerType === "mouse") {
                    cancelDwell();
                    dwell.current = setTimeout(() => request("intent"), HOVER_DWELL_MS);
                }
            }}
            onPointerLeave={(event: PointerEvent<HTMLAnchorElement>) => {
                onPointerLeave?.(event);
                cancelDwell();
            }}
            onTouchStart={(event: TouchEvent<HTMLAnchorElement>) => {
                onTouchStart?.(event);
                if (!active) return;
                cancelDwell();
                dwell.current = setTimeout(() => request("intent"), TOUCH_DWELL_MS);
            }}
            onTouchMove={(event: TouchEvent<HTMLAnchorElement>) => {
                rest.onTouchMove?.(event);
                cancelDwell();
            }}
            onTouchEnd={(event: TouchEvent<HTMLAnchorElement>) => {
                rest.onTouchEnd?.(event);
                cancelDwell();
            }}
            onTouchCancel={(event: TouchEvent<HTMLAnchorElement>) => {
                rest.onTouchCancel?.(event);
                cancelDwell();
            }}
            onFocus={(event: FocusEvent<HTMLAnchorElement>) => {
                onFocus?.(event);
                /** Keyboard focus only: a click or tap focuses the link a moment before it navigates anyway. */
                if (active && event.currentTarget.matches(":focus-visible")) request("intent");
            }}
        >
            {children}
            <PendingMark />
        </Link>
    );
}

/**
 * Marks `<html data-navigating>` while the tapped link's page is on its way: the current page stays
 * in place until the next one is ready, so a thin line at the top of the screen (`styles.css`) says
 * the tap was heard. The line waits a moment before it shows, so a fast navigation never flashes it.
 * Renders nothing: an extra element would become the link's last child.
 */
function PendingMark(): null {
    const { pending } = useLinkStatus();
    useEffect(() => {
        if (!pending) return;
        const root = document.documentElement;
        root.toggleAttribute("data-navigating", true);
        return () => {
            root.toggleAttribute("data-navigating", false);
        };
    }, [pending]);
    return null;
}

/** Whether this visit has already loaded the product page's code. */
let productWarm = false;

/**
 * Fetches one product of the page once the browser is idle, once per visit. The first product a
 * shopper taps would otherwise wait for its data and then again for the product page's code, which
 * comes with any product. Save-Data, slow lines and low-memory phones skip it.
 */
export function WarmProductRoute(): null {
    const router = useRouter();
    const pathname = usePathname();
    useEffect(() => {
        if (productWarm || readMode() !== "normal") return;
        return afterLoadIdle(() => {
            const link = [...document.querySelectorAll<HTMLAnchorElement>('main a[href*="/product/"]')].find(isShown);
            if (!link || productWarm) return;
            productWarm = true;
            const key = freshnessKey(link.href);
            gate.request(
                key,
                () => {
                    markFresh(key, STALE_STATIC_MS);
                    router.prefetch(key, FULL_PREFETCH);
                },
                /** Not the idle lane: behind the nav's links it would start after the first tap. */
                "intent",
            );
        });
    }, [pathname, router]);
    return null;
}
