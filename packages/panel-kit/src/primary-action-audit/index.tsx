"use client";

import { useEffect } from "react";

/** Bundlers inline `process.env.NODE_ENV`; declared locally because panel-kit doesn't load Node types. */
declare const process: { env: { NODE_ENV?: string } };

/** Enabled primaries, by the rank `Button` writes into `data-variant`. */
export const PRIMARY_SELECTOR = '[data-slot="button"][data-variant="primary"]:not(:disabled, [aria-disabled="true"])';

/** Subtrees that are their own scope (popovers, menus) or not on screen. */
const IGNORED_SUBTREES = '[data-slot$="-popup"], [data-slot="popover-content"], [inert], [hidden]';

/** Open modal overlays; the topmost one is the scope while it is open. */
const OPEN_OVERLAYS = '[role="dialog"], [role="alertdialog"]';

const RECOUNT_DELAY_MS = 400;

function isVisible(element: Element): boolean {
    if (typeof element.checkVisibility === "function") return element.checkVisibility();
    return element.getClientRects().length > 0;
}

/**
 * Counts the visible, enabled primary buttons in one scope (design-system spec §7.2): the topmost
 * open dialog or sheet if there is one, otherwise the document minus popovers, menus and hidden or
 * inert subtrees. Pure DOM, exported for tests.
 */
export function findVisiblePrimaries(root: Document | Element = document): Element[] {
    const overlays = Array.from(root.querySelectorAll(OPEN_OVERLAYS)).filter(isVisible);
    const scope: Document | Element = overlays.at(-1) ?? root;
    return Array.from(scope.querySelectorAll(PRIMARY_SELECTOR)).filter((element) => {
        if (scope === root && element.closest(OPEN_OVERLAYS) !== null) return false;
        if (element.closest(IGNORED_SUBTREES) !== null) return false;
        return isVisible(element);
    });
}

/**
 * Dev-only guard for the single-primary rule (spec §5.1, §7.2). Renders nothing; in development it
 * recounts the visible primaries (debounced) whenever the DOM or the route changes, and when a view
 * shows more than one it warns once per path and count and sets `data-primary-conflict` on `<html>`
 * (the Playwright smoke asserts it stays unset). Production builds return before doing any work.
 * Mounted once in each operator panel's authenticated layout.
 */
export function PrimaryActionAudit() {
    useEffect(() => {
        if (process.env.NODE_ENV === "production") return;
        if (typeof MutationObserver === "undefined") return;
        const warned = new Set<string>();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const recount = () => {
            const primaries = findVisiblePrimaries(document);
            const html = document.documentElement;
            if (primaries.length <= 1) {
                delete html.dataset.primaryConflict;
                return;
            }
            html.dataset.primaryConflict = String(primaries.length);
            const key = `${window.location.pathname}:${primaries.length}`;
            if (warned.has(key)) return;
            warned.add(key);
            console.warn(`[primary-action] ${primaries.length} primaries on ${window.location.pathname}`, primaries);
        };
        const schedule = () => {
            if (timer !== undefined) clearTimeout(timer);
            timer = setTimeout(recount, RECOUNT_DELAY_MS);
        };
        const observer = new MutationObserver(schedule);
        observer.observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ["data-variant", "disabled", "hidden", "inert", "data-open", "data-closed"],
        });
        window.addEventListener("popstate", schedule);
        schedule();
        return () => {
            observer.disconnect();
            window.removeEventListener("popstate", schedule);
            if (timer !== undefined) clearTimeout(timer);
        };
    }, []);
    return null;
}
PrimaryActionAudit.displayName = "PrimaryActionAudit";
