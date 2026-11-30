"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { EDITOR_SENTINEL, envelope, type FrameMessage, parseShellMessage, type SectionRect } from "../protocol";

export { EDITOR_SENTINEL };

/**
 * The small agent that runs INSIDE the canvas frame (the real shop page rendered from the draft,
 * `?_cmp=frame`). It reports where every section is (`data-cmp-id` wrappers), turns hovers and clicks
 * into hover / select messages (links never navigate while editing), and applies the shell's
 * instant feedback: highlight outlines, optimistic order (CSS `order`), dimming, theme swap, scroll,
 * and a server refresh after each save. All chrome the agent draws is two absolutely positioned
 * outlines; the page's own layout is never touched.
 */

const ATTR = "data-cmp-id";

function post(message: FrameMessage) {
    if (window.parent === window) return;
    window.parent.postMessage(envelope(message), window.location.origin);
}

/** A section wrapper is `display: contents`; its box is the union of its children's boxes. */
function boxOf(element: Element): { top: number; left: number; width: number; height: number } | null {
    const children = [...element.children].filter((child) => child instanceof HTMLElement && child.getClientRects().length > 0);
    if (children.length === 0) return null;
    let top = Infinity;
    let left = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const child of children) {
        const rect = child.getBoundingClientRect();
        top = Math.min(top, rect.top);
        left = Math.min(left, rect.left);
        right = Math.max(right, rect.right);
        bottom = Math.max(bottom, rect.bottom);
    }
    return { top: top + window.scrollY, left: left + window.scrollX, width: right - left, height: bottom - top };
}

function sections(): SectionRect[] {
    return [...document.querySelectorAll(`[${ATTR}]`)].flatMap((element) => {
        const box = boxOf(element);
        return box ? [{ id: element.getAttribute(ATTR)!, zone: element.getAttribute("data-cmp-zone") ?? "", ...box }] : [];
    });
}

function find(id: string): Element | null {
    return document.querySelector(`[${ATTR}="${CSS.escape(id)}"]`);
}

function outline(color: string, style: string): HTMLDivElement {
    const node = document.createElement("div");
    node.setAttribute("aria-hidden", "true");
    Object.assign(node.style, {
        position: "absolute",
        pointerEvents: "none",
        zIndex: "2147483646",
        border: `2px ${style} ${color}`,
        borderRadius: "8px",
        display: "none",
    });
    document.body.appendChild(node);
    return node;
}

function place(node: HTMLDivElement, id: string | null) {
    const element = id ? find(id) : null;
    const box = element ? boxOf(element) : null;
    if (!box) {
        node.style.display = "none";
        return;
    }
    Object.assign(node.style, {
        display: "block",
        top: `${box.top - 4}px`,
        left: `${box.left - 4}px`,
        width: `${box.width + 8}px`,
        height: `${box.height + 8}px`,
    });
}

export default function FrameAgent({ page, locale }: { page: string; locale: string }) {
    const router = useRouter();

    useEffect(() => {
        const hoverBox = outline("var(--color-accent)", "dashed");
        const selectBox = outline("var(--color-accent)", "solid");
        let hover: string | null = null;
        let selected: string | null = null;
        let frame = 0;
        let refreshing = false;

        const report = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                post({ kind: "rects", sections: sections() });
                place(hoverBox, hover);
                place(selectBox, selected);
            });
        };

        const sectionAt = (target: EventTarget | null) => (target instanceof Element ? target.closest(`[${ATTR}]`) : null);

        const onMove = (event: PointerEvent) => {
            const id = sectionAt(event.target)?.getAttribute(ATTR) ?? null;
            if (id !== hover) {
                hover = id;
                place(hoverBox, hover);
                post({ kind: "hover", id });
            }
        };
        const onClick = (event: MouseEvent) => {
            const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
            if (link) {
                event.preventDefault();
                post({ kind: "navigate-blocked", href: link.getAttribute("href") ?? "" });
            }
            const section = sectionAt(event.target);
            if (section) {
                event.preventDefault();
                post({ kind: "select", id: section.getAttribute(ATTR)! });
            }
        };
        const onMessage = (event: MessageEvent) => {
            if (event.origin !== window.location.origin || event.source !== window.parent) return;
            const message = parseShellMessage(event.data);
            if (!message) return;
            switch (message.kind) {
                case "highlight":
                    hover = message.hover;
                    selected = message.selected;
                    place(hoverBox, hover);
                    place(selectBox, selected);
                    break;
                case "order":
                    message.ids.forEach((id, index) => {
                        const element = find(id);
                        if (!element) return;
                        for (const child of element.children) (child as HTMLElement).style.order = String(index);
                    });
                    report();
                    break;
                case "hidden": {
                    const element = find(message.id);
                    if (element)
                        for (const child of element.children) (child as HTMLElement).style.opacity = message.hidden ? "0.35" : "";
                    break;
                }
                case "theme": {
                    const style = document.getElementById("shop-theme");
                    if (style) style.textContent = message.css;
                    break;
                }
                case "scroll-to": {
                    const first = find(message.id)?.firstElementChild;
                    first?.scrollIntoView({ block: "center", behavior: "smooth" });
                    break;
                }
                case "refresh":
                    refreshing = true;
                    router.refresh();
                    break;
                case "device":
                    break;
            }
        };

        /** After a server refresh the DOM order is the truth again: drop the optimistic `order`s. */
        const observer = new MutationObserver(() => {
            if (refreshing) {
                refreshing = false;
                for (const element of document.querySelectorAll(`[${ATTR}] > *`)) (element as HTMLElement).style.order = "";
            }
            report();
        });
        observer.observe(document.body, { childList: true, subtree: true });

        document.addEventListener("pointermove", onMove, { passive: true });
        document.addEventListener("click", onClick, true);
        window.addEventListener("message", onMessage);
        window.addEventListener("scroll", report, { passive: true });
        window.addEventListener("resize", report);
        post({ kind: "ready", page, locale, sections: sections() });

        return () => {
            observer.disconnect();
            cancelAnimationFrame(frame);
            document.removeEventListener("pointermove", onMove);
            document.removeEventListener("click", onClick, true);
            window.removeEventListener("message", onMessage);
            window.removeEventListener("scroll", report);
            window.removeEventListener("resize", report);
            hoverBox.remove();
            selectBox.remove();
        };
    }, [router, page, locale]);

    return <span hidden data-editor={EDITOR_SENTINEL} />;
}
