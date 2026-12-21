"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { startVitals } from "#/lib/audience/vitals";
import { isSalesInvoicePath } from "#/lib/sales-invoice/request";

/** The shop's own collector (`app/api/visit/route.ts`); same origin, so no third party ever sees a visit. */
const ENDPOINT = "/api/visit";

/** Post one pageview without ever delaying the page: `sendBeacon`, else a keepalive fetch. */
function send(fullLoad: boolean): void {
    const body = JSON.stringify({
        p: `${window.location.pathname}${window.location.search}`,
        r: fullLoad ? document.referrer : "",
        w: window.screen?.width ?? null,
        t: navigator.maxTouchPoints ?? 0,
        wd: navigator.webdriver === true,
    });
    const blob = new Blob([body], { type: "application/json" });
    if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(ENDPOINT, blob)) return;
    void fetch(ENDPOINT, {
        method: "POST",
        body,
        headers: { "content-type": "application/json" },
        keepalive: true,
        credentials: "same-origin",
    }).catch(() => undefined);
}

/** Run after the browser is idle, and only once a prerendered page is actually shown. */
function whenSeen(run: () => void): void {
    const schedule = () => {
        if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 3000 });
        else window.setTimeout(run, 1);
    };
    const doc = document as Document & { prerendering?: boolean };
    if (doc.prerendering) document.addEventListener("prerenderingchange", schedule, { once: true });
    else schedule();
}

/**
 * First-party Audience beacon, mounted once in each storefront template's root layout. Sends a
 * pageview on the first load and on every client route change (a query-only change — filters,
 * sorting — is not a new page). Renders nothing, blocks nothing, and has no dependency beyond the
 * browser. The referrer is only sent with the full page load: later client navigations are
 * internal hops. After the first pageview it also starts real-user Web Vitals measurement
 * (`lib/audience/vitals.ts`), loaded only once the page is idle. A payable link (`/i/…`) sends nothing.
 */
export function AudienceBeacon() {
    const pathname = usePathname();
    const lastSent = useRef<string | null>(null);

    useEffect(() => {
        /** Strict Mode re-runs a mount effect with the refs kept: the same path twice in a row is that replay, not a pageview. */
        if (lastSent.current === pathname) return;
        const fullLoad = lastSent.current === null;
        lastSent.current = pathname;
        /** A sales invoice's address is a payable secret: it never enters the analytics (docs/invoices.md §7.1). */
        if (isSalesInvoicePath(pathname)) return;
        whenSeen(() => {
            send(fullLoad);
            if (fullLoad) startVitals(ENDPOINT);
        });
    }, [pathname]);

    return null;
}
