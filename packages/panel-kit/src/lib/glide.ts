/** Shortest and longest glide: a nudge still reads as motion, and a long thread never makes anyone wait. */
const MIN_MS = 320;
const MAX_MS = 650;

/** The most one frame may advance the glide: a page still rendering drops frames, and must not leap to catch up. */
const MAX_FRAME_MS = 24;

/** What a person does to take the scroll back. */
const INTERRUPTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** A quick, soft start and a long gentle landing. */
export function glideEase(t: number): number {
    return 1 - (1 - t ** 1.6) ** 3;
}

export function glideDuration(distance: number): number {
    return Math.min(MAX_MS, MIN_MS + Math.abs(distance) * 0.2);
}

export type GlideBlock = "start" | "center" | "nearest";

function scrollerOf(element: Element): Element {
    for (let node = element.parentElement; node !== null; node = node.parentElement) {
        const { overflowY } = getComputedStyle(node);
        if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return node;
    }
    return document.scrollingElement ?? document.documentElement;
}

/** The scroll position that shows `element`, honouring its `scroll-margin` like `scrollIntoView` does. */
function targetTop(scroller: Element, element: Element, block: GlideBlock): number {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const origin = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
    const start = scroller.scrollTop + box.top - origin - (Number.parseFloat(style.scrollMarginTop) || 0);
    const end = scroller.scrollTop + box.bottom - origin + (Number.parseFloat(style.scrollMarginBottom) || 0);
    let top = start;
    if (block === "center") top = (start + end - scroller.clientHeight) / 2;
    if (block === "nearest") {
        if (start >= scroller.scrollTop) top = Math.max(scroller.scrollTop, end - scroller.clientHeight);
    }
    return Math.max(0, Math.min(top, scroller.scrollHeight - scroller.clientHeight));
}

/**
 * `scrollIntoView` as one fast eased glide, for a page that moves its reader somewhere by itself. The
 * browser's own `behavior: "smooth"` picks its own speed and lands short when the page grows on the way,
 * so this aims again on every frame. It stops the moment the person scrolls, presses or types, and is
 * instant under reduced motion or in a hidden tab (which gets no frames).
 */
export function glideIntoView(element: Element, { block = "start" }: { block?: GlideBlock } = {}): void {
    const scroller = scrollerOf(element);
    const from = scroller.scrollTop;
    const goal = () => targetTop(scroller, element, block);
    const jump = (top: number) => scroller.scrollTo({ top, behavior: "instant" });
    const distance = goal() - from;
    if (Math.abs(distance) < 1) return;
    if (document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        jump(goal());
        return;
    }

    const duration = glideDuration(distance);
    const interrupt = new AbortController();
    for (const type of INTERRUPTS) {
        window.addEventListener(type, () => interrupt.abort(), { passive: true, capture: true, signal: interrupt.signal });
    }
    let last: number | null = null;
    let elapsed = 0;
    const step = (now: number) => {
        if (interrupt.signal.aborted || !element.isConnected) return interrupt.abort();
        elapsed += Math.min(MAX_FRAME_MS, now - (last ?? now));
        last = now;
        const progress = Math.min(1, elapsed / duration);
        jump(from + (goal() - from) * glideEase(progress));
        if (progress < 1) requestAnimationFrame(step);
        else interrupt.abort();
    };
    requestAnimationFrame(step);
}
