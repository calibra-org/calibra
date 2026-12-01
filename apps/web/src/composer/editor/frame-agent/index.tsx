"use client";

import { useRouter } from "next/navigation";
import { lazy, Suspense, useEffect, useState } from "react";

import {
    EDITOR_SENTINEL,
    envelope,
    type FrameMessage,
    type FramePatch,
    type LockedRect,
    parseShellMessage,
    type PatchAttr,
    type PatchText,
    type SectionRect,
} from "../protocol";

import { inWriter, richBus, richKeyAt } from "./rich/bus";
import { applyTextLimit } from "./text-limit";

/** The in-place rich-text writers (tiptap): loaded only when the page holds a formatted text. */
const RichHost = lazy(() => import("./rich/host"));
const loadRichHost = () => void import("./rich/host");

const hasRichText = () => document.querySelector("[data-cmp-rich]") !== null;

export { EDITOR_SENTINEL };

/**
 * The small agent that runs INSIDE the canvas frame (the real shop page rendered from the draft,
 * `?_cmp=frame`). It reports where every section (and the locked header / footer) is, turns hovers
 * and clicks into hover / select messages (links never navigate while editing), edits marked text
 * in place, and applies the shell's patches without a server round trip: order (CSS `order`),
 * removed and hidden-on-this-device sections (its own stylesheet), inline texts (in the text node
 * React rendered, so React keeps owning it), attribute-mirrored settings (`data-setting-<key>`, a
 * section width), the theme (one swap per animation frame). Formatted texts (`rich_text`) are
 * written in place: a click on one starts its writer (`rich/`, tiptap, loaded lazily), which sends
 * structured documents to the shell and shows the shell's patched values. What it cannot
 * show (a section it never rendered, a text that falls back to the template's copy, an order its
 * layout cannot express) it reports as `stale`, and the shell re-renders the page once the change is
 * saved. Every patch stays applied across such a server render (re-applied after each DOM change), so
 * a render that lands while the merchant keeps editing never rolls the canvas back. All editor chrome
 * (outlines, toolbar, insertion slots) is drawn by the shell over the frame, so the page's own layout
 * is never touched.
 *
 * Measuring is cheap: boxes are in document coordinates, so scrolling never re-measures, and a
 * report is sent only when it differs from the last one.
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

/**
 * The shop chrome the merchant cannot edit: the first page header, and the footer of a template
 * whose footer is not composable (a footer holding a site-wide Composer zone is made of ordinary,
 * selectable sections instead).
 */
function locked(): LockedRect[] {
    const out: LockedRect[] = [];
    const header = document.querySelector("body header");
    const shellFooter = document.querySelector('footer[data-shell="footer"]') ?? document.querySelector("body footer");
    const footer =
        shellFooter?.querySelector(`[${ATTR}]`) || shellFooter?.querySelector("[data-footer-zone]") ? null : shellFooter;
    const headerBox = header ? unionOf([header]) : null;
    const footerBox = footer ? unionOf([footer]) : null;
    if (headerBox) out.push({ zone: "header", ...headerBox });
    if (footerBox) out.push({ zone: "footer", ...footerBox });
    return out;
}

function find(id: string): Element | null {
    return document.querySelector(`[${ATTR}="${CSS.escape(id)}"]`);
}

/** What the shop shows for a localized text (the bazaar's `settingText`): English falls back to Persian. */
function shownText(value: PatchText["value"], locale: string): string | null {
    const pick = (raw: string | undefined) => (raw && raw.trim() !== "" ? raw.trim() : null);
    if (!value) return null;
    return locale === "en" ? (pick(value.en) ?? pick(value.fa)) : pick(value.fa);
}

/**
 * What React last rendered into each text node a patch wrote to, and what the patch wrote. React
 * only touches a text node when ITS value changes, so when a patch is dropped (the text now falls
 * back to the template's copy) the node must get React's value back, or a server render that
 * renders that same value again would leave the patched text on screen.
 */
