"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { EDITOR_SENTINEL, envelope, type FrameMessage, type LockedRect, parseShellMessage, type SectionRect } from "../protocol";

import { applyTextLimit } from "./text-limit";

export { EDITOR_SENTINEL };

/**
 * The small agent that runs INSIDE the canvas frame (the real shop page rendered from the draft,
 * `?_cmp=frame`). It reports where every section (and the locked header / footer) is, turns hovers
 * and clicks into hover / select messages (links never navigate while editing), edits marked text
 * in place, and applies the shell's instant feedback: optimistic order (CSS `order`), collapsed
 * hidden-on-this-device sections, theme swap, scroll, and a server refresh after each save. All
 * editor chrome (outlines, toolbar, insertion slots) is drawn by the shell over the frame, so the
 * page's own layout is never touched.
 */

const ATTR = "data-cmp-id";
const TEXT_ATTR = "data-cmp-text";
/** The bazaar's desktop step (`lg`): below it the template renders its phone layout. */
const DESKTOP_QUERY = "(min-width: 64rem)";

function post(message: FrameMessage) {
    if (window.parent === window) return;
    window.parent.postMessage(envelope(message), window.location.origin);
}

type Box = { top: number; left: number; width: number; height: number };

function unionOf(elements: Element[]): Box | null {
    const boxes = elements.filter((element) => element instanceof HTMLElement && element.getClientRects().length > 0);
    if (boxes.length === 0) return null;
    let top = Infinity;
    let left = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const element of boxes) {
        const rect = element.getBoundingClientRect();
        top = Math.min(top, rect.top);
        left = Math.min(left, rect.left);
        right = Math.max(right, rect.right);
        bottom = Math.max(bottom, rect.bottom);
    }
    return { top: top + window.scrollY, left: left + window.scrollX, width: right - left, height: bottom - top };
}

/** A section wrapper is `display: contents`; its box is the union of its children's boxes. */
const boxOf = (element: Element): Box | null => unionOf([...element.children]);

function sections(): SectionRect[] {
    return [...document.querySelectorAll(`[${ATTR}]`)].flatMap((element) => {
        const box = boxOf(element);
        return box ? [{ id: element.getAttribute(ATTR)!, zone: element.getAttribute("data-cmp-zone") ?? "", ...box }] : [];
    });
}

/** The shop chrome the merchant cannot edit: the first page header and the footer. */
function locked(): LockedRect[] {
    const out: LockedRect[] = [];
    const header = document.querySelector("body header");
    const footer = document.querySelector('footer[data-shell="footer"]') ?? document.querySelector("body footer");
    const headerBox = header ? unionOf([header]) : null;
    const footerBox = footer ? unionOf([footer]) : null;
    if (headerBox) out.push({ zone: "header", ...headerBox });
    if (footerBox) out.push({ zone: "footer", ...footerBox });
    return out;
}

function find(id: string): Element | null {
    return document.querySelector(`[${ATTR}="${CSS.escape(id)}"]`);
}

const PHONE_MEDIA = "(max-width: 63.99rem)";
const COLLAPSED = "max-height:4.5rem!important;overflow:hidden!important;opacity:.4";
const EXPANDED = "max-height:none!important;overflow:visible!important;opacity:1";

/**
 * The agent's own stylesheet, rebuilt from state; the page's DOM is never mutated (a section that
 * is still streaming in would otherwise fail hydration). A section hidden on the device the frame
 * shows is collapsed (the shell stripes it and labels it "hidden on phone", so it stays selectable
 * but takes little room), the shell's optimistic visibility wins until the server render catches
 * up, and inline-editable texts get a quiet hover ring.
 */
