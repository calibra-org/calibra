"use client";

import { getActiveShop, getCsrfToken } from "#/lib/queries/api-client";

import type { ComposerTarget } from "./customize-shop";

/** The launch route of `shop`'s Composer (`/api/composer/<shop>/launch`). */
export function composerLaunchAction(shop: string): string {
    return `/api/composer/${encodeURIComponent(shop)}/launch`;
}

/**
 * Opening the Composer from code instead of a `<CustomizeShopForm>`: the same form POST to the
 * launch route (the bearer never leaves the admin server), built and submitted on the fly. Used by
 * row menus, where a form cannot wrap a menu item, and by "Create and design", where the page id is
 * only known after the create call returns.
 */

/** The tab name the launch form targets, unique per click so two launches never share a tab. */
function tabName(): string {
    return `raayti-composer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Opens an empty tab while the click's user activation is still fresh (an async create would lose
 * it, and the browser would block the later submit as a popup). The tab is cut from this window
 * (`opener = null`) before anything loads in it. Returns its name, or `null` when it was blocked.
 */
export function reserveComposerTab(): { name: string; close: () => void } | null {
    const name = tabName();
    const tab = window.open("about:blank", name);
    if (tab === null) return null;
    tab.opener = null;
    return { name, close: () => tab.close() };
}

/**
 * Submits the launch form for `target` into `windowName` (a reserved tab) or a new tab, for the shop
 * on screen (a shop switch is a full navigation, so the active shop is always the one rendered). The
 * CSRF double-submit value is read from the cookie at submit time, exactly like `CustomizeShopForm`.
 */
export function launchComposer(target: ComposerTarget, locale: string, windowName = "_blank"): void {
    const shop = getActiveShop();
    if (shop === null) return;
    const form = document.createElement("form");
    form.method = "post";
    form.action = composerLaunchAction(shop);
    form.target = windowName;
    form.hidden = true;
    const fields: Record<string, string> = { csrf: getCsrfToken() ?? "", page: target, locale };
    for (const [name, value] of Object.entries(fields)) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.append(input);
    }
    document.body.append(form);
    form.submit();
    form.remove();
}

/** The Composer target of a content page. */
export function pageTarget(id: number): ComposerTarget {
    return `page:${id}`;
}