const rendered = new WeakMap<Text, string>();
const written = new WeakMap<Text, string>();

const textNodes = (element: Element): Text[] =>
    [...element.childNodes].filter((node): node is Text => node.nodeType === Node.TEXT_NODE);

/** Remembers what React rendered into `element`'s text nodes (before a patch or inline typing changes them). */
function noteRenderedText(element: Element): void {
    for (const node of textNodes(element)) if (!rendered.has(node)) rendered.set(node, node.data);
}

/**
 * Puts `text` into the text node React rendered (never a new node: React keeps updating its own node
 * on the next server render). False when the element holds no text node to reuse.
 */
function setText(element: Element, text: string): boolean {
    const nodes = textNodes(element);
    const node = nodes.find((candidate) => candidate.data.trim() !== "") ?? nodes[0];
    if (!node) return element.textContent === text;
    if (node.data === text) return true;
    noteRenderedText(element);
    node.data = text;
    written.set(node, text);
    return true;
}

/** Hands `element`'s text nodes back to what React rendered (the patch for them was dropped). */
function restoreText(element: Element): void {
    for (const node of textNodes(element)) {
        const value = rendered.get(node);
        if (value !== undefined && node.data !== value) node.data = value;
        rendered.delete(node);
        written.delete(node);
    }
}

/** A text node changed by someone else than a patch (a server render landed): that is React's value now. */
function noteRenderChange(node: Node): void {
    if (node.nodeType !== Node.TEXT_NODE) return;
    const text = node as Text;
    if (rendered.has(text) && text.data !== written.get(text)) rendered.set(text, text.data);
}

/** A section's boxes lay out in a flex / grid container, so CSS `order` can move it. */
function orderable(element: Element): boolean {
    const box = element.parentElement;
    if (!box) return false;
    const display = getComputedStyle(box).display;
    return display.includes("flex") || display.includes("grid");
}

/** A fingerprint of reported boxes (whole pixels), so a report is sent only when something moved. */
function fingerprint(boxes: readonly (Box & { id?: string; zone?: string })[]): string {
    return boxes
        .map(
            (box) =>
                `${box.id ?? box.zone}:${Math.round(box.top)},${Math.round(box.left)},${Math.round(box.width)},${Math.round(box.height)}`,
        )
        .join("|");
}

/**
 * Link prefetching in the canvas: every product link scrolled into view (or hovered) would ask the
 * server to render that page, uncached in edit mode, for a navigation the editor blocks anyway.
 * While the agent runs, the router's prefetch requests never leave the frame: they stay pending, so
 * the router keeps them queued instead of retrying. Navigation and refresh requests pass through.
 */
function blockPrefetch(): () => void {
    const native = window.fetch;
    const isPrefetch = (input: RequestInfo | URL, init?: RequestInit) =>
        new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).has("next-router-prefetch");
    const patched: typeof window.fetch = (input, init) =>
        isPrefetch(input, init) ? new Promise<Response>(() => undefined) : native.call(window, input, init);
    window.fetch = patched;
    return () => {
        if (window.fetch === patched) window.fetch = native;
    };
}

const PHONE_MEDIA = "(max-width: 63.99rem)";
const COLLAPSED = "max-height:4.5rem!important;overflow:hidden!important;opacity:.4";
const EXPANDED = "max-height:none!important;overflow:visible!important;opacity:1";

/**
 * The agent's own stylesheet, rebuilt from state; the page's DOM is never restructured (a section
 * that is still streaming in would otherwise fail hydration). A section hidden on the device the
 * frame shows is collapsed (the shell stripes it and labels it "hidden on phone", so it stays
 * selectable but takes little room), the shell's optimistic visibility wins until the server render
 * catches up, a removed section is gone, and inline-editable texts get a quiet hover ring.
 */