function agentCss(
    hidden: ReadonlyMap<string, { mobile?: boolean; desktop?: boolean }>,
    editable: Iterable<string>,
    selected: string | null = null,
): string {
    const sel = (id: string) => `[${ATTR}="${CSS.escape(id)}"] > *`;
    const out = [
        `@media ${PHONE_MEDIA}{[data-cmp-hidden~="mobile"] > *{${COLLAPSED}}}`,
        `@media ${DESKTOP_QUERY}{[data-cmp-hidden~="desktop"] > *{${COLLAPSED}}}`,
    ];
    for (const [id, devices] of hidden) {
        if (devices.mobile !== undefined) out.push(`@media ${PHONE_MEDIA}{${sel(id)}{${devices.mobile ? COLLAPSED : EXPANDED}}}`);
        if (devices.desktop !== undefined) {
            out.push(`@media ${DESKTOP_QUERY}{${sel(id)}{${devices.desktop ? COLLAPSED : EXPANDED}}}`);
        }
    }
    const editableKeys = [...editable];
    const keys = editableKeys.map((key) => `[${ATTR}] [${TEXT_ATTR}="${CSS.escape(key)}"]`);
    /** The selected section's editable texts carry a quiet dashed underline: "you can type here". */
    const selectedKeys = selected
        ? editableKeys
              .filter((key) => key.startsWith(`${selected}:`))
              .map((key) => `[${ATTR}] [${TEXT_ATTR}="${CSS.escape(key)}"]`)
        : [];
    if (selectedKeys.length > 0) {
        out.push(
            `${selectedKeys.join(",")}{text-decoration:underline dashed color-mix(in oklab, var(--color-accent) 70%, transparent);text-decoration-thickness:1.5px;text-underline-offset:4px}`,
        );
    }
    if (keys.length > 0) {
        out.push(`${keys.join(",")}{cursor:text;border-radius:4px;transition:box-shadow .14s ease-out}`);
        out.push(
            `${keys.map((key) => `${key}:hover`).join(",")}{box-shadow:0 0 0 2px color-mix(in oklab, var(--color-accent) 35%, transparent)}`,
        );
    }
    out.push(
        `[${ATTR}] [contenteditable]{outline:none;box-shadow:0 0 0 2px var(--color-accent);background:color-mix(in oklab, var(--color-accent) 8%, transparent)}`,
    );
    return out.join("\n");
}