function agentCss(
    hidden: ReadonlyMap<string, { mobile?: boolean; desktop?: boolean }>,
    editable: Iterable<string>,
    selected: string | null,
    removed: Iterable<string>,
    orders: Iterable<readonly string[]> = [],
): string {
    const sel = (id: string) => `[${ATTR}="${CSS.escape(id)}"] > *`;
    const out: string[] = [];
    /**
     * Reordered sections take their position from rules here, never from inline styles: the section
     * elements are React's (often still hydrating or streaming in), and an attribute written onto them
     * before hydration is a hydration mismatch React refuses to patch.
     */
    for (const ids of orders) ids.forEach((id, index) => out.push(`${sel(id)}{order:${index}}`));
    /** The canvas is a full shop page with its own Next.js dev indicator; hide it so only the editor's shows (dev only; absent in production). */
    out.push("nextjs-portal{display:none!important}");
    out.push(
        `@media ${PHONE_MEDIA}{[data-cmp-hidden~="mobile"] > *{${COLLAPSED}}}`,
        `@media ${DESKTOP_QUERY}{[data-cmp-hidden~="desktop"] > *{${COLLAPSED}}}`,
    );
    for (const [id, devices] of hidden) {
        if (devices.mobile !== undefined) out.push(`@media ${PHONE_MEDIA}{${sel(id)}{${devices.mobile ? COLLAPSED : EXPANDED}}}`);
        if (devices.desktop !== undefined) {
            out.push(`@media ${DESKTOP_QUERY}{${sel(id)}{${devices.desktop ? COLLAPSED : EXPANDED}}}`);
        }
    }
    const gone = [...removed].map(sel);
    if (gone.length > 0) out.push(`${gone.join(",")}{display:none!important}`);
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
    /** A plain text being edited in place gets a ring; the rich-text writer (`.ProseMirror`) stays chrome-free. */
    out.push(
        `[${ATTR}] [contenteditable]:not(.ProseMirror){outline:none;box-shadow:0 0 0 2px var(--color-accent);background:color-mix(in oklab, var(--color-accent) 8%, transparent)}`,
    );
    return out.join("\n");
}