export default function FrameAgent({ page, locale }: { page: string; locale: string }) {
    const router = useRouter();

    useEffect(() => {
        let hover: string | null = null;
        let selected: string | null = null;
        let frame = 0;
        let refreshing = false;
        let rules = new Map<string, number>();
        /** Optimistic per-device visibility from the shell, until the server render catches up. */
        const hiddenOverride = new Map<string, { mobile?: boolean; desktop?: boolean }>();
        let editing: { element: HTMLElement; key: string; original: string } | null = null;

        const report = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => post({ kind: "rects", sections: sections(), locked: locked() }));
        };

        const style = document.createElement("style");
        style.setAttribute("data-cmp-agent", "");
        document.head.appendChild(style);
        const restyle = () => {
            style.textContent = agentCss(hiddenOverride, rules.keys(), selected);
            report();
        };

        const sectionAt = (target: EventTarget | null) => (target instanceof Element ? target.closest(`[${ATTR}]`) : null);

        const finishEditing = (commit: boolean) => {
            if (!editing) return;
            const { element, key, original } = editing;
            editing = null;
            element.removeAttribute("contenteditable");
            element.removeAttribute("spellcheck");
            const value = (element.textContent ?? "").replace(/\s+/g, " ").trim();
            if (!commit || value === original) {
                element.textContent = original;
                return;
            }
            const [id, field] = key.split(":");
            if (id && field) post({ kind: "text-commit", id, field, locale, value });
        };

        const startEditing = (element: HTMLElement) => {
            const key = element.getAttribute(TEXT_ATTR) ?? "";
            if (!rules.has(key)) return false;
            editing = { element, key, original: element.textContent ?? "" };
            element.setAttribute("contenteditable", "plaintext-only");
            element.setAttribute("spellcheck", "false");
            element.focus();
            const range = document.createRange();
            range.selectNodeContents(element);
            const selection = window.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
            return true;
        };

        const onMove = (event: PointerEvent) => {
            const id = sectionAt(event.target)?.getAttribute(ATTR) ?? null;
            if (id !== hover) {
                hover = id;
                post({ kind: "hover", id });
            }
        };
        const onLeave = () => {
            if (hover === null) return;
            hover = null;
            post({ kind: "hover", id: null });
        };
        const onClick = (event: MouseEvent) => {
            if (editing && event.target instanceof Node && editing.element.contains(event.target)) return;
            const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
            if (link) {
                event.preventDefault();
                post({ kind: "navigate-blocked", href: link.getAttribute("href") ?? "" });
            }
            const section = sectionAt(event.target);
            if (!section) return;
            event.preventDefault();
            const id = section.getAttribute(ATTR)!;
            const text = event.target instanceof Element ? event.target.closest(`[${TEXT_ATTR}]`) : null;
            if (id === selected && text instanceof HTMLElement && sectionAt(text) === section && startEditing(text)) return;
            post({ kind: "select", id });
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (!editing || event.isComposing) return;
            if (event.key === "Enter") {
                event.preventDefault();
                finishEditing(true);
            } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                finishEditing(false);
            }
        };
        const onBeforeInput = (event: InputEvent) => {
            if (!editing || event.target !== editing.element) return;
            const max = rules.get(editing.key) ?? Infinity;
            if (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak") {
                event.preventDefault();
                return;
            }
            const insert = event.data ?? event.dataTransfer?.getData("text/plain") ?? "";
            if (!insert || event.inputType.startsWith("delete")) return;
            const current = editing.element.textContent ?? "";
            const selection = window.getSelection();
            const replaced = selection && !selection.isCollapsed ? selection.toString().length : 0;
            const allowed = applyTextLimit(current, insert, replaced, max);
            if (allowed === insert) return;
            event.preventDefault();
            if (allowed) document.execCommand("insertText", false, allowed);
        };
        const onFocusOut = (event: FocusEvent) => {
            if (editing && event.target === editing.element) finishEditing(true);
        };

        const onMessage = (event: MessageEvent) => {
            if (event.origin !== window.location.origin || event.source !== window.parent) return;
            const message = parseShellMessage(event.data);
            if (!message) return;
            switch (message.kind) {
                case "highlight": {
                    hover = message.hover;
                    const changed = selected !== message.selected;
                    if (changed && editing) finishEditing(true);
                    selected = message.selected;
                    if (changed) restyle();
                    break;
                }
                case "order":
                    message.ids.forEach((id, index) => {
                        const element = find(id);
                        if (!element) return;
                        for (const child of element.children) (child as HTMLElement).style.order = String(index);
                    });
                    report();
                    break;
                case "hidden": {
                    const current = hiddenOverride.get(message.id) ?? {};
                    hiddenOverride.set(message.id, { ...current, [message.device]: message.hidden });
                    restyle();
                    break;
                }
                case "theme": {
                    const style = document.getElementById("shop-theme");
                    if (style) style.textContent = message.css;
                    break;
                }
                case "scroll-to": {
                    /** The wrapper is `display: contents` (no box to scroll to): centre the union of its children. */
                    const element = find(message.id);
                    const box = element ? boxOf(element) : null;
                    if (!box) break;
                    const fits = box.height < window.innerHeight * 0.8;
                    const top = fits ? box.top - (window.innerHeight - box.height) / 2 : box.top - 80;
                    window.scrollTo({
                        top: Math.max(0, top),
                        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
                    });
                    break;
                }
                case "slide": {
                    /** Show the slide being edited in the section's carousel (the carousel listens for `cmp:slide`). */
                    const element = find(message.id);
                    for (const carousel of element?.querySelectorAll("[data-carousel]") ?? []) {
                        carousel.dispatchEvent(new CustomEvent("cmp:slide", { detail: { index: message.index } }));
                    }
                    break;
                }
                case "refresh":
                    refreshing = true;
                    router.refresh();
                    break;
                case "device":
                    break;
                case "text-rules":
                    rules = new Map(message.rules.map((rule) => [rule.key, rule.maxLength]));
                    restyle();
                    break;
            }
        };

        /** After a server refresh the DOM order and visibility are the truth again: drop the optimistic ones. */
        const observer = new MutationObserver(() => {
            if (refreshing) {
                refreshing = false;
                hiddenOverride.clear();
                for (const element of document.querySelectorAll(`[${ATTR}] > *`)) (element as HTMLElement).style.order = "";
                restyle();
                return;
            }
            report();
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });

        const resize = new ResizeObserver(report);
        resize.observe(document.body);

        document.addEventListener("pointermove", onMove, { passive: true });
        document.documentElement.addEventListener("pointerleave", onLeave);
        document.addEventListener("click", onClick, true);
        document.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("beforeinput", onBeforeInput as EventListener, true);
        document.addEventListener("focusout", onFocusOut, true);
        window.addEventListener("message", onMessage);
        window.addEventListener("scroll", report, { passive: true });
        window.addEventListener("resize", report);
        restyle();
        post({ kind: "ready", page, locale, sections: sections(), locked: locked() });

        return () => {
            observer.disconnect();
            resize.disconnect();
            cancelAnimationFrame(frame);
            style.remove();
            document.removeEventListener("pointermove", onMove);
            document.documentElement.removeEventListener("pointerleave", onLeave);
            document.removeEventListener("click", onClick, true);
            document.removeEventListener("keydown", onKeyDown, true);
            document.removeEventListener("beforeinput", onBeforeInput as EventListener, true);
            document.removeEventListener("focusout", onFocusOut, true);
            window.removeEventListener("message", onMessage);
            window.removeEventListener("scroll", report);
            window.removeEventListener("resize", report);
        };
    }, [router, page, locale]);

    return <span hidden data-editor={EDITOR_SENTINEL} />;
}