export default function FrameAgent({ page, locale }: { page: string; locale: string }) {
    const router = useRouter();
    /** The agent runs in the browser only (`ssr: false`), so the page is there to look at. */
    const [richPresent, setRichPresent] = useState(hasRichText);

    useEffect(() => {
        let hover: string | null = null;
        let selected: string | null = null;
        let rules = new Map<string, number>();
        /** The shell's optimistic view (see `FramePatch`), kept and re-applied after every DOM change. */
        const hiddenOverride = new Map<string, { mobile?: boolean; desktop?: boolean }>();
        const orders = new Map<string, string[]>();
        const removed = new Set<string>();
        const texts = new Map<string, PatchText["value"]>();
        /** Attribute-mirrored settings, keyed `<section id>:<setting key>`. */
        const attrs = new Map<string, PatchAttr>();
        let editing: { element: HTMLElement; key: string; original: string; nodes: ChildNode[] } | null = null;

        /**
         * Measuring, at most once per animation frame, and posted only when a box moved. Scrolling
         * never measures: boxes are in document coordinates, and the shell reads the frame's scroll
         * offset (and the sticky header) itself.
         */
        let measureFrame = 0;
        let lastSections = "";
        let lastLocked = "";
        const flushMeasure = () => {
            measureFrame = 0;
            const lockedBoxes = locked();
            const lockedKey = fingerprint(lockedBoxes);
            const boxes = sections();
            const key = fingerprint(boxes);
            if (key !== lastSections) {
                lastSections = key;
                lastLocked = lockedKey;
                post({ kind: "rects", sections: boxes, locked: lockedBoxes });
            } else if (lockedKey !== lastLocked) {
                lastLocked = lockedKey;
                post({ kind: "locked", locked: lockedBoxes });
            }
        };
        const report = () => {
            if (!measureFrame) measureFrame = requestAnimationFrame(flushMeasure);
        };

        const style = document.createElement("style");
        style.setAttribute("data-cmp-agent", "");
        document.head.appendChild(style);
        let styleFrame = 0;
        const restyle = () => {
            if (styleFrame) return;
            styleFrame = requestAnimationFrame(() => {
                styleFrame = 0;
                style.textContent = agentCss(hiddenOverride, rules.keys(), selected, removed, orders.values());
                report();
            });
        };

        let themeFrame = 0;
        let themeCss: string | null = null;
        const applyTheme = () => {
            themeFrame = 0;
            const sheet = document.getElementById("shop-theme");
            if (sheet && themeCss !== null && sheet.textContent !== themeCss) sheet.textContent = themeCss;
        };

        /** Applies the kept orders and texts to the DOM (writing only what differs); false when something is missing. */
        const reapply = (): boolean => {
            let complete = true;
            for (const ids of orders.values()) {
                /** The order itself lives in the agent stylesheet (`agentCss`); here only check every section is on the page. */
                for (const id of ids) if (!find(id)) complete = false;
            }
            for (const [key, value] of texts) {
                const text = shownText(value, locale);
                const elements = document.querySelectorAll(`[${ATTR}] [${TEXT_ATTR}="${CSS.escape(key)}"]`);
                if (text === null || elements.length === 0) {
                    complete = false;
                    continue;
                }
                for (const element of elements) {
                    if (editing?.element !== element && !setText(element, text)) complete = false;
                }
            }
            /**
             * A mirrored setting rewrites `data-setting-<key>` wherever the section's renderer put it
             * (CSS does the rest). A section that renders no such element (the hero's product
             * fallback) simply has nothing to switch.
             */
            for (const { id, key, value } of attrs.values()) {
                const name = `data-setting-${key}`;
                for (const element of document.querySelectorAll(`[${ATTR}="${CSS.escape(id)}"] [${name}]`)) {
                    if (element.getAttribute(name) !== value) element.setAttribute(name, value);
                }
            }
            return complete;
        };

        const applyPatch = (patch: FramePatch) => {
            let complete = true;
            for (const { zone, ids } of patch.orders ?? []) {
                const before =
                    orders.get(zone) ??
                    [...document.querySelectorAll(`[${ATTR}][data-cmp-zone="${CSS.escape(zone)}"]`)].map((element) =>
                        element.getAttribute(ATTR)!,
                    );
                for (const id of before) if (!ids.includes(id)) removed.add(id);
                for (const id of ids) removed.delete(id);
                orders.set(zone, ids);
                const first = ids.map(find).find((element) => element !== null);
                if (first && ids.length > 1 && !orderable(first)) complete = false;
            }
            for (const entry of patch.hidden ?? [])
                hiddenOverride.set(entry.id, { mobile: entry.mobile, desktop: entry.desktop });
            for (const entry of patch.texts ?? []) {
                if (shownText(entry.value, locale) === null) {
                    texts.delete(entry.key);
                    for (const element of document.querySelectorAll(`[${ATTR}] [${TEXT_ATTR}="${CSS.escape(entry.key)}"]`)) {
                        if (editing?.element !== element) restoreText(element);
                    }
                    complete = false;
                } else texts.set(entry.key, entry.value);
            }
            for (const entry of patch.attrs ?? []) attrs.set(`${entry.id}:${entry.key}`, entry);
            for (const entry of patch.riches ?? []) richBus.setValue(entry.key, entry.value);
            if (!reapply()) complete = false;
            if (patch.orders || patch.hidden) restyle();
            else report();
            if (!complete) post({ kind: "stale" });
        };

        const sectionAt = (target: EventTarget | null) => (target instanceof Element ? target.closest(`[${ATTR}]`) : null);

        const finishEditing = (commit: boolean) => {
            if (!editing) return;
            const { element, key, original, nodes } = editing;
            editing = null;
            element.removeAttribute("contenteditable");
            element.removeAttribute("spellcheck");
            const value = (element.textContent ?? "").replace(/\s+/g, " ").trim();
            /** The typing was the merchant's, not a render: drop its pending mutation records. */
            for (const record of observer.takeRecords()) {
                if (record.type === "characterData" && !element.contains(record.target)) noteRenderChange(record.target);
            }
            /** React's own nodes go back (typing may have replaced them); the result is shown in them. */
            element.replaceChildren(...nodes);
            if (!commit || value === original.trim()) {
                setText(element, original);
                return;
            }
            setText(element, value);
            const [id, field] = key.split(":");
            if (id && field) post({ kind: "text-commit", id, field, locale, value });
        };

        const startEditing = (element: HTMLElement) => {
            const key = element.getAttribute(TEXT_ATTR) ?? "";
            if (!rules.has(key)) return false;
            noteRenderedText(element);
            editing = { element, key, original: element.textContent ?? "", nodes: [...element.childNodes] };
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
        /** A click on a formatted text starts writing it in place (where the click landed); `true` when it did. */
        const startRich = (event: MouseEvent, section: Element | null): boolean => {
            const key = richKeyAt(event.target);
            if (!key || !section) return false;
            const id = section.getAttribute(ATTR)!;
            if (!key.startsWith(`${id}:`)) return false;
            if (richBus.get().editing?.key === key) return true;
            if (!richBus.start(key, { x: event.clientX, y: event.clientY })) return false;
            event.preventDefault();
            if (editing) finishEditing(true);
            if (id !== selected) post({ kind: "select", id });
            return true;
        };

        const onClick = (event: MouseEvent) => {
            if (editing && event.target instanceof Node && editing.element.contains(event.target)) return;
            /** The writer's floating chrome handles its own clicks. */
            if (event.target instanceof Element && event.target.closest("[data-cmp-rich-chrome]")) return;
            if (startRich(event, sectionAt(event.target))) return;
            const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
            if (link) {
                event.preventDefault();
                post({ kind: "navigate-blocked", href: link.getAttribute("href") ?? "" });
            }
            const section = sectionAt(event.target);
            if (!section) {
                /** A click on empty space (outside every section) clears the selection. */
                if (selected) post({ kind: "select", id: null });
                return;
            }
            event.preventDefault();
            const id = section.getAttribute(ATTR)!;
            const text = event.target instanceof Element ? event.target.closest(`[${TEXT_ATTR}]`) : null;
            if (id === selected && text instanceof HTMLElement && sectionAt(text) === section && startEditing(text)) return;
            post({ kind: "select", id });
        };
        const onKeyDown = (event: KeyboardEvent) => {
            /** Keys inside an in-place writer are the writer's (its own Esc, its menus). */
            if (inWriter(event.target)) return;
            /** Esc with focus inside the frame (and no text being edited) clears the selection, like Esc in the shell. */
            if (!editing && event.key === "Escape" && selected) {
                post({ kind: "select", id: null });
                return;
            }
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
                    const writing = richBus.get().editing?.key;
                    if (changed && writing && (!selected || !writing.startsWith(`${selected}:`))) richBus.stop();
                    if (changed) restyle();
                    break;
                }
                case "patch":
                    applyPatch(message.patch);
                    break;
                case "theme":
                    themeCss = message.css;
                    if (!themeFrame) themeFrame = requestAnimationFrame(applyTheme);
                    break;
                case "scroll-to": {
                    /** The wrapper is `display: contents` (no box to scroll to): centre the union of its children. */
                    const element = find(message.id);
                    const box = element ? boxOf(element) : null;
                    if (!box) break;
                    const fits = box.height < window.innerHeight * 0.8;
                    let top = fits ? box.top - (window.innerHeight - box.height) / 2 : box.top - 80;
                    /** An insertion seam: the section's top or bottom edge at 40% of the viewport. */
                    if (message.seam)
                        top = (message.seam === "before" ? box.top : box.top + box.height) - window.innerHeight * 0.4;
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
                    router.refresh();
                    break;
                case "device":
                    break;
                case "text-rules":
                    rules = new Map(message.rules.map((rule) => [rule.key, rule.maxLength]));
                    restyle();
                    break;
                case "rich-rules":
                    richBus.setRules(message.rules);
                    if (message.rules.length > 0) setRichPresent(true);
                    break;
                case "rich-link-set":
                    richBus.answerLink(message);
                    break;
                case "rich-stop":
                    richBus.stop();
                    break;
                case "rich-focus": {
                    const root = document.querySelector(`[data-cmp-rich="${CSS.escape(message.key)}"]`);
                    root?.scrollIntoView({ block: "center" });
                    richBus.start(message.key, null);
                    break;
                }
            }
        };

        /**
         * Any DOM change (a streamed section, a server render landing, a countdown tick): keep the
         * shell's view applied and re-measure, once per animation frame.
         */
        let mutationFrame = 0;
        const observer = new MutationObserver((records) => {
            let rendered = false;
            for (const record of records) {
                /** The merchant's own typing is not a render. */
                if (record.type === "characterData" && !editing?.element.contains(record.target)) noteRenderChange(record.target);
                if (
                    !inWriter(record.target) &&
                    !(record.target instanceof Element && record.target.matches("style[data-cmp-rich-style]"))
                )
                    rendered = true;
            }
            /** The page changed outside the writers (a render landed): they re-find their mount points. */
            if (rendered) {
                richBus.touchDom();
                if (hasRichText()) {
                    loadRichHost();
                    setRichPresent(true);
                }
            }
            if (mutationFrame) return;
            mutationFrame = requestAnimationFrame(() => {
                mutationFrame = 0;
                reapply();
                report();
            });
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });

        const resize = new ResizeObserver(() => report());
        resize.observe(document.body);
        const onResize = () => report();
        const unblock = blockPrefetch();

        document.addEventListener("pointermove", onMove, { passive: true });
        document.documentElement.addEventListener("pointerleave", onLeave);
        document.addEventListener("click", onClick, true);
        document.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("beforeinput", onBeforeInput as EventListener, true);
        document.addEventListener("focusout", onFocusOut, true);
        window.addEventListener("message", onMessage);
        window.addEventListener("resize", onResize);
        style.textContent = agentCss(hiddenOverride, rules.keys(), selected, removed, orders.values());
        const first = sections();
        const firstLocked = locked();
        lastSections = fingerprint(first);
        lastLocked = fingerprint(firstLocked);
        post({ kind: "ready", page, locale, sections: first, locked: firstLocked });

        return () => {
            richBus.reset();
            observer.disconnect();
            resize.disconnect();
            unblock();
            cancelAnimationFrame(measureFrame);
            cancelAnimationFrame(styleFrame);
            cancelAnimationFrame(themeFrame);
            cancelAnimationFrame(mutationFrame);
            style.remove();
            document.removeEventListener("pointermove", onMove);
            document.documentElement.removeEventListener("pointerleave", onLeave);
            document.removeEventListener("click", onClick, true);
            document.removeEventListener("keydown", onKeyDown, true);
            document.removeEventListener("beforeinput", onBeforeInput as EventListener, true);
            document.removeEventListener("focusout", onFocusOut, true);
            window.removeEventListener("message", onMessage);
            window.removeEventListener("resize", onResize);
        };
    }, [router, page, locale]);

    return (
        <>
            <span hidden data-editor={EDITOR_SENTINEL} />
            {richPresent ? (
                <Suspense fallback={null}>
                    <RichHost locale={locale} post={post} />
                </Suspense>
            ) : null}
        </>
    );
}
